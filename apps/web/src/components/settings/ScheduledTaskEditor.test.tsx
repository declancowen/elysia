// @vitest-environment jsdom
import { act, render as renderDom } from "../../../test/render";
import { type ReactNode } from "react";
import { DEFAULT_CLIENT_SETTINGS, DEFAULT_SERVER_SETTINGS } from "@elysiatools/contracts/settings";
import {
  EnvironmentId,
  ProjectId,
  ThreadId,
  ScheduledTaskId,
} from "@elysiatools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type ScheduledTask } from "@elysiatools/contracts/scheduledTask";
import { type ModelSelection } from "@elysiatools/contracts/modelSelection";
import { type ServerProvider } from "@elysiatools/contracts/server";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { type Project } from "../../types";
import { ScheduledTaskEditor } from "./ScheduledTaskEditor";

const state = vi.hoisted(() => ({
  projects: [] as Project[],
  providers: [] as ServerProvider[],
  tasks: [] as ScheduledTask[],
  threads: new Map<
    string,
    {
      id: ThreadId;
      title?: string;
      modelSelection: ModelSelection;
      runtimeMode: "full-access";
      interactionMode: "default";
    }
  >(),
  save: vi.fn(),
  close: vi.fn(),
  toast: vi.fn(),
}));
const environmentId = EnvironmentId.make("scheduled-editor-local");
const instanceId = ProviderInstanceId.make("claudeAgent");
vi.mock("@effect/atom-react", async (original) => ({
  ...(await original<typeof import("@effect/atom-react")>()),
  useAtomValue: (atom: string) =>
    atom === "providers"
      ? state.providers
      : atom === "permission"
        ? true
        : atom === "keybindings"
          ? []
          : undefined,
}));
vi.mock("../../state/server", async () => {
  const { Atom } = await import("effect/reactivity");
  const config = Atom.make(null);
  return {
    EMPTY_SERVER_PROVIDERS: [],
    primaryServerKeybindingsAtom: "keybindings",
    serverEnvironment: {
      scheduledTasksLive: () => "tasks",
      configValueAtom: () => config,
      refreshProviders: "refresh",
      providersValueAtom: () => "providers",
      upsertScheduledTask: { permissionAtom: () => "permission" },
    },
  };
});
vi.mock("../../state/query", () => ({
  useEnvironmentQuery: (query: unknown) => ({
    data: query === null ? null : { tasks: state.tasks },
    error: null,
  }),
}));
vi.mock("../../state/threads", () => ({ threadFamilies: { familyAtom: () => "thread-family" } }));
vi.mock("../../state/queries", () => ({
  useThreadSearch: () => ({ matches: [], query: "", isPending: false }),
}));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => state.save }));
vi.mock("../../state/session", () => ({ readEnvironmentScope: () => true }));
vi.mock("../../state/entities", () => ({
  useProjects: () => state.projects,
  useVisibleThreadShells: () => [],
  useThreadShell: (ref: { threadId: ThreadId } | null) =>
    ref ? (state.threads.get(ref.threadId) ?? null) : null,
}));
vi.mock("../../state/environments", () => ({
  useEnvironment: () => ({ connection: { phase: "connected" }, serverConfig: {} }),
}));
vi.mock("../../state/assets", () => ({ projectFaviconUrlAtom: () => "favicon" }));
vi.mock("../../hooks/useSettings", () => ({
  useEnvironmentModelPreferences: () => ({ favorites: [] }),
  useToggleEnvironmentModelFavorite: () => vi.fn(),
  useCodeWorkspace: () => false,
  useEnvironmentSettings: () => DEFAULT_SERVER_SETTINGS,
  useClientSettings: (select: (settings: typeof DEFAULT_CLIENT_SETTINGS) => unknown) =>
    select(DEFAULT_CLIENT_SETTINGS),
  useUpdateClientSettings: () => vi.fn(),
}));
vi.mock("./SettingsScopeContext", () => ({
  useSettingsScope: () => ({
    scope: { kind: "all", members: [], environmentIds: [environmentId] },
    connectedEnvironments: [],
  }),
}));
// Prompt mention interactions have their own suite; this exercises destination and model saves.
vi.mock("./ScheduledTaskPrompt", () => ({
  ScheduledTaskPrompt: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label="Scheduled task prompt"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
vi.mock("../ui/toast", () => ({
  toastManager: { add: state.toast },
  stackedThreadToast: (value: unknown) => value,
}));
// jsdom has no layout viewport; keep the real model picker and render its virtual rows.
vi.mock("@legendapp/list/react", () => ({
  LegendList: ({
    data,
    renderItem,
  }: {
    data: string[];
    renderItem: (entry: { item: string; index: number }) => ReactNode;
  }) => (
    <div>
      {data.map((item, index) => (
        <div key={item}>{renderItem({ item, index })}</div>
      ))}
    </div>
  ),
}));

const agent: Project = {
  environmentId,
  id: ProjectId.make("scheduled-alex"),
  title: "Alex",
  workspaceRoot: "/agents/alex",
  repositoryIdentity: null,
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-10-08T00:00:00Z",
  updatedAt: "2026-10-08T00:00:00Z",
  agentProfile: {
    instructions: "Help finish the work.",
    title: "Assistant",
    avatar: { preset: "brain", color: "blue" },
    archived: false,
    notificationsEnabled: true,
    conversationThreadId: ThreadId.make("alex-dedicated"),
  },
};
const channel: Project = {
  ...agent,
  id: ProjectId.make("scheduled-team"),
  title: "Team",
  agentProfile: {
    ...agent.agentProfile!,
    conversationThreadId: ThreadId.make("team-dedicated"),
    group: {
      memberProjectIds: [agent.id, ProjectId.make("foreign-member")],
      leadProjectId: agent.id,
    },
  },
};
const project: Project = {
  ...agent,
  id: ProjectId.make("scheduled-project"),
  title: "Website",
  workspaceRoot: "/website",
  agentProfile: undefined,
};
const click = (element: HTMLElement) => act(async () => element.click());
function button(name: string) {
  const element = [...document.querySelectorAll<HTMLElement>("button")].find(
    (candidate) =>
      candidate.getAttribute("aria-label") === name || candidate.textContent?.trim() === name,
  );
  expect(element, `Button ${name}`).toBeDefined();
  return element!;
}
function destination() {
  const label = [...document.body.querySelectorAll("label")].find((entry) =>
    entry.textContent?.startsWith("Project, agent or channel"),
  )!;
  return document.getElementById(label.htmlFor)!;
}
async function selectDestination(name: string) {
  await click(destination());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (candidate) => candidate.textContent?.trim() === name,
  );
  expect(option, `Destination ${name}`).toBeDefined();
  await click(option!);
}
async function selectModel(name: string) {
  await click(button("Scheduled task model"));
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((entry) =>
    entry.textContent?.includes(name),
  );
  expect(option, `Model ${name}`).toBeDefined();
  await click(option!);
  expect(button("Scheduled task model").textContent).toContain(name);
}
async function fillDetails() {
  await act(async () => {
    const title = document.body.querySelector<HTMLInputElement>(
      'input[placeholder="e.g. Check for Sentry issues"]',
    )!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      title,
      "Daily review",
    );
    title.dispatchEvent(new Event("input", { bubbles: true }));
    const prompt = document.body.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
      prompt,
      "Review the latest changes.",
    );
    prompt.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  state.tasks = [];
  state.projects = [
    project,
    agent,
    channel,
    {
      ...agent,
      id: ProjectId.make("archived-agent"),
      title: "Archived agent",
      agentProfile: { ...agent.agentProfile!, archived: true },
    },
    {
      ...channel,
      id: ProjectId.make("archived-channel"),
      title: "Archived channel",
      agentProfile: { ...channel.agentProfile!, archived: true },
    },
    {
      ...agent,
      environmentId: EnvironmentId.make("other-environment"),
      id: ProjectId.make("foreign-member"),
      title: "Foreign agent",
    },
  ];
  state.providers = [
    {
      instanceId,
      driver: ProviderDriverKind.make("claudeAgent"),
      enabled: true,
      installed: true,
      version: "0.3.9",
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-10-08T00:00:00Z",
      models: [
        {
          slug: "model-fast",
          name: "Fast model",
          isDefault: true,
          isCustom: false,
          capabilities: {},
        },
        { slug: "model-careful", name: "Careful model", isCustom: false, capabilities: {} },
      ],
      skills: [],
      slashCommands: [],
    },
  ];
  state.threads = new Map(
    [agent, channel].map((entry) => [
      entry.agentProfile!.conversationThreadId!,
      {
        id: entry.agentProfile!.conversationThreadId!,
        modelSelection: { instanceId, model: "model-fast" },
        runtimeMode: "full-access",
        interactionMode: "default",
      },
    ]),
  );
  state.save.mockResolvedValue({ _tag: "Success", value: {} });
});
afterEach(async () => {
  vi.unstubAllGlobals();
});

it("groups destinations with icons and excludes archived and other-environment spaces", async () => {
  await using _screen = await renderDom(view(), { router: false });
  expect(destination().querySelector("svg")).not.toBeNull();
  await click(destination());
  expect(
    [...document.querySelectorAll('[data-slot="select-group-label"]')].map(
      (entry) => entry.textContent,
    ),
  ).toEqual(["Agents", "Channels", "Projects"]);
  const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(options.map((entry) => entry.textContent?.trim())).toEqual(["Alex", "Team", "Website"]);
  for (const option of options) expect(option.querySelector("svg")).not.toBeNull();
  const team = options.find((entry) => entry.textContent?.trim() === "Team")!;
  expect(team.querySelectorAll(".agent-avatar")).toHaveLength(1);
  await click(team);
  expect(destination().textContent).toContain("Team");
  expect(destination().querySelectorAll(".agent-avatar")).toHaveLength(1);
});

it("lets an agent task change model and saves the choice in its dedicated thread", async () => {
  await using _screen = await renderDom(view(), { router: false });
  await selectDestination("Alex");
  expect(destination().querySelector(".agent-avatar")).not.toBeNull();
  await selectModel("Careful model");
  await fillDetails();
  await click(button("Create task"));
  expect(state.save).toHaveBeenCalledWith({
    environmentId,
    input: expect.objectContaining({
      projectId: agent.id,
      threadId: agent.agentProfile!.conversationThreadId,
      modelSelection: { instanceId, model: "model-careful" },
    }),
  });
  expect(state.close).toHaveBeenCalledOnce();
  expect(state.toast).not.toHaveBeenCalled();
});

it("follows the newly selected agent's model before accepting an explicit override", async () => {
  await using _screen = await renderDom(view(), { router: false });
  await selectModel("Careful model");
  await selectDestination("Alex");
  expect(button("Scheduled task model").textContent).toContain("Fast model");
  await fillDetails();
  await click(button("Create task"));
  expect(state.save).toHaveBeenCalledWith({
    environmentId,
    input: expect.objectContaining({
      projectId: agent.id,
      threadId: agent.agentProfile!.conversationThreadId,
      modelSelection: { instanceId, model: "model-fast" },
    }),
  });
});

it("refuses an agent destination whose dedicated chat is unavailable", async () => {
  await using _screen = await renderDom(view(), { router: false });
  state.threads.delete(agent.agentProfile!.conversationThreadId!);
  await selectDestination("Alex");
  await fillDetails();
  await click(button("Create task"));
  expect(state.save).not.toHaveBeenCalled();
  expect(state.close).not.toHaveBeenCalled();
  expect(state.toast).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Agent chat is unavailable" }),
  );
});

