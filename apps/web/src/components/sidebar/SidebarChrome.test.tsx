vi.mock("vite-plus/test/browser", () => ({
  page: { elementLocator: () => ({}) },
  utils: { getElementLocatorSelectors: () => ({}) },
}));
import { render as renderUi } from "../../../test/render";
import { act } from "../../../test/act";
import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { GTProvider, initializeGT } from "gt-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { expect, it, vi } from "vite-plus/test";
import { SidebarProvider, useSidebar } from "../ui/sidebar";
import { RECENT_THREADS_EXPANSION_KEY, RecentThreadsHeader } from "./RecentThreadsHeader";
import {
  AppNavigationRail,
  SidebarChromeFooter,
  SidebarChromeHeader,
  SidebarHeaderSearch,
  SidebarNewChatButton,
  SidebarUtilityMenu,
} from "./SidebarChrome";
import { useUiStateStore } from "~/uiStateStore";
import { useAgentSidebarStore } from "../agents/agentSidebarStore";
import { CommandDialog } from "../ui/command";
import { SidebarThreadSearch } from "./SidebarThreadHeader";
import { createSearchHighlight } from "./SidebarSearchResults";

// @vitest-environment jsdom

const state = vi.hoisted(() => ({
  pathname: "/",
  settings: { workspaceMode: "code" as "code" | "work", legacySidebarEnabled: true },
  connected: true,
  startScratchThread: vi.fn(),
  updateSettings: vi.fn(),
  navigate: vi.fn(),
  pullRequestsSupported: true,
  listeners: new Set<() => void>(),
}));

const subscribe = (listener: () => void) => {
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
};

vi.mock("~/hooks/useSettings", () => ({
  useCodeWorkspace: () =>
    useSyncExternalStore(subscribe, () => state.settings).workspaceMode === "code",
  useClientSettings: (select: (settings: typeof state.settings) => unknown) =>
    select(useSyncExternalStore(subscribe, () => state.settings)),
  useUpdateClientSettings: () => state.updateSettings,
  updateClientSettings: (patch: Partial<typeof state.settings>) => state.updateSettings(patch),
  getEnvironmentIdentificationMode: () => "pill",
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => state.navigate,
  useRouter: () => ({ preloadRoute: vi.fn(async () => {}) }),
  useLocation: (options: { select: (location: { pathname: string }) => unknown }) =>
    options.select({ pathname: useSyncExternalStore(subscribe, () => state.pathname) }),
  Link: () => null,
}));

vi.mock("~/state/environments", () => ({
  usePrimaryEnvironmentId: () => EnvironmentId.make("local"),
  useIssuesSupported: () => false,
  useEnvironments: () => {
    const pullRequests = useSyncExternalStore(subscribe, () => state.pullRequestsSupported);
    return {
      environments: [{ serverConfig: { environment: { capabilities: { pullRequests } } } }],
    };
  },
}));

function SidebarVisibility() {
  const { open } = useSidebar();
  return <output aria-label="Sidebar visibility">{open ? "Open" : "Closed"}</output>;
}

