vi.mock("vite-plus/test/browser", () => ({
  page: { elementLocator: () => ({}) },
  utils: { getElementLocatorSelectors: () => ({}) },
}));
import { render as renderUi, type Screen } from "../../../test/render";
import { act } from "../../../test/act";
import { makeThreadFixture } from "../../test-fixtures";
import { EnvironmentId, ProjectId, ThreadId } from "@elysiatools/contracts/baseSchemas";
import { ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type AgentProfile } from "@elysiatools/contracts/agents";
import { useConversationTabsStore } from "../../conversationTabsStore";
import { scopeThreadRef, scopeProjectRef } from "@elysiatools/client-runtime/environment";
import { type AtomCommandResult } from "@elysiatools/client-runtime/state/runtime";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { RegistryContext } from "@effect/atom-react";
import { environmentThreadShells } from "../../state/threads";
import { expect, it, vi } from "vite-plus/test";
import Edit03Icon from "@hugeicons/core-free-icons/Edit03Icon";
import ArchiveOff03Icon from "@hugeicons/core-free-icons/ArchiveOff03Icon";
import { derivePhysicalProjectKey } from "../../logicalProject";
import { type Project, type SidebarThreadSummary } from "../../types";
import { useUiStateStore } from "../../uiStateStore";
import { dismissContextMenu } from "../../contextMenuFallback";
import { AgentDetailsPopover } from "./AgentDetailsPopover";
import { AgentRoster } from "./AgentRoster";
import { AgentConversationList } from "./AgentConversationList";
import { AgentSidebarSections } from "./AgentSidebarOrganization";
import { useAgentSidebarPreferences } from "./agentSidebarPreferences";
import { closeAgentDialog, useAgentDialogStore } from "./agentDialogStore";

// @vitest-environment jsdom

type UpdateInput = {
  environmentId: EnvironmentId;
  input: { projectId: ProjectId; agentProfile: AgentProfile };
};
const state = vi.hoisted(() => ({
  projects: [] as Project[],
  threads: [] as SidebarThreadSummary[],
  navigate: vi.fn(),
  update: vi.fn<(input: UpdateInput) => Promise<AtomCommandResult<void, Error>>>(),
  unarchive: vi.fn(),
  contextMenu: vi.fn(),
  toast: vi.fn(),
  mobile: false,
  activeThreadId: "ordinary-chat",
  sidebarOpen: false,
  setOpenMobile: vi.fn(),
  elysia: true,
}));
vi.mock("@elysiatools/contracts/forkPolicy", async (original) => ({
  ...(await original<typeof import("@elysiatools/contracts/forkPolicy")>()),
  get SINGLE_PROVIDER_UI() {
    return state.elysia;
  },
}));
vi.mock("../../state/entities", () => ({
  useProjects: () => state.projects,
  useThreadShells: () => state.threads,
}));
vi.mock("../../state/projects", () => ({ projectEnvironment: { update: "update" } }));
vi.mock("../../state/threads", () => ({
  threadEnvironment: { unarchive: "unarchive" },
  environmentThreadShells: { threadShellsAtom: Atom.make<ReadonlyArray<SidebarThreadSummary>>([]) },
}));
vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: (command: string) => (command === "update" ? state.update : state.unarchive),
}));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => state.navigate,
  useParams: () => ({ environmentId: "local", threadId: state.activeThreadId }),
}));
vi.mock("../../localApi", () => ({
  readLocalApi: () => ({ contextMenu: { show: state.contextMenu } }),
}));
vi.mock("../../hooks/useMediaQuery", () => ({ useMediaQuery: () => false }));
vi.mock("../ui/sidebar", () => ({
  useSidebar: () => ({ isMobile: state.mobile, setOpenMobile: state.setOpenMobile }),
}));
vi.mock("../ui/toast", () => ({ toastManager: { add: state.toast } }));

vi.mock("./useAgentConversationPreviews", () => ({
  useAgentConversationPreviews: () => ({ previews: new Map(), loading: false, failed: false }),
}));