it("routes a channel task to its dedicated thread and keeps member models", async () => {
  await using _screen = await renderDom(view(), { router: false });
  await selectDestination("Team");
  expect(document.body.textContent).toContain("Channel members use their own selected models.");
  expect(document.body.querySelector('[aria-label="Scheduled task model"]')).toBeNull();
  await fillDetails();
  await click(button("Create task"));
  expect(state.save).toHaveBeenCalledWith({
    environmentId,
    input: expect.objectContaining({
      projectId: channel.id,
      threadId: channel.agentProfile!.conversationThreadId,
    }),
  });
  expect(state.close).toHaveBeenCalledOnce();
});

it("asks for a replacement when an agent's saved model is no longer installed", async () => {
  const id = agent.agentProfile!.conversationThreadId!;
  state.threads.set(id, {
    ...state.threads.get(id)!,
    modelSelection: { instanceId, model: "retired-model" },
  });
  await using _screen = await renderDom(view(), { router: false });
  await selectDestination("Alex");
  await fillDetails();
  expect(document.body.textContent).toContain("The saved model (retired-model) is unavailable");
  expect(button("Create task").hasAttribute("disabled")).toBe(true);
  await selectModel("Careful model");
  await click(button("Create task"));
  expect(state.save).toHaveBeenCalledWith({
    environmentId,
    input: expect.objectContaining({ modelSelection: { instanceId, model: "model-careful" } }),
  });
});

