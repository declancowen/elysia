import { setLocalStorageItem, removeLocalStorageItem } from "../../hooks/useLocalStorage";
import { GTProvider, initializeGT } from "gt-react";
import { act } from "../../../test/act";
import { AuthOrchestrationOperateScope } from "@elysiatools/contracts/auth";
import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { EditorId } from "@elysiatools/contracts/editor";
import { shortcutLabelForCommand } from "../../keybindings";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@elysiatools/shared/keybindings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { cloneElement, useState, type ReactElement, type ReactNode } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { type RemoteOpenState } from "../../remoteOpen";
import { OpenInPicker } from "./OpenInPicker";

vi.hoisted(() => {
  vi.stubGlobal("window", new EventTarget());
});

const state = vi.hoisted(() => ({
  allowed: new Set<string>(),
  remote: { mode: "local-exec" } as RemoteOpenState,
  clientEditors: ["vscode"] as readonly EditorId[],
  run: vi.fn(),
  openUrl: vi.fn(),
  setPreferred: vi.fn(),
  markHintSeen: vi.fn(),
  listeners: new Set<() => void>(),
}));

vi.mock("../../state/session", async () => {
  const { useSyncExternalStore } = await import("react");
  const readEnvironmentScope = (environmentId: string, scope: string) =>
    scope === AuthOrchestrationOperateScope && state.allowed.has(environmentId);
  return {
    readEnvironmentScope,
    useEnvironmentScope: (environmentId: string, scope: string) =>
      useSyncExternalStore(
        (listener) => {
          state.listeners.add(listener);
          return () => state.listeners.delete(listener);
        },
        () => readEnvironmentScope(environmentId, scope),
      ),
  };
});
vi.mock("../../state/shell", () => ({ shellEnvironment: { openInEditor: "openInEditor" } }));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => state.run }));
vi.mock("../../state/environments", () => ({ useEnvironment: () => ({ label: "Test host" }) }));
vi.mock("../../editorPreferences", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../editorPreferences")>();
  return {
    ...actual,
    usePreferredEditor: (available: readonly EditorId[]) => {
      const [preferred, setPreferred] = actual.usePreferredEditor(available);
      return [
        preferred,
        (editor: EditorId) => {
          state.setPreferred(editor);
          setPreferred(editor);
        },
      ] as const;
    },
  };
});
vi.mock("../../remoteOpen", () => ({
  useRemoteOpenState: () => state.remote,
  useRemoteCapableEditors: () => state.clientEditors,
  useRemoteOpenHint: () => [false, state.markHintSeen],
  openRemoteEditorUrl: state.openUrl,
}));
vi.mock("../../keybindings", () => ({
  isOpenFavoriteEditorShortcut: () => true,
  shortcutLabelForCommand: () => "Ctrl+O",
}));
vi.mock("../ui/button", () => ({ Button: "button" }));
vi.mock("../ui/group", () => ({ Group: "div", GroupSeparator: "span" }));
vi.mock("../ui/shared-tooltip", () => ({
  SharedTooltipTrigger: ({ render }: { render: ReactElement }) => render,
}));
vi.mock("../ui/menu", () => ({
  Menu: ({
    open,
    onOpenChange,
    children,
  }: {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    children: ReactNode;
  }) => {
    const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
    const visible = open ?? uncontrolledOpen;
    return (
      <div
        data-menu-open={visible}
        onDoubleClick={() => {
          setUncontrolledOpen(!visible);
          onOpenChange?.(!visible);
        }}
      >
        {children}
      </div>
    );
  },
  MenuTrigger: ({
    render,
    children,
    disabled,
  }: {
    render: ReactElement<{ disabled?: boolean }>;
    children: ReactNode;
    disabled?: boolean;
  }) => cloneElement(render, disabled === undefined ? {} : { disabled }, children),
  MenuPopup: "section",
  MenuItem: "button",
  MenuItemLabel: "span",
  MenuShortcut: "span",
}));

const primary = EnvironmentId.make("primary");
const selected = EnvironmentId.make("selected");
const editors: readonly EditorId[] = ["vscode"];
let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  initializeGT({ defaultLocale: "en", locales: ["en"] });
  state.allowed.clear();
  state.remote = { mode: "local-exec" };
  state.clientEditors = editors;
  state.run.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.openUrl.mockReset().mockResolvedValue(true);
  state.setPreferred.mockReset();
  state.markHintSeen.mockReset();
  state.listeners.clear();

  vi.stubGlobal("navigator", { platform: "Linux" });
  const events = new EventTarget();
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    dispatchEvent: (event: Event) => events.dispatchEvent(event),
    addEventListener: (type: string, callback: EventListener) => {
      events.addEventListener(type, callback);
    },
    removeEventListener: (type: string, callback: EventListener) => {
      events.removeEventListener(type, callback);
    },
  });
  removeLocalStorageItem("elysia:last-editor");
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