const environmentId = EnvironmentId.make("local");
const projectId = ProjectId.make("agent-workspace");
const threadId = ThreadId.make("durable-agent-chat");
const modelSelection = { instanceId: ProviderInstanceId.make("elysia"), model: "native-model" };
const profile: AgentProfile = {
  instructions: "Research carefully and remember decisions.",
  title: "Researcher",
  avatar: { preset: "brain", color: "#C9FCED" },
  archived: false,
  notificationsEnabled: true,
  conversationThreadId: threadId,
};
const project: Project = {
  environmentId,
  id: projectId,
  title: "Alex",
  workspaceRoot: "/agents/alex",
  repositoryIdentity: null,
  defaultModelSelection: modelSelection,
  agentProfile: profile,
  scripts: [],
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt: "2026-10-01T09:00:00Z",
};
const thread: SidebarThreadSummary = makeThreadFixture({
  environmentId,
  id: threadId,
  projectId,
  title: "Alex",
  modelSelection,
  runtimeMode: "full-access",
  interactionMode: "default",
  branch: null,
  worktreePath: null,
  pullRequests: [],
  latestRun: null,
  createdAt: project.createdAt,
  updatedAt: project.updatedAt,
  archivedAt: null,
  settledOverride: null,
  settledAt: null,
  runtime: null,
  latestUserMessageAt: null,
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  hasActionableProposedPlan: false,
});
const initialExpansion = useUiStateStore.getState().projectExpandedById;
let host: HTMLDivElement;
let root: Screen;
async function render(current = true, roster = false) {
  appAtomRegistry.set(
    environmentThreadShells.threadShellsAtom as Atom.Writable<ReadonlyArray<SidebarThreadSummary>>,
    state.threads,
  );
  await act(async () =>
    root.rerender(
      <RegistryContext value={appAtomRegistry}>
        {roster ? (
          <AgentRoster />
        ) : (
          <AgentDetailsPopover
            projectRef={current ? scopeProjectRef(environmentId, projectId) : null}
          />
        )}
      </RegistryContext>,
    ),
  );
}
function button(label: string) {
  return [...document.querySelectorAll<HTMLButtonElement>('button, [role="menuitem"]')].find(
    (button) => button.getAttribute("aria-label") === label || button.textContent?.trim() === label,
  )!;
}
async function click(label: string) {
  expect(button(label), label).toBeDefined();
  await act(async () => button(label).click());
}
async function setup() {
  const resources = new AsyncDisposableStack();
  resources.defer(async () => {
    await act(async () => dismissContextMenu());
    useUiStateStore.setState({ projectExpandedById: initialExpansion });
    closeAgentDialog();
    vi.unstubAllGlobals();
  });

  useConversationTabsStore.setState({ tabs: [], activeId: null });

  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  useUiStateStore.setState({ projectExpandedById: {} });
  state.activeThreadId = "ordinary-chat";
  state.projects = [
    project,
    {
      ...project,
      id: ProjectId.make("archived-agent"),
      title: "Archived person",
      agentProfile: { ...profile, archived: true },
    },
  ];
  state.threads = [thread];
  state.navigate.mockReset().mockResolvedValue(undefined);
  state.update.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.unarchive.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.contextMenu.mockReset().mockResolvedValue("edit-agent");
  state.toast.mockReset();
  state.mobile = false;
  state.elysia = true;
  state.sidebarOpen = false;
  state.setOpenMobile.mockReset().mockImplementation((open: boolean) => {
    state.sidebarOpen = open;
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
  closeAgentDialog();
  useAgentSidebarPreferences.setState({ pinned: [], sections: [], assignment: {} });
  host = document.createElement("div");
  document.body.append(host);
  root = resources.use(await renderUi(null, { container: host, router: false }));

  return resources;
}

it("opens current-agent details and edits through the global dialog without changing chats", async () => {
  await using _fixture = await setup();
  await render();
  await click("Manage Alex");
  expect(document.body.textContent).toContain(profile.instructions);
  expect(document.body.textContent).toContain(modelSelection.model);
  expect(button("Edit agent").querySelector("path")?.getAttribute("d")).toBe(Edit03Icon[0]![1].d);
  expect(button("Edit agent").querySelector("path")?.getAttribute("stroke-width")).toBe("2");
  await click("Edit agent");
  expect(useAgentDialogStore.getState().target?.projectRef).toEqual(
    scopeProjectRef(environmentId, projectId),
  );
  expect(document.querySelector('[data-slot="popover-popup"]')).toBeNull();
  expect(state.navigate).not.toHaveBeenCalled();
});

it("opens scheduled tasks scoped to the current agent and closes the profile", async () => {
  await using _fixture = await setup();
  await render();
  await click("Manage Alex");
  await click("Scheduled");
  expect(state.navigate).toHaveBeenCalledWith({
    to: "/settings/scheduled-tasks",
    search: {
      project: derivePhysicalProjectKey(project),
      machine: environmentId,
      checkout: undefined,
    },
  });
  expect(document.querySelector('[data-slot="popover-popup"]')).toBeNull();
  expect(state.update).not.toHaveBeenCalled();
});

it("fits the popover avatar to changing name and role height without unbounded growth", async () => {
  await using _fixture = await setup();
  const name = "A long agent name ".repeat(10);
  const role = "A long agent role ".repeat(10);
  state.projects = [{ ...project, title: name, agentProfile: { ...profile, title: role } }];
  let height = 44;
  let resizeLabel: (() => void) | undefined;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly resized: ResizeObserverCallback) {}
      observe(element: Element) {
        if (element.textContent === name + role)
          resizeLabel = () =>
            this.resized(
              [
                {
                  target: element,
                  contentRect: element.getBoundingClientRect(),
                } as ResizeObserverEntry,
              ],
              this as unknown as ResizeObserver,
            );
      }
      unobserve() {}
      disconnect() {}
    },
  );
  const measure = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, 200, this.textContent === name + role ? height : 0);
    });
  try {
    await render();
    await click(`Manage ${name}`);
    const avatar = document.querySelector<HTMLElement>(
      '[data-slot="popover-popup"] .agent-avatar',
    )!;
    expect(avatar.style.height).toBe("44px");
    expect(resizeLabel).toBeDefined();
    height = 240;
    await act(async () => resizeLabel!());
    expect(avatar.style.height).toBe("64px");
    height = 34;
    await act(async () => resizeLabel!());
    expect(avatar.style.height).toBe("34px");
    expect(document.body.textContent).toContain(name + role);
  } finally {
    measure.mockRestore();
  }
});