it.each([false, true])(
  "preserves a project task's destination when saving (bound: %s)",
  async (bound) => {
    const threadId = ThreadId.make("existing-project-chat");
    const task: ScheduledTask | null = bound
      ? {
          id: ScheduledTaskId.make("bound-project-task"),
          title: "Daily review",
          prompt: "Review the latest changes.",
          enabled: true,
          schedule: { type: "interval", everyMs: 60_000 },
          projectId: project.id,
          threadId,
          workspaceStrategy: { type: "root" },
          modelSelection: { instanceId, model: "model-fast" },
          runtimeMode: "full-access",
          interactionMode: "default",
          createdBy: "user",
          creationSource: "web",
          createdAt: "2026-10-08T00:00:00.000Z",
          updatedAt: "2026-10-08T00:00:00.000Z",
          nextRunAt: null,
          lastRunAt: null,
          lastRunStatus: "never",
          lastRunError: null,
          runCount: 0,
          sendMode: "queue",
        }
      : null;
    if (task) {
      state.tasks = [task];
      state.threads.set(threadId, {
        id: threadId,
        title: "Existing project chat",
        modelSelection: { instanceId, model: "model-careful" },
        runtimeMode: "full-access",
        interactionMode: "default",
      });
    }
    await using _screen = await renderDom(view(task), { router: false });
    await fillDetails();
    await click(button(bound ? "Save task" : "Create task"));
    expect(state.save).toHaveBeenCalledWith({
      environmentId,
      input: expect.objectContaining({
        projectId: project.id,
        threadId: bound ? threadId : null,
        workspaceStrategy: { type: "root" },
      }),
    });
    if (bound) {
      expect(button("Scheduled task model").hasAttribute("disabled")).toBe(true);
      expect(button("Scheduled task model").textContent).toContain("Careful model");
    }
    expect(state.close).toHaveBeenCalledOnce();
  },
);