async function renderPicker(availableEditors: readonly EditorId[] = editors, panel = false) {
  await act(async () => {
    for (const listener of state.listeners) listener();
    const node = (
      <OpenInPicker
        environmentId={selected}
        openFavoriteEditorShortcutLabel={
          shortcutLabelForCommand(DEFAULT_RESOLVED_KEYBINDINGS, "editor.openFavorite") ?? null
        }
        availableEditors={availableEditors}
        openInCwd="/work/project"
        displayMode={panel ? "panel" : "toolbar"}
        compact={!panel}
      />
    );
    if (renderer)
      renderer.update(
        <GTProvider locale="en" translations={{}}>
          {node}
        </GTProvider>,
      );
    else
      renderer = create(
        <GTProvider locale="en" translations={{}}>
          {node}
        </GTProvider>,
      );
  });
}

function primaryButton() {
  return renderer!.root.findByProps({ "aria-label": "Open file in preferred editor" });
}

it.each(["local-exec", "remote-links"] as const)(
  "selects the preferred editor without launching a %s workspace",
  async (mode) => {
    state.allowed.add(selected);
    state.clientEditors = ["cursor", "vscode"];
    setLocalStorageItem("elysia:last-editor", "cursor", EditorId);
    state.remote =
      mode === "local-exec" ? { mode } : { mode, host: { kind: "ssh-alias", host: "test-host" } };
    await renderPicker(["cursor", "vscode"], true);
    expect(renderer!.root.findByProps({ "aria-label": "Open in Grok Build" })).toBeDefined();
    await act(async () => {
      renderer!.root.findByProps({ children: "VS Code" }).parent!.props.onClick();
    });
    expect(window.localStorage.getItem("elysia:last-editor")).toBe('"vscode"');
    const openButton = renderer!.root.findByProps({ "aria-label": "Open in VS Code" });
    expect(state.run).not.toHaveBeenCalled();
    expect(state.openUrl).not.toHaveBeenCalled();

    await act(async () => openButton.props.onClick());
    if (mode === "local-exec") {
      expect(state.run).toHaveBeenCalledExactlyOnceWith({
        environmentId: selected,
        input: { cwd: "/work/project", editor: "vscode", position: {} },
      });
    } else {
      expect(state.openUrl).toHaveBeenCalledExactlyOnceWith(
        "vscode://vscode-remote/ssh-remote+test-host/work/project?windowId=_blank",
      );
    }
  },
);

describe("host editor access", () => {
  it("rechecks the selected grant when a retained button handler runs", async () => {
    state.allowed.add(selected);
    await renderPicker();
    const open = primaryButton().props.onClick;
    state.allowed.delete(selected);
    state.allowed.add(primary);
    await act(async () => {
      open();
    });
    expect(state.run).not.toHaveBeenCalled();
    expect(state.setPreferred).not.toHaveBeenCalled();

    await renderPicker();
    expect(primaryButton().props.disabled).toBe(true);
    expect(renderer!.root.findByProps({ "aria-label": "Choose editor" }).props.disabled).toBe(true);
  });

  it("closes an open picker on revocation and launches only after a fresh grant", async () => {
    state.allowed.add(selected);
    await renderPicker();
    await act(async () => {
      renderer!.root.findByProps({ "data-menu-open": false }).props.onDoubleClick();
    });
    expect(renderer!.root.findByProps({ "data-menu-open": true })).toBeDefined();
    state.allowed.delete(selected);
    await renderPicker();
    expect(renderer!.root.findByProps({ "data-menu-open": false })).toBeDefined();
    state.allowed.add(selected);
    await renderPicker();
    expect(renderer!.root.findByProps({ "data-menu-open": false })).toBeDefined();
    await act(async () => primaryButton().props.onClick());
    expect(state.run).toHaveBeenCalledExactlyOnceWith({
      environmentId: selected,
      input: { cwd: "/work/project", editor: "vscode", position: {} },
    });
  });
});

describe("client editor links", () => {
  it("opens an SSH editor URL without host operate permission", async () => {
    state.remote = { mode: "remote-links", host: { kind: "ssh-alias", host: "test-host" } };
    await renderPicker();
    expect(primaryButton().props.disabled).toBe(false);
    await act(async () => primaryButton().props.onClick());
    expect(state.openUrl).toHaveBeenCalledExactlyOnceWith(
      "vscode://vscode-remote/ssh-remote+test-host/work/project?windowId=_blank",
    );
    expect(state.run).not.toHaveBeenCalled();
    expect(state.markHintSeen).toHaveBeenCalledOnce();
    expect(state.setPreferred).toHaveBeenCalledExactlyOnceWith("vscode");
  });

  it("does not change preferences when the client rejects the SSH URL", async () => {
    state.remote = { mode: "remote-links", host: { kind: "ssh-alias", host: "test-host" } };
    state.openUrl.mockResolvedValue(false);
    await renderPicker();
    await act(async () => primaryButton().props.onClick());
    expect(state.openUrl).toHaveBeenCalledOnce();
    expect(state.run).not.toHaveBeenCalled();
    expect(state.setPreferred).not.toHaveBeenCalled();
    expect(state.markHintSeen).not.toHaveBeenCalled();
  });
});