it("navigates rail pages and keeps the thread switcher in Workspace", async () => {
  initializeGT({ defaultLocale: "en", locales: ["en"] });
  vi.stubGlobal("cookieStore", { set: vi.fn(async () => {}) });

  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  state.pathname = "/usage";
  state.settings = { workspaceMode: "code", legacySidebarEnabled: true };
  state.pullRequestsSupported = true;
  state.navigate.mockReset();
  state.updateSettings.mockImplementation((patch: Partial<typeof state.settings>) => {
    state.settings = { ...state.settings, ...patch };
    for (const listener of state.listeners) listener();
  });
  const container = document.createElement("div");
  document.body.append(container);
  await using root = await renderUi(null, { container: container, router: false });
  const render = () => {
    for (const listener of state.listeners) listener();
    root.rerender(
      <GTProvider locale="en" translations={{}}>
        <SidebarProvider defaultOpen={false}>
          <SidebarVisibility />
          <AppNavigationRail />
          <SidebarChromeHeader isElectron={false} />
          <SidebarChromeFooter />
        </SidebarProvider>
      </GTProvider>,
    );
  };
  const button = (label: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  try {
    await act(async () => render());
    expect(
      [...container.querySelectorAll("button")]
        .map((el) => el.getAttribute("aria-label"))
        .filter(Boolean),
    ).toEqual([
      "Workspace",
      "Agents",
      "Pages",
      "Tasks",
      "Scheduled",
      "Projects",
      "Pull requests",
      "Settings",
      "MCP",
      "Code workspace · Switch to Work",
      "Stats",
      "Switch to Thread view",
    ]);
    expect(button("Stats").getAttribute("aria-current")).toBe("page");
    expect(container.querySelector('[aria-label="Sidebar visibility"]')?.textContent).toBe(
      "Closed",
    );
    await act(async () => button("Agents").click());
    expect(container.querySelector('[aria-label="Sidebar visibility"]')?.textContent).toBe(
      "Closed",
    );
    expect(state.navigate).toHaveBeenLastCalledWith({ to: "/agents", search: {} });
    state.pathname = "/local/agent-thread";
    await act(async () => render());
    expect(button("Agents").getAttribute("aria-current")).toBe("page");
    expect(button("Workspace").getAttribute("aria-current")).toBeNull();
    await act(async () => button("Pages").click());
    expect(state.navigate).toHaveBeenLastCalledWith({ to: "/pages" });
    state.pathname = "/pages/page-reference";
    await act(async () => render());
    expect(button("Pages").getAttribute("aria-current")).toBe("page");
    await act(async () => button("Tasks").click());
    expect(state.navigate).toHaveBeenLastCalledWith({ to: "/tasks", search: {} });
    state.pathname = "/tasks";
    await act(async () => render());
    expect(button("Tasks").getAttribute("aria-current")).toBe("page");
    await act(async () => button("Scheduled").click());
    expect(state.navigate).toHaveBeenLastCalledWith({ to: "/settings/scheduled-tasks" });
    expect(useAgentSidebarStore.getState().active).toBe(false);
    await act(async () => button("Projects").click());
    expect(state.navigate).toHaveBeenLastCalledWith({ to: "/projects" });
    await act(async () => button("MCP").click());
    expect(state.navigate).toHaveBeenLastCalledWith({ to: "/integrations/mcp" });
    state.pathname = "/integrations/mcp";
    await act(async () => render());
    expect(button("MCP").getAttribute("aria-current")).toBe("page");
    expect(button("Settings").getAttribute("aria-current")).toBeNull();
    state.pathname = "/settings/mcp";
    await act(async () => render());
    expect(button("Settings").getAttribute("aria-current")).toBe("page");
    expect(button("MCP").getAttribute("aria-current")).toBeNull();
    await act(async () => button("Workspace").click());
    expect(state.navigate).toHaveBeenLastCalledWith({ href: "/" });
    state.pathname = "/";
    await act(async () => render());
    expect(useAgentSidebarStore.getState().active).toBe(false);
    expect(button("Workspace").getAttribute("aria-current")).toBe("page");
    await act(async () => button("Switch to Thread view").click());
    expect(state.settings.legacySidebarEnabled).toBe(false);
    expect(button("Switch to Project view")).not.toBeNull();
    await act(async () => button("Code workspace · Switch to Work").click());
    expect(state.settings.workspaceMode).toBe("work");
    expect(container.querySelector('[aria-label="Pull requests"]')).toBeNull();
    state.pathname = "/settings";
    await act(async () => render());
    expect(button("Work workspace · Switch to Code")).not.toBeNull();
    expect(button("Switch to Project view")).not.toBeNull();
    expect(button("Settings").getAttribute("aria-current")).toBe("page");
    await act(async () => button("Work workspace · Switch to Code").click());
    expect(button("Pull requests")).not.toBeNull();
    state.pullRequestsSupported = false;
    await act(async () => render());
    expect(container.querySelector('[aria-label="Pull requests"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    state.pullRequestsSupported = true;
    vi.unstubAllGlobals();
  }
});

vi.mock("~/hooks/useScratchProject", () => ({
  useScratchProject: () => ({
    scratchEnvironmentId: (environmentId: EnvironmentId | null) =>
      state.connected ? environmentId : null,
    startScratchThread: state.startScratchThread,
  }),
}));

vi.mock("./SidebarUpdatePill", () => ({
  SidebarUpdatePill: () => null,
  SidebarUpdateArchitectureWarning: () => null,
}));

vi.mock("./SidebarThreadUndoNotice", () => ({ SidebarThreadUndoNotice: () => null }));

it("keeps Work/Code beside Settings, preserves sidebar layout, and hides both switches in Settings and Stats", async () => {
  initializeGT({ defaultLocale: "en", locales: ["en"] });
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  state.pathname = "/";
  state.settings = { workspaceMode: "code", legacySidebarEnabled: true };
  state.connected = true;
  const originalProjectExpansion = useUiStateStore.getState().projectExpandedById;
  useUiStateStore.setState({ projectExpandedById: {} });
  state.startScratchThread.mockReset();
  state.updateSettings.mockImplementation((patch: Partial<typeof state.settings>) => {
    state.settings = { ...state.settings, ...patch };
  });
  const container = document.createElement("div");
  document.body.append(container);
  await using root = await renderUi(null, { container: container, router: false });
  const environmentId = EnvironmentId.make("local");
  const render = () => {
    for (const listener of state.listeners) listener();
    root.rerender(
      <GTProvider locale="en" translations={{}}>
        <SidebarProvider>
          <SidebarUtilityMenu />
          <RecentThreadsHeader environmentId={environmentId} />
        </SidebarProvider>
      </GTProvider>,
    );
  };
  const button = (label: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const labels = () =>
    [...container.querySelectorAll("button[aria-label]")].map((element) =>
      element.getAttribute("aria-label"),
    );

  try {
    await act(async () => render());
    expect(labels().slice(0, 2)).toEqual(["Settings", "Code workspace · Switch to Work"]);
    expect(labels().slice(0, 5)).toEqual([
      "Settings",
      "Code workspace · Switch to Work",
      "Stats",
      "Switch to Thread view",
      "Pull Requests",
    ]);
    await act(async () => button("Code workspace · Switch to Work")!.click());
    await act(async () => render());
    expect(state.settings).toEqual({ workspaceMode: "work", legacySidebarEnabled: true });
    expect(button("Pull Requests")).toBeNull();
    expect(labels().slice(0, 4)).toEqual([
      "Settings",
      "Work workspace · Switch to Code",
      "Stats",
      "Switch to Thread view",
    ]);
    expect(button("Work workspace · Switch to Code")).not.toBeNull();
    await act(async () => button("Work workspace · Switch to Code")!.click());
    await act(async () => render());
    expect(button("Pull Requests")).not.toBeNull();
    await act(async () => button("Switch to Thread view")!.click());
    await act(async () => render());
    expect(state.settings.legacySidebarEnabled).toBe(false);
    expect(button("Switch to Project view")).not.toBeNull();
    expect(button("Switch to Thread view")).toBeNull();
    await act(async () => button("Switch to Project view")!.click());
    await act(async () => render());
    expect(state.settings.legacySidebarEnabled).toBe(true);

    await act(async () => button("Chats")!.click());
    expect(useUiStateStore.getState().projectExpandedById[RECENT_THREADS_EXPANSION_KEY]).toBe(
      false,
    );
    state.settings = { ...state.settings, legacySidebarEnabled: false };
    await act(async () => render());
    expect(button("Chats")!.getAttribute("aria-expanded")).toBe("false");
    state.settings = { ...state.settings, legacySidebarEnabled: true };
    await act(async () => render());

    await act(async () => button("New chat")!.click());
    expect(state.startScratchThread).toHaveBeenCalledWith(environmentId);
    expect(useUiStateStore.getState().projectExpandedById[RECENT_THREADS_EXPANSION_KEY]).toBe(true);
    state.connected = false;
    await act(async () => render());
    expect(button("New chat")!.disabled).toBe(true);
    await act(async () => button("New chat")!.click());
    expect(state.startScratchThread).toHaveBeenCalledTimes(1);

    for (const pathname of ["/settings", "/settings/appearance", "/projects/project-key"]) {
      state.pathname = pathname;
      await act(async () => render());
      expect(container.textContent).toContain("Back");
      expect(button("Code workspace · Switch to Work")).toBeNull();
      expect(button("Switch to Thread view")).toBeNull();
    }
    state.pathname = "/usage";
    await act(async () => render());
    expect(button("Settings")).not.toBeNull();
    expect(button("Code workspace · Switch to Work")).toBeNull();
    expect(button("Switch to Thread view")).toBeNull();
    state.pathname = "/";
    await act(async () => render());
    expect(button("Code workspace · Switch to Work")).not.toBeNull();
    expect(button("Switch to Thread view")).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    useUiStateStore.setState({ projectExpandedById: originalProjectExpansion });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("starts the new top-level chat in Chats and expands the section", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const original = useUiStateStore.getState().projectExpandedById;
  useUiStateStore.setState({ projectExpandedById: { [RECENT_THREADS_EXPANSION_KEY]: false } });
  state.connected = true;
  state.startScratchThread.mockReset();
  const container = document.createElement("div");
  document.body.append(container);
  await using root = await renderUi(null, { container: container, router: false });
  try {
    await act(async () =>
      root.rerender(
        <SidebarProvider>
          <SidebarNewChatButton />
        </SidebarProvider>,
      ),
    );
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="New chat"]')!.click(),
    );
    expect(state.startScratchThread).toHaveBeenCalledWith(EnvironmentId.make("local"));
    expect(useUiStateStore.getState().projectExpandedById[RECENT_THREADS_EXPANSION_KEY]).toBe(true);
    state.connected = false;
    await act(async () =>
      root.rerender(
        <SidebarProvider>
          <SidebarNewChatButton />
        </SidebarProvider>,
      ),
    );
    expect(container.querySelector<HTMLButtonElement>('[aria-label="New chat"]')!.disabled).toBe(
      true,
    );
  } finally {
    await act(async () => root.unmount());
    useUiStateStore.setState({ projectExpandedById: original });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("opens search from its icon in each view and keeps the command shortcut available", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  document.body.append(host);
  await using root = await renderUi(null, { container: host, router: false });
  const openPalette = vi.fn();
  const keyDown = vi.fn();
  function Search() {
    const input = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState("");
    const [highlight] = useState(createSearchHighlight);
    return (
      <SidebarThreadSearch
        searchResultsId="search-results"
        searchInputRef={input}
        shortcutLabel="⌘K"
        searchQuery={query}
        onSearchQueryChange={setQuery}
        onSearchKeyDown={keyDown}
        isSearching={query.length > 0}
        onSearchFocus={() => {}}
        searchResultKeys={[]}
        searchHighlight={highlight}
        onClearSearch={() => setQuery("")}
      />
    );
  }
  try {
    await act(async () =>
      root.rerender(
        <CommandDialog onOpenChange={openPalette}>
          <SidebarHeaderSearch shortcutLabel="⌘K" />
        </CommandDialog>,
      ),
    );
    const search = host.querySelector<HTMLButtonElement>('button[aria-label="Search"]')!;
    expect(search.textContent).toBe("");
    await act(async () => search.click());
    expect(openPalette.mock.calls.at(-1)?.[0]).toBe(true);
    await act(async () =>
      root.rerender(
        <CommandDialog onOpenChange={openPalette}>
          <Search />
        </CommandDialog>,
      ),
    );
    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Search threads"]')!.click(),
    );
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Search threads"]')!;
    expect(input).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "Friday",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input.value).toBe("Friday");
    await act(async () =>
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
    );
    expect(keyDown).toHaveBeenCalled();
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Clear thread search"]')!
        .click(),
    );
    expect(input.value).toBe("");
    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Open command palette"]')!.click(),
    );
    expect(openPalette.mock.calls.at(-1)?.[0]).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
