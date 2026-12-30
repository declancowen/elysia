import { GTProvider } from "gt-react";
import { act } from "../../test/act";
import { AuthSourceControlWriteScope } from "@elysiatools/contracts/auth";
import { EnvironmentId, ThreadId } from "@elysiatools/contracts/baseSchemas";
import { type GitRunStackedActionResult } from "@elysiatools/contracts/git";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import GitActionsControl from "./GitActionsControl";
import { cloneElement, createElement, memo, type ReactElement, type ReactNode } from "react";
import { create } from "react-test-renderer";

const state = vi.hoisted(() => ({
  actions: [] as {
    scope: { environmentId: string | null; cwd: string | null };
    input: { threadId?: string; action: string };
  }[],
  toasts: [] as { type?: string; description?: string; actionProps?: { onClick: () => void } }[],
  scopes: new Set<string>(),
  primaryScopes: new Set<string>(),
}));

vi.mock("@effect/atom-react", () => ({
  useAtomMount: () => {},
  useAtomValue: (atom: unknown) => (atom === "vcs-state" ? { isRunning: false } : null),
}));
vi.mock("~/state/entities", () => ({
  useQuietThreadProjection: () => null,
  useThreadShell: (ref: { threadId: string }) => ({ branch: "main", id: ref.threadId }),
  useQuietThreadShell: (ref: { threadId: string }) => ({ branch: "main", id: ref.threadId }),
}));
vi.mock("~/state/session", async (original) => ({
  ...(await original<typeof import("~/state/session")>()),
  environmentSession: { sessionStateAtom: () => "session" },
  useEnvironmentScope: (environmentId: unknown, scope: string) =>
    (environmentId === "environment" ? state.scopes : state.primaryScopes).has(scope),
  readEnvironmentScope: (environmentId: unknown, scope: string) =>
    (environmentId === "environment" ? state.scopes : state.primaryScopes).has(scope),
}));
vi.mock("~/state/presentation", () => ({
  useEnvironmentConnection: () => ({ isReady: true, connection: { phase: "connected" } }),
  useEnvironmentPresentation: () => ({
    isReady: true,
    presentation: { connection: { phase: "connected" } },
  }),
}));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: (command: unknown) => command }));
vi.mock("~/state/server", () => ({ serverEnvironment: { configValueAtom: () => null } }));
vi.mock("~/state/sourceControl", () => ({ sourceControlEnvironment: { discovery: () => null } }));
vi.mock("~/state/vcs", () => ({
  vcsEnvironment: { status: () => "status" },
  vcsStatusRevalidation: () => null,
  vcsActionManager: { stateAtom: () => "vcs-state" },
}));
vi.mock("~/state/threads", () => ({
  threadEnvironment: { updateMetadata: async () => AsyncResult.success(undefined) },
}));
vi.mock("~/state/query", () => ({
  useEnvironmentQuery: (atom: unknown) =>
    atom === null
      ? { data: null, error: null }
      : atom === "session"
        ? { data: { authenticated: true, scopes: [...state.scopes] }, error: null }
        : {
            data: {
              sourceControlProviders: [],
              isRepo: true,
              refName: "main",
              isDefaultRef: false,
              hasPrimaryRemote: true,
              hasWorkingTreeChanges: true,
              workingTree: {
                files: [{ path: "file.ts", status: "modified", insertions: 1, deletions: 0 }],
              },
            },
            error: null,
          },
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));
vi.mock("~/composerDraftStore", () => ({
  useComposerDraftStore: (
    select: (store: {
      getDraftSession: () => null;
      getDraftThread: () => null;
      getDraftThreadByRef: () => null;
      setDraftThreadContext: () => void;
    }) => unknown,
  ) =>
    select({
      getDraftSession: () => null,
      getDraftThread: () => null,
      getDraftThreadByRef: () => null,
      setDraftThreadContext: () => {},
    }),
}));
vi.mock("~/state/sourceControlActions", () => ({
  useSourceControlActionRunning: () => false,
  useVcsInitAction: () => ({}),
  useVcsPullAction: () => ({}),
  useSourceControlPublishRepositoryAction: () => ({}),
  useGitStackedAction: (scope: { environmentId: string | null; cwd: string | null }) => ({
    run: async (input: {
      featureBranch?: boolean;
      threadId?: string;
      action: GitRunStackedActionResult["action"];
    }) => {
      state.actions.push({ scope, input });
      return {
        _tag: "Success",
        value: {
          action: input.action,
          commit: { status: "skipped_not_requested" },
          push: { status: "skipped_not_requested" },
          branch: { status: "skipped_not_requested" },
          pr: { status: "skipped_not_requested" },
          toast: {
            title: "Committed",
            description: "Committed",
            cta: {
              kind: "run_action",
              label: "Push & create PR",
              action: { kind: "commit_push_pr" },
            },
          },
        } satisfies GitRunStackedActionResult,
      };
    },
  }),
}));
vi.mock("~/lib/utils", () => ({ cn: () => "", randomUUID: () => "action" }));
vi.mock("~/editorPreferences", () => ({ useOpenInPreferredEditor: () => () => {} }));
vi.mock("~/browser/useOpenInSystemBrowser", () => ({ useOpenInSystemBrowser: () => () => {} }));
vi.mock("~/browser/useOpenLink", () => ({ useOpenLink: () => () => {} }));
vi.mock("~/lib/openPullRequestLink", () => ({ useOpenPrLink: () => () => {} }));
vi.mock("~/components/ui/toast", () => ({
  stackedThreadToast: (input: unknown) => input,
  toastManager: {
    add: (input: {
      type?: string;
      description?: string;
      actionProps?: { onClick: () => void };
    }) => {
      state.toasts.push(input);
      return "toast";
    },
    update: () => {},
    close: () => {},
  },
}));
vi.mock("~/components/ui/dialog", () => ({
  Dialog: "Dialog",
  DialogDescription: "DialogDescription",
  DialogFooter: "DialogFooter",
  DialogHeader: "DialogHeader",
  DialogPanel: "DialogPanel",
  DialogPopup: "DialogPopup",
  DialogTitle: "DialogTitle",
}));
vi.mock("~/components/ui/group", () => ({ Group: "Group", GroupSeparator: "GroupSeparator" }));
vi.mock("~/components/ui/menu", () => ({
  Menu: "Menu",
  MenuItem: "MenuItem",
  MenuItemLabel: "MenuItemLabel",
  MenuPopup: "MenuPopup",
  MenuTrigger: "MenuTrigger",
}));
vi.mock("~/components/ui/popover", () => ({
  Popover: "Popover",
  PopoverPopup: "PopoverPopup",
  PopoverTrigger: "PopoverTrigger",
}));
vi.mock("~/components/ui/tooltip", () => ({
  useTooltipScrollTracker: () => null,
  useTooltipHoldPositionOnExit: () => false,
  Tooltip: "Tooltip",
  TooltipPopup: "TooltipPopup",
  TooltipTrigger: ({ render, children }: { render?: ReactElement; children?: ReactNode }) =>
    render ? cloneElement(render, undefined, children) : children,
}));
vi.mock("~/components/ui/button", () => ({ Button: "button" }));
vi.mock("~/components/ui/checkbox", () => ({ Checkbox: "Checkbox" }));
vi.mock("~/components/ui/input", () => ({ Input: "Input" }));
vi.mock("~/components/ui/radio-group", () => ({ RadioGroup: "RadioGroup" }));
vi.mock("~/components/ui/scroll-area", () => ({ ScrollArea: "ScrollArea" }));
vi.mock("~/components/ui/spinner", () => ({ Spinner: "Spinner" }));
vi.mock("~/components/ui/textarea", () => ({ Textarea: "Textarea" }));
vi.mock("~/components/ui/toggle", () => ({ toggleVariants: () => "" }));
vi.mock("./AnimatedHeight", () => ({ AnimatedHeight: "AnimatedHeight" }));

const renderers: ReturnType<typeof create>[] = [];
// ThreadDetailsPanel keeps this component mounted behind React.memo when threads change.
const MemoGitActionsControl = memo(GitActionsControl);
const props = (thread: string, cwd: string) => ({
  name: "Project",
  gitCwd: cwd,
  activeThreadRef: {
    environmentId: EnvironmentId.make("environment"),
    threadId: ThreadId.make(thread),
  },
});

async function renderActions(thread: string, cwd: string) {
  let renderer!: ReturnType<typeof create>;
  await act(async () => {
    renderer = create(
      createElement(
        GTProvider,
        { locale: "en", translations: {} },
        createElement(MemoGitActionsControl, props(thread, cwd)),
      ),
    );
  });
  renderers.push(renderer);
  return renderer;
}

async function clickQuickAction(renderer: ReturnType<typeof create>) {
  const button = renderer.root
    .findAllByType("button")
    .find(
      (button) =>
        button.props["data-toolbar-control"] !== undefined &&
        button.props.onClick &&
        !button.props.disabled,
    );
  expect(button).toBeDefined();
  await act(async () => {
    button!.props.onClick({});
  });
}

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setTimeout,
    clearTimeout,
  });
  vi.stubGlobal("document", {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    visibilityState: "visible",
  });
  state.scopes = new Set([AuthSourceControlWriteScope]);
  state.primaryScopes = new Set([AuthSourceControlWriteScope]);
  state.actions = [];
  state.toasts = [];
});