it("opens from the roster and recovers the linked legacy archived conversation", async () => {
  await using _fixture = await setup();
  state.threads = [{ ...thread, archivedAt: "2026-10-01T10:00:00Z" }];
  await render(false, true);
  expect(document.body.textContent).toContain("Alex");
  expect(document.body.textContent).not.toContain(profile.title);
  expect(document.body.textContent).not.toContain("Archived person");
  await click("Alex");
  expect(state.unarchive).toHaveBeenCalledWith({ environmentId, input: { threadId } });
  expect(state.navigate).toHaveBeenCalledWith({
    to: "/$environmentId/$threadId",
    params: { environmentId, threadId },
  });
  expect(state.unarchive.mock.invocationCallOrder[0]).toBeLessThan(
    state.navigate.mock.invocationCallOrder[0]!,
  );
  expect(document.querySelector('[data-slot="popover-popup"]')).toBeNull();
});

it("shows agent management only for the current agent and keeps create/archive access in the right places", async () => {
  await using _fixture = await setup();
  await render(false);
  expect(host.querySelector("button")).toBeNull();
  await render(false, true);
  await click("New agent, channel or section");
  await click("New agent");
  expect(useAgentDialogStore.getState().target).toEqual({ projectRef: null });
  closeAgentDialog();
  await render();
  await click("Manage Alex");
  expect(button("Archived agents").querySelector("path")?.getAttribute("d")).toBe(
    ArchiveOff03Icon[0]![1].d,
  );
  expect(button("Archived agents").querySelector("path")?.getAttribute("stroke-width")).toBe("2");
  await click("Archived agents");
  expect(state.navigate).toHaveBeenCalledWith({ to: "/settings/archived" });
});

