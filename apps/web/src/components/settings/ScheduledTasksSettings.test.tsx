import { DEFAULT_CLIENT_SETTINGS } from "@elysiatools/contracts/settings";
import { EnvironmentId, ProjectId, ScheduledTaskId } from "@elysiatools/contracts/baseSchemas";
import { ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type ScheduledTask } from "@elysiatools/contracts/scheduledTask";
import { type ComponentProps, type ReactNode, isValidElement } from "react";
import { createElementTreeRenderer, elementText, visitElements } from "../../test/reactElementTree";
import { expect, it, vi } from "vite-plus/test";
import { act } from "../../../test/act";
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
  sendMode: "queue",
};

// Retained upstream dialog; the shipped native scheduled surface keeps its own tabs.
vi.mock("@elysiatools/contracts/forkPolicy", async (original) => ({
  ...(await original<typeof import("@elysiatools/contracts/forkPolicy")>()),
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
vi.mock("../../state/server", async (original) => ({
  ...(await original<typeof import("../../state/server")>()),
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
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => async () => {} }));

it.each([false, true])(
  "admits a late linked task without replacing an explicit draft: %s",
  async (userDraft) => {
    state.tasks = [];
    const publicRenderer = createElementTreeRenderer(ScheduledTasksSettings);
    using _publicRenderer = { [Symbol.dispose]: () => publicRenderer.dispose() };
    const surface = publicRenderer.render({});
    if (!isValidElement(surface) || typeof surface.type !== "function")
      throw new Error("Missing scheduled tasks owner.");
    const renderer = createElementTreeRenderer(
      surface.type as (props: ComponentProps<typeof ScheduledTasksSettings>) => ReactNode,
    );
    using _renderer = { [Symbol.dispose]: () => renderer.dispose() };
    const render = (taskId = task.id) => renderer.render({ taskId });
    const editor = (tree: unknown) =>
      visitElements(
        tree,
        (element) =>
          typeof element.type === "function" && element.type.name === "ScheduledTaskEditorDialog",
      );
    let tree = render();
    expect(editor(tree)).toBeNull();
    if (userDraft) {
      const create = visitElements(
        tree,
        (element) =>
          elementText(element.props.children) === "New task" &&
          typeof element.props.onClick === "function",
      )!;
      (create.props.onClick as () => void)();
      tree = render();
      expect(editor(tree)?.props.task).toBeNull();
    }
    const draftKey = editor(tree)?.key;
    state.tasks = [task];
    tree = render();
    expect(editor(tree)?.props.task).toEqual(userDraft ? null : task);
    if (userDraft) expect(editor(tree)?.key).toBe(draftKey);
    await act(() => (editor(tree)!.props.onClose as () => Promise<void>)());
    const next = {
      ...task,
      id: ScheduledTaskId.make("next-linked-task"),
      title: "Next linked task",
    };
    state.tasks = [task, next];
    tree = render(next.id);
    expect(editor(tree)?.props.task).toEqual(next);
  },
);