afterEach(async () => {
  await act(async () => {
    for (const renderer of renderers.splice(0)) renderer.unmount();
  });
  vi.unstubAllGlobals();
});

describe("Git action targets across thread navigation", () => {
  it("keeps action success scoped to the thread that produced it", async () => {
    const renderer = await renderActions("first", "/first");
    await clickQuickAction(renderer);
    expect(renderer.root.findAllByProps({ role: "status" })).toHaveLength(1);
    await act(async () => {
      renderer.update(
        createElement(
          GTProvider,
          { locale: "en", translations: {} },
          createElement(MemoGitActionsControl, props("second", "/second")),
        ),
      );
    });
    expect(renderer.root.findAllByProps({ role: "status" })).toHaveLength(0);
  });

  it("runs the memoized panel button in the current thread after navigation", async () => {
    const renderer = await renderActions("first", "/first");
    for (const [thread, cwd] of [
      ["first", "/first"],
      ["second", "/second"],
      ["first", "/first"],
    ] as const) {
      await act(async () => {
        renderer.update(
          createElement(
            GTProvider,
            { locale: "en", translations: {} },
            createElement(MemoGitActionsControl, props(thread, cwd)),
          ),
        );
      });
      await clickQuickAction(renderer);
      expect(state.actions.at(-1)).toMatchObject({ scope: { cwd }, input: { threadId: thread } });
    }
  });
});