it("collapses Agents even when empty, persists across remounts, and expands when creating", async () => {
  await using _fixture = await setup();
  state.projects = [];
  await render(false, true);
  expect(host.textContent).toContain("No agents yet");
  await click("Agents");
  expect(host.textContent).not.toContain("No agents yet");
  expect(button("Agents").getAttribute("aria-expanded")).toBe("false");
  await act(async () => root.rerender(null));
  await render(false, true);
  expect(button("Agents").getAttribute("aria-expanded")).toBe("false");
  await click("New agent, channel or section");
  await click("New agent");
  expect(button("Agents").getAttribute("aria-expanded")).toBe("true");
  expect(host.textContent).toContain("No agents yet");
  expect(useAgentDialogStore.getState().target).toEqual({ projectRef: null });
});

it("archives directly from the roster without opening the chat and blocks the action while working", async () => {
  await using _fixture = await setup();
  await render(false, true);
  await click("Archive Alex");
  expect(state.update).toHaveBeenCalledWith({
    environmentId,
    input: { projectId, agentProfile: { ...profile, archived: true } },
  });
  expect(state.navigate).not.toHaveBeenCalled();
  state.threads = [
    {
      ...thread,
      runtime: {
        status: "waiting",
        activeRunId: null,
        providerInstanceId: modelSelection.instanceId,
        providerName: "claudeAgent",
        lastError: null,
        updatedAt: thread.updatedAt,
      },
    },
  ];
  await render(false, true);
  expect(button("Archive Alex").disabled).toBe(true);
  await click("Archive Alex");
  expect(state.update).toHaveBeenCalledOnce();
});

it("allows archiving the only starter agent and leaves an empty roster without losing its chat", async () => {
  await using _fixture = await setup();
  const starter = { ...project, title: "Your First Agent" };
  state.projects = [starter];
  await render(false, true);
  expect(button("Archive Your First Agent").disabled).toBe(false);
  await click("Archive Your First Agent");
  expect(state.update).toHaveBeenCalledWith({
    environmentId,
    input: { projectId, agentProfile: { ...profile, archived: true } },
  });
  state.projects = [{ ...starter, agentProfile: { ...profile, archived: true } }];
  await render(false, true);
  expect(host.textContent).toContain("No agents yet");
  expect(button("Archive Your First Agent")).toBeUndefined();
  expect(state.threads).toEqual([thread]);
  expect(state.unarchive).not.toHaveBeenCalled();
  expect(state.navigate).not.toHaveBeenCalled();
});

it("archives only the profile once while pending, preserving the linked conversation and retrying failures", async () => {
  await using _fixture = await setup();
  let complete!: (result: AtomCommandResult<void, Error>) => void;
  state.update.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  await render();
  await click("Manage Alex");
  await act(async () => {
    button("Archive agent").click();
    button("Archive agent").click();
  });
  expect(state.update).toHaveBeenCalledOnce();
  expect(state.update).toHaveBeenCalledWith({
    environmentId,
    input: { projectId, agentProfile: { ...profile, archived: true } },
  });
  expect(button("Archiving…").disabled).toBe(true);
  await act(async () => complete(AsyncResult.failure(Cause.fail(new Error("Offline")))));
  expect(state.toast).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Could not archive agent", description: "Offline" }),
  );
  expect(document.querySelector('[data-slot="popover-popup"]')).not.toBeNull();
  state.update.mockResolvedValue(AsyncResult.success(undefined));
  await click("Archive agent");
  expect(state.update).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[data-slot="popover-popup"]')).toBeNull();
  expect(state.unarchive).not.toHaveBeenCalled();
});

