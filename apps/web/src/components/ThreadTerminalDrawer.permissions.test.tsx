import { act } from "../../test/act";
import { AuthTerminalOperateScope, type AuthEnvironmentScope } from "@elysiatools/contracts/auth";
import { EnvironmentId, ThreadId } from "@elysiatools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS } from "@elysiatools/contracts/settings";
import { nextTerminalAttachSeedState } from "@elysiatools/client-runtime/state/terminal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import {
  type GhosttyTerminalSurface,
  type GhosttyTerminalSurfaceOptions,
} from "@elysiatools/terminal-ghostty/surface";
import { TerminalViewport } from "./ThreadTerminalDrawer";

const state = vi.hoisted(() => ({
  allowed: true,
  listeners: new Set<() => void>(),
  resize: vi.fn(),
  otherCommand: vi.fn(),
  createSurface:
    vi.fn<
      (
        mount: HTMLElement,
        options: GhosttyTerminalSurfaceOptions,
      ) => Promise<GhosttyTerminalSurface>
    >(),
}));

vi.mock("@effect/atom-react", () => ({
  useAtomValue: () => ({ isReady: false, data: null, error: null }),
  useAtomMount: () => {},
}));
vi.mock("../hooks/useSettings", () => ({
  getClientSettings: () => DEFAULT_CLIENT_SETTINGS,
  useClientSettings: (select: (settings: typeof DEFAULT_CLIENT_SETTINGS) => unknown) =>
    select(DEFAULT_CLIENT_SETTINGS),
}));
vi.mock("../editorPreferences", () => ({ useOpenInPreferredEditor: () => state.otherCommand }));
vi.mock("../browser/useOpenInSystemBrowser", () => ({
  useOpenInSystemBrowser: () => state.otherCommand,
}));
vi.mock("../localApi", () => ({ readLocalApi: () => null }));
vi.mock("../state/server", async (original) => ({
  ...(await original<typeof import("../state/server")>()),
  serverEnvironment: { configValueAtom: () => "config" },
}));
vi.mock("../state/preview", () => ({ previewEnvironment: { open: "open" } }));
vi.mock("../state/terminal", () => ({ terminalEnvironment: { resize: "resize", write: "write" } }));
vi.mock("../state/use-atom-command", () => ({
  useAtomCommand: (command: string) => (command === "resize" ? state.resize : state.otherCommand),
}));
vi.mock("../state/terminalSessions", () => ({
  attachedTerminalSessionAtom: () => "terminal-session",
}));
vi.mock("../rpc/atomRegistry", () => ({
  appAtomRegistry: { get: () => session, subscribe: () => () => {} },
}));
vi.mock("@elysiatools/terminal-ghostty/surface", () => ({
  GhosttyTerminalSurface: { create: state.createSurface },
}));
vi.mock("../state/session", async (original) => {
  const { useSyncExternalStore } = await import("react");
  const readEnvironmentScope = (id: EnvironmentId | null, scope: AuthEnvironmentScope) =>
    id !== null &&
    (scope !== AuthTerminalOperateScope || id !== threadRef.environmentId || state.allowed);
  return {
    ...(await original<typeof import("../state/session")>()),
    readEnvironmentScope,
    useEnvironmentScope: (id: EnvironmentId | null, scope: AuthEnvironmentScope) =>
      useSyncExternalStore(
        (listener) => {
          state.listeners.add(listener);
          return () => state.listeners.delete(listener);
        },
        () => readEnvironmentScope(id, scope),
      ),
  };
});

const threadRef = {
  environmentId: EnvironmentId.make("secondary-terminal"),
  threadId: ThreadId.make("thread"),
};
const session = { ...nextTerminalAttachSeedState(), status: "running" as const, version: 1 };
let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  state.allowed = true;
  state.listeners.clear();
  state.resize.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.otherCommand.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  // A surface can report its initial grid while asynchronous WASM setup is
  // pending. Keep that unrelated setup pending while exercising its callback.
  state.createSurface.mockReset().mockReturnValue(new Promise(() => undefined));
  vi.stubGlobal("document", {
    body: {},
    documentElement: { classList: { contains: () => false } },
    querySelector: () => null,
    createElement: () => ({ getContext: () => null }),
  });
  vi.stubGlobal("window", { document: globalThis.document });
  vi.stubGlobal("getComputedStyle", () => ({
    colorScheme: "light",
    backgroundColor: "",
    color: "",
    getPropertyValue: () => "",
  }));
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

it("rechecks the target terminal grant when a retained surface callback reports a resize", async () => {
  await act(async () => {
    renderer = create(
      <TerminalViewport
        advancedTypography={false}
        threadRef={threadRef}
        threadId={threadRef.threadId}
        terminalId="terminal-1"
        terminalLabel="Terminal 1"
        cwd="/repo"
        onSessionExited={state.otherCommand}
        autoFocus={false}
        visible={true}
        keybindings={[]}
      />,
      {
        createNodeMock: () => ({
          closest: () => null,
          contains: () => false,
          ownerDocument: { activeElement: null, defaultView: window },
        }),
      },
    );
  });
  expect(state.createSurface).toHaveBeenCalledOnce();
  const onResize = state.createSurface.mock.calls[0]![1].onResize;
  if (!onResize) throw new Error("The terminal did not register its resize callback.");

  onResize(80, 24);
  expect(state.resize).toHaveBeenCalledExactlyOnceWith({
    environmentId: threadRef.environmentId,
    input: { threadId: threadRef.threadId, terminalId: "terminal-1", cols: 80, rows: 24 },
  });

  // The connection updates before React commits its external-store update.
  // Other environments retain access; only this terminal's target is revoked.
  state.allowed = false;
  onResize(120, 40);
  expect(state.resize).toHaveBeenCalledTimes(1);

  state.allowed = true;
  onResize(100, 30);
  expect(state.resize).toHaveBeenCalledTimes(2);
  expect(state.resize).toHaveBeenLastCalledWith({
    environmentId: threadRef.environmentId,
    input: { threadId: threadRef.threadId, terminalId: "terminal-1", cols: 100, rows: 30 },
  });
});
