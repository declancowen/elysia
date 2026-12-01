import {
  DEFAULT_CLIENT_SETTINGS,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ScheduledTaskId,
  type ScheduledTask,
} from "@elysiatools/contracts";
import { useState, type ComponentProps, type ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { act } from "../../../test/act";
import { create } from "react-test-renderer";
import { englishUi } from "../../test/englishUi";
import { ScheduledTasksSettings } from "./ScheduledTasksSettings";

const state = vi.hoisted(() => ({ tasks: [] as ScheduledTask[] }));
const environmentId = EnvironmentId.make("scheduled-link-local");
const environment = {
  environmentId,
  label: "Laptop",
  connection: { phase: "connected" },
  serverConfig: { environment: { platform: { os: "linux", machine: "server" }, capabilities: {} } },
};
const task: ScheduledTask = {
  id: ScheduledTaskId.make("linked-task"),
  title: "Linked task",
  prompt: "Review the project.",
  enabled: true,
  schedule: { type: "interval", everyMs: 60_000 },
  projectId: ProjectId.make("project"),
  threadId: null,
  workspaceStrategy: { type: "root" },
  modelSelection: { instanceId: ProviderInstanceId.make("claudeAgent"), model: "model-fast" },
  runtimeMode: "full-access",
  interactionMode: "default",
  createdBy: "user",
  creationSource: "web",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  nextRunAt: null,
  lastRunAt: null,
  lastRunStatus: "never",
  lastRunError: null,
  runCount: 0,
};

// Retained upstream dialog; the shipped native scheduled surface keeps its own tabs.
vi.mock("@elysiatools/contracts", async (original) => ({
  ...(await original<typeof import("@elysiatools/contracts")>()),
  SINGLE_PROVIDER_UI: false,
}));
vi.mock("@effect/atom-react", async (original) => ({
  ...(await original<typeof import("@effect/atom-react")>()),
  useAtomValue: (atom: string) =>
    atom === "web-scheduled-task-create-permissions" ? [true] : true,
}));
vi.mock("../../state/environmentAtomList", () => ({
  environmentAtomList: (label: string) => () => label,
  environmentIdsKey: (ids: readonly string[]) => JSON.stringify(ids),
}));
vi.mock("../../state/server", () => ({
  serverEnvironment: {
    scheduledTasksLive: () => "tasks",
    upsertScheduledTask: { permissionAtom: () => "permission" },
  },
}));
vi.mock("../../state/query", () => ({
  useEnvironmentQuery: (request: unknown) => ({
    data: request === null ? null : { tasks: state.tasks },
    error: null,
  }),
}));
vi.mock("../../state/entities", () => ({ useQuietThreadShell: () => null }));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => vi.fn() }));
vi.mock("../../hooks/useNowMinute", () => ({ useNowMinute: () => "2026-12-01T00:00" }));
vi.mock("../../hooks/useSettings", () => ({
  useClientSettings: (select: (settings: typeof DEFAULT_CLIENT_SETTINGS) => unknown) =>
    select(DEFAULT_CLIENT_SETTINGS),
}));
vi.mock("./SettingsScopeContext", () => ({
  useSettingsScope: () => ({
    scope: { kind: "all", members: [], environmentIds: [environmentId] },
    environment,
    environments: [environment],
    connectedEnvironments: [environment],
  }),
}));
vi.mock("./settingsLayout", () => ({
  SettingsPageContainer: ({ children }: { children: ReactNode }) => children,
  SettingsSection: ({
    children,
    headerAction,
  }: {
    children: ReactNode;
    headerAction?: ReactNode;
  }) => (
    <section>
      {headerAction}
      {children}
    </section>
  ),
  SettingsRow: ({ title }: { title: ReactNode }) => <div>{title}</div>,
}));
vi.mock("./ScheduledTaskEditor", () => ({
  ScheduledTaskEditor: ({
    task,
    onClose,
  }: ComponentProps<typeof import("./ScheduledTaskEditor").ScheduledTaskEditor>) => {
    const [title, setTitle] = useState(task?.title ?? "");
    return (
      <div role="dialog">
        <input
          aria-label="Task draft"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <button onClick={onClose}>Close editor</button>
      </div>
    );
  },
}));

it.each([false, true])(
  "admits a late linked task without replacing an explicit draft: %s",
  async (userDraft) => {
    state.tasks = [];
    const renderer = await act(() =>
      create(englishUi(<ScheduledTasksSettings taskId={task.id} />)),
    );
    await using _tree = { [Symbol.asyncDispose]: () => act(() => renderer.unmount()) };
    if (userDraft) {
      const create = renderer.root
        .findAllByType("button")
        .find((button) => button.findAll((node) => node.props.children === "New task").length > 0)!;
      await act(() => create.props.onClick());
      await act(() =>
        renderer.root
          .findByProps({ "aria-label": "Task draft" })
          .props.onChange({ target: { value: "My draft" } }),
      );
    }
    state.tasks = [task];
    await act(() => renderer.update(englishUi(<ScheduledTasksSettings taskId={task.id} />)));
    expect(renderer.root.findByProps({ "aria-label": "Task draft" }).props.value).toBe(
      userDraft ? "My draft" : task.title,
    );
    await act(() =>
      renderer.root
        .findAllByType("button")
        .find((button) => button.children.includes("Close editor"))!
        .props.onClick(),
    );
    const next = {
      ...task,
      id: ScheduledTaskId.make("next-linked-task"),
      title: "Next linked task",
    };
    state.tasks = [task, next];
    await act(() => renderer.update(englishUi(<ScheduledTasksSettings taskId={next.id} />)));
    expect(renderer.root.findByProps({ "aria-label": "Task draft" }).props.value).toBe(next.title);
  },
);