it("blocks archiving during native work", async () => {
  await using _fixture = await setup();
  state.threads = [
    {
      ...thread,
      runtime: {
        status: "waiting",
        activeRunId: null,
        providerInstanceId: modelSelection.instanceId,
        providerName: "claudeAgent",
        lastError: null,
        updatedAt: thread.updatedAt,
      },
    },
  ];
  await render();
  await click("Manage Alex");
  expect(button("Archive agent").disabled).toBe(true);
  expect(document.body.textContent).toContain("Wait for the current task to finish");
  await click("Archive agent");
  expect(state.update).not.toHaveBeenCalled();
});

it.each([true, false])(
  "right-click edits from another chat and hides archived agents (Elysia: %s)",
  async (elysia) => {
    await using _fixture = await setup();
    state.elysia = elysia;
    await render(false, true);
    expect(host.textContent).not.toContain("Archived person");
    expect(host.textContent).not.toContain("Archived agents");
    await act(async () =>
      button("Alex").dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, clientX: 20, clientY: 30 }),
      ),
    );
    expect(state.contextMenu).not.toHaveBeenCalled();
    expect(button("Edit agent").querySelector("path")?.getAttribute("d")).toBe(Edit03Icon[0]![1].d);
    expect(button("Pin agent")).toBeDefined();
    expect(button("Archive agent")).toBeDefined();
    await click("Edit agent");
    expect(useAgentDialogStore.getState().target?.projectRef).toEqual(
      scopeProjectRef(environmentId, projectId),
    );
    expect(state.navigate).not.toHaveBeenCalled();
    closeAgentDialog();
    state.contextMenu.mockResolvedValue(null);
    await act(async () =>
      button("Alex").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })),
    );
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(useAgentDialogStore.getState().target).toBeNull();
  },
);

it("keeps roster right-click and overflow actions identical", async () => {
  await using _fixture = await setup();
  await render(false, true);
  await act(async () =>
    button("Alex").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })),
  );
  const actions = () =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => ({
      label: item.textContent?.trim(),
      icon: item.querySelector("svg")?.getAttribute("data-icon"),
      variant: item.dataset.variant,
    }));
  const contextActions = actions();
  expect(contextActions.map(({ label }) => label)).toEqual([
    "Open in new tab",
    "Pin agent",
    "Edit agent",
    "Archive agent",
  ]);
  await act(async () =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  await click("Actions for Alex");
  expect(actions()).toEqual(contextActions);
  await click("Edit agent");
  expect(useAgentDialogStore.getState().target?.projectRef).toEqual(
    scopeProjectRef(environmentId, projectId),
  );
});

it("shares section actions and removes only the selected section and its assignments", async () => {
  await using _fixture = await setup();
  useAgentSidebarPreferences.setState({
    sections: [
      { id: "research", name: "Research" },
      { id: "work", name: "Work" },
    ],
    assignment: { alex: "research", friday: "work" },
  });
  await act(async () => root.rerender(<AgentSidebarSections agents={[]} renderRow={() => null} />));
  const label = [
    ...host.querySelectorAll<HTMLElement>('section[aria-label="Research"] button'),
  ].find((element) => element.textContent === "Research")!;
  expect(label).toBeDefined();
  await act(async () => label.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })));
  const actions = () =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => ({
      label: item.textContent?.trim(),
      icon: item.querySelector("svg")?.getAttribute("data-icon"),
      variant: item.dataset.variant,
    }));
  const contextActions = actions();
  expect(contextActions.map(({ label }) => label)).toEqual(["Rename section", "Delete section"]);
  await act(async () =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  await click("Manage Research");
  expect(actions()).toEqual(contextActions);
  await click("Delete section");
  expect(useAgentSidebarPreferences.getState().sections).toEqual([{ id: "work", name: "Work" }]);
  expect(useAgentSidebarPreferences.getState().assignment).toEqual({ friday: "work" });
});