it("saves a one-time task from its date and local time", async () => {
  await using _screen = await renderDom(view(), { router: false });
  await fillDetails();
  await click(button("Once"));
  const runAt = document.querySelector<HTMLInputElement>('input[type="datetime-local"]');
  expect(runAt).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      runAt,
      "2027-01-15T09:30",
    );
    runAt!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click(button("Create task"));
  expect(state.save).toHaveBeenCalledWith({
    environmentId,
    input: expect.objectContaining({
      schedule: { type: "once", runAt: new Date("2027-01-15T09:30").toISOString() },
    }),
  });
  expect(state.close).toHaveBeenCalledOnce();
});

it("keeps a one-time draft open until its run time is valid", async () => {
  await using _screen = await renderDom(view(), { router: false });
  await fillDetails();
  await click(button("Once"));
  await click(button("Create task"));
  expect(state.save).not.toHaveBeenCalled();
  expect(state.close).not.toHaveBeenCalled();
  expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Invalid run time" }));
});

vi.mock("vite-plus/test/browser", () => ({
  page: { elementLocator: () => ({}) },
  utils: { getElementLocatorSelectors: () => ({}) },
}));

function view(task: ScheduledTask | null = null) {
  return (
    <ScheduledTaskEditor
      initialEnvironmentId={environmentId}
      task={task}
      onClose={state.close}
      inline
    />
  );
}