it("closes the narrow sidebar only after its linked agent conversation opens successfully", async () => {
  await using _fixture = await setup();
  state.mobile = true;
  state.threads = [{ ...thread, archivedAt: "2026-10-01T10:00:00Z" }];
  state.unarchive.mockResolvedValue(AsyncResult.failure(Cause.fail(new Error("Offline"))));
  await render(false, true);
  await click("Alex");
  expect(state.navigate).not.toHaveBeenCalled();
  expect(state.setOpenMobile).not.toHaveBeenCalled();
  state.unarchive.mockResolvedValue(AsyncResult.success(undefined));
  await click("Alex");
  expect(state.navigate).toHaveBeenCalledOnce();
  expect(state.setOpenMobile).toHaveBeenCalledWith(false);
});

it("dismisses the narrow sidebar when creating from either entry point or editing from the row menu", async () => {
  await using _fixture = await setup();
  state.mobile = true;
  state.sidebarOpen = true;
  await render(false, true);
  await click("New agent, channel or section");
  await click("New agent");
  expect(useAgentDialogStore.getState().target).toEqual({ projectRef: null });
  expect(state.sidebarOpen).toBe(false);

  closeAgentDialog();
  state.sidebarOpen = true;
  state.projects = [];
  await render(false, true);
  await click("No agents yet");
  expect(useAgentDialogStore.getState().target).toEqual({ projectRef: null });
  expect(state.sidebarOpen).toBe(false);

  closeAgentDialog();
  state.sidebarOpen = true;
  state.projects = [project];
  await render(false, true);
  await click("Actions for Alex");
  const editAction = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === "Edit agent",
  );
  expect(editAction).toBeDefined();
  expect(editAction!.querySelector("path")?.getAttribute("d")).toBe(Edit03Icon[0]![1].d);
  expect(editAction!.querySelector("path")?.getAttribute("stroke-width")).toBe("2");
  await act(async () => editAction!.click());
  expect(useAgentDialogStore.getState().target?.projectRef).toEqual(
    scopeProjectRef(environmentId, projectId),
  );
  expect(state.sidebarOpen).toBe(false);
  expect(state.navigate).not.toHaveBeenCalled();
});

it("keeps the narrow sidebar open on context-menu cancellation and dismisses it only when editing", async () => {
  await using _fixture = await setup();
  state.mobile = true;
  state.sidebarOpen = true;
  state.contextMenu.mockResolvedValue(null);
  await render(false, true);
  const rightClickAgent = async () => {
    await act(async () =>
      button("Alex").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })),
    );
  };
  await rightClickAgent();
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(useAgentDialogStore.getState().target).toBeNull();
  expect(state.sidebarOpen).toBe(true);

  state.contextMenu.mockResolvedValue("edit-agent");
  await rightClickAgent();
  await click("Edit agent");
  expect(useAgentDialogStore.getState().target?.projectRef).toEqual(
    scopeProjectRef(environmentId, projectId),
  );
  expect(state.sidebarOpen).toBe(false);
  expect(state.navigate).not.toHaveBeenCalled();
});

it("keeps the current agent visible while Agents is collapsed and hides it after leaving", async () => {
  await using _fixture = await setup();
  state.activeThreadId = threadId;
  await render(false, true);
  await click("Agents");
  expect(host.textContent).toContain("Alex");
  expect(host.querySelector('[aria-current="page"]')).not.toBeNull();
  state.activeThreadId = "ordinary-chat";
  await render(false, true);
  expect(host.textContent).not.toContain("Alex");
  await click("Agents");
  expect(host.textContent).toContain("Alex");
});

vi.mock("../../hooks/useThreadActions", () => ({
  useThreadActions: () => ({ pinThread: vi.fn(), confirmAndUnpinThread: vi.fn() }),
}));

async function renderConversations(channel = false) {
  const entry = {
    project: channel
      ? {
          ...project,
          agentProfile: {
            ...profile,
            group: {
              memberProjectIds: [projectId, ProjectId.make("second-member")],
              leadProjectId: projectId,
            },
          },
        }
      : project,
    thread,
    busy: false,
  };
  await act(async () => root.rerender(<AgentConversationList agents={[entry]} ready />));
}
async function rightClickConversation() {
  await act(async () =>
    button("Open Alex chat").dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 80, clientY: 100 }),
    ),
  );
}
it.each([false, true])(
  "right-click pins and unpins an agent or channel without navigating (channel=%s)",
  async (channel) => {
    await using _fixture = await setup();
    await renderConversations(channel);
    await rightClickConversation();
    const kind = channel ? "channel" : "agent";
    expect(button(`Edit ${kind}`)).toBeDefined();
    expect(button(`Archive ${kind}`)).toBeDefined();
    await click(`Pin ${kind}`);
    const pinned = document.querySelector('[aria-label="Pinned agents and channels"]');
    expect(pinned?.querySelector('[aria-label="Open Alex chat"]')).not.toBeNull();
    expect(document.querySelectorAll('[aria-label="Open Alex chat"]')).toHaveLength(1);
    expect(state.navigate).not.toHaveBeenCalled();
    await rightClickConversation();
    await click(`Unpin ${kind}`);
    expect(document.querySelector('[aria-label="Pinned agents and channels"]')).toBeNull();
    expect(button("Open Alex chat")).toBeDefined();
  },
);
it("opens the same edit dialog from a conversation's right-click menu", async () => {
  await using _fixture = await setup();
  await renderConversations();
  await rightClickConversation();
  await click("Edit agent");
  expect(useAgentDialogStore.getState().target?.projectRef).toEqual(
    scopeProjectRef(environmentId, projectId),
  );
  expect(state.navigate).not.toHaveBeenCalled();
});

it.each([false, true])(
  "archives through the conversation right-click menu (channel=%s)",
  async (channel) => {
    await using _fixture = await setup();
    await renderConversations(channel);
    await rightClickConversation();
    await click(channel ? "Archive channel" : "Archive agent");
    expect(state.update).toHaveBeenCalledWith({
      environmentId,
      input: {
        projectId,
        agentProfile: expect.objectContaining({ archived: true, conversationThreadId: threadId }),
      },
    });
    expect(state.navigate).not.toHaveBeenCalled();
  },
);

it.each([false, true])(
  "hides the new-tab action for an open agent or channel (channel=%s)",
  async (channel) => {
    await using _fixture = await setup();
    await renderConversations(channel);
    await rightClickConversation();
    expect(button("Open in new tab")).toBeDefined();
    expect(button("Open in new tab").querySelector("svg")).not.toBeNull();
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    await act(async () => {
      const store = useConversationTabsStore.getState();
      store.open({ kind: "server", threadRef: scopeThreadRef(environmentId, threadId) });
    });
    await rightClickConversation();
    expect(button("Open in new tab")).toBeUndefined();
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    await act(async () => {
      useConversationTabsStore
        .getState()
        .open(
          { kind: "server", threadRef: scopeThreadRef(environmentId, ThreadId.make("another")) },
          true,
        );
    });
    await rightClickConversation();
    expect(button("Open in new tab")).toBeUndefined();
  },
);

it("hides the workspace roster's new-tab action for any open conversation", async () => {
  await using _fixture = await setup();
  await render(false, true);
  const rightClick = async () => {
    await act(async () =>
      button("Alex").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })),
    );
  };
  await rightClick();
  expect(button("Open in new tab")).toBeDefined();
  expect(button("Open in new tab").querySelector("svg")).not.toBeNull();
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  await act(async () => {
    const store = useConversationTabsStore.getState();
    store.open({ kind: "server", threadRef: scopeThreadRef(environmentId, threadId) });
  });
  await rightClick();
  expect(button("Open in new tab")).toBeUndefined();
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  await act(async () => {
    useConversationTabsStore
      .getState()
      .open(
        { kind: "server", threadRef: scopeThreadRef(environmentId, ThreadId.make("another")) },
        true,
      );
  });
  await rightClick();
  expect(button("Open in new tab")).toBeUndefined();
});
