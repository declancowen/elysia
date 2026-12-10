import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as AgentDelegation from "../orchestration-v2/AgentDelegation.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import {
  ProjectId,
  ScheduledTaskUpsertInput,
  ThreadId,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2Run,
  MessageId,
  RunId,
} from "@elysiatools/contracts";
import { formatAgentMention } from "@elysiatools/shared/agentMentions";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SecretRequests from "../secrets/SecretRequests.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ScheduledTaskService from "./ScheduledTaskService.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";

const decodeUpsertInput = Schema.decodeUnknownEffect(ScheduledTaskUpsertInput);
const decodeProject = Schema.decodeUnknownEffect(ProjectStore.ProjectRow);

const projectInput = {
  projectId: "project-scheduled-routing",
  title: "Release",
  hasCustomTitle: false,
  workspaceRoot: "/projects/release",
  defaultModelSelection: null,
  defaultThreadEnvMode: null,
  pinnedAt: null,
  archivedAt: null,
  autoPull: false,
  faviconPath: null,
  projectIcon: null,
  scripts: [],
  trackedFolders: [],
  createdAt: "2026-10-03T00:00:00Z",
  updatedAt: "2026-10-03T00:00:00Z",
  deletedAt: null,
};

const scheduleInput = {
  title: "Release review",
  prompt: "Review the release",
  enabled: false,
  schedule: { type: "interval", everyMs: 60_000 },
  projectId: projectInput.projectId,
  workspaceStrategy: { type: "root" },
  modelSelection: { instanceId: "elysia", model: "selected-model" },
  runtimeMode: "full-access",
  interactionMode: "default",
};

const agentProfileInput = {
  instructions: "Review releases",
  avatar: { preset: "circle", color: "#28B4FF" },
  archived: false,
  notificationsEnabled: true,
  conversationThreadId: "agent-chat",
};

it.effect("rejects a stale form save after deletion while preserving creation source", () =>
  Effect.gen(function* () {
    const layerDependencies = Layer.mergeAll(
      NodeCrypto.layer,
      Scheduler.layer,
      ManagedPolicy.layerTest(),
      Layer.mock(ThreadLaunchService.ThreadLaunchService)({}),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      Layer.mock(ThreadManagementService.ThreadManagementService)({}),
      Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedNone }),
      Layer.mock(AgentDelegation.AgentDelegation)({}),
      Layer.mock(SecretRequests.SecretRequests)({}),
    );
    yield* Effect.gen(function* () {
      const service = yield* ScheduledTaskService.ScheduledTaskService;
      const input = yield* decodeUpsertInput({
        id: "scheduled-task:edit-after-delete",
        title: "Review",
        prompt: "Review the open pull requests.",
        enabled: true,
        schedule: { type: "interval", everyMs: 60_000 },
        projectId: "project-stale-schedule",
        workspaceStrategy: { type: "root" },
        modelSelection: { instanceId: "codex", model: "gpt-5.4" },
        runtimeMode: "full-access",
        interactionMode: "default",
        createdBy: "agent",
        creationSource: "mcp",
      });
      const created = yield* service.upsert(input);
      const edit = yield* decodeUpsertInput({
        ...input,
        requireExisting: true,
        title: "Edited",
        createdBy: undefined,
        creationSource: "web",
      });
      const edited = yield* service.upsert(edit);
      expect(edited.task.title).toBe("Edited");
      expect(edited.task.createdBy).toBe("agent");
      expect(edited.task.creationSource).toBe("mcp");
      expect((yield* service.list()).tasks[0]?.creationSource).toBe("mcp");
      yield* service.delete({ id: created.task.id });

      const failure = yield* service.upsert(edit).pipe(Effect.flip);
      expect(failure.message).toBe("Schedule task not found.");
      expect((yield* service.list()).tasks).toEqual([]);

      expect((yield* service.upsert(input)).task.id).toBe(created.task.id);
    }).pipe(Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(layerDependencies))));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("preserves a due run when a save only pads the scheduled hour", () =>
  Effect.gen(function* () {
    const dueAt = DateTime.makeZonedUnsafe(
      { year: 2026, month: 7, day: 1, hour: 9, minute: 0, second: 0, millisecond: 0 },
      { timeZone: DateTime.zoneMakeLocal(), adjustForTimeZone: true },
    );
    yield* TestClock.setTime(DateTime.toEpochMillis(dueAt) - 1_000);

    const layerDependencies = Layer.mergeAll(
      NodeCrypto.layer,
      Scheduler.layer,
      ManagedPolicy.layerTest(),
      Layer.mock(ThreadLaunchService.ThreadLaunchService)({}),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      Layer.mock(ThreadManagementService.ThreadManagementService)({}),
      Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedNone }),
      Layer.mock(AgentDelegation.AgentDelegation)({}),
      Layer.mock(SecretRequests.SecretRequests)({}),
    );
    yield* Effect.gen(function* () {
      const service = yield* ScheduledTaskService.ScheduledTaskService;
      const input = yield* decodeUpsertInput({
        commandId: "schedule-time-format",
        title: "Morning review",
        prompt: "Review the open pull requests.",
        enabled: true,
        schedule: { type: "fixed_time", timeOfDay: "9:00" },
        projectId: "project-schedule-time-format",
        workspaceStrategy: { type: "root" },
        modelSelection: { instanceId: "codex", model: "gpt-5.4" },
        runtimeMode: "full-access",
        interactionMode: "default",
        creationSource: "mcp",
      });
      const created = yield* service.upsert(input);
      const expectedDueAt = DateTime.formatIso(DateTime.toUtc(dueAt));
      expect(created.task.nextRunAt).toBe(expectedDueAt);

      yield* TestClock.setTime(DateTime.toEpochMillis(dueAt) + 1_000);
      const update = yield* decodeUpsertInput({
        ...input,
        id: created.task.id,
        schedule: { type: "fixed_time", timeOfDay: "09:00" },
      });
      const updated = yield* service.upsert(update);
      expect(updated.task.nextRunAt).toBe(expectedDueAt);
      expect((yield* service.list()).tasks[0]?.nextRunAt).toBe(expectedDueAt);

      const rescheduled = yield* service.upsert({
        ...update,
        schedule: { type: "fixed_time", timeOfDay: "09:30" },
      });
      expect(rescheduled.task.nextRunAt).toBe(
        DateTime.formatIso(DateTime.toUtc(DateTime.add(dueAt, { minutes: 30 }))),
      );
    }).pipe(Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(layerDependencies))));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("routes channel schedules through the current dedicated chat and selected member", () =>
  Effect.gen(function* () {
    const channel = yield* decodeProject({
      ...projectInput,
      projectId: "channel",
      agentProfile: {
        ...agentProfileInput,
        conversationThreadId: "channel-chat",
        group: { memberProjectIds: ["lead", "designer"], leadProjectId: "lead" },
      },
    });
    const lead = yield* decodeProject({
      ...projectInput,
      projectId: "lead",
      title: "Alfred",
      agentProfile: {
        ...agentProfileInput,
        conversationThreadId: "lead-chat",
      },
    });
    const designer = yield* decodeProject({
      ...lead,
      projectId: "designer",
      title: "Designer",
      agentProfile: { ...agentProfileInput, conversationThreadId: "designer-chat" },
    });
    const calls: import("@elysiatools/contracts").AgentDelegateInput[] = [];
    let channelThreadId: ThreadId | undefined = ThreadId.make("channel-chat");
    let channelArchived = false;
    let leadArchived = false;
    let designerArchived = false;
    let leadMissing = false;
    const dependencies = Layer.mergeAll(
      ManagedPolicy.layerTest(),
      NodeCrypto.layer,
      Scheduler.layer,
      Layer.mock(SecretRequests.SecretRequests)({}),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      Layer.mock(ThreadLaunchService.ThreadLaunchService)({}),
      Layer.mock(ThreadManagementService.ThreadManagementService)({
        getThreadShell: (threadId) =>
          Effect.succeed(
            threadId === "stale-chat"
              ? ({ projectId: channel.projectId, deletedAt: null, archivedAt: null } as never)
              : null,
          ),
      }),
      Layer.mock(ProjectStore.ProjectStoreV2)({
        get: (id) => {
          if (id === "lead" && leadMissing) return Effect.succeedNone;
          const project = id === "channel" ? channel : id === "lead" ? lead : designer;
          return Effect.succeedSome({
            ...project,
            agentProfile: {
              ...project.agentProfile!,
              conversationThreadId:
                id === "channel" ? channelThreadId : project.agentProfile!.conversationThreadId,
              archived:
                id === "channel"
                  ? channelArchived
                  : id === "lead"
                    ? leadArchived
                    : designerArchived,
            },
          });
        },
      }),
      Layer.mock(AgentDelegation.AgentDelegation)({
        delegate: (input) => {
          calls.push(input);
          const member = input.agentProjectId === "lead" ? lead : designer;
          return Effect.succeed({
            projectId: member.projectId,
            threadId: member.agentProfile!.conversationThreadId!,
          });
        },
      }),
    );
    yield* Effect.gen(function* () {
      const service = yield* ScheduledTaskService.ScheduledTaskService;
      const input = yield* decodeUpsertInput({
        title: "Release review",
        prompt: "Ask the designer to review",
        enabled: false,
        schedule: { type: "interval", everyMs: 60000 },
        projectId: "channel",
        threadId: null,
        workspaceStrategy: { type: "root" },
        modelSelection: { instanceId: "elysia", model: "old-model" },
        runtimeMode: "full-access",
        interactionMode: "default",
      });
      const task = (yield* service.upsert(input)).task;
      const result = yield* service.runNow({ id: task.id });
      expect(result.task.lastRunStatus).toBe("succeeded");
      expect(calls).toHaveLength(1);
      expect(calls[0]?.sourceThreadId).toBe("channel-chat");
      expect(calls[0]?.agentProjectId).toBe("lead");
      expect(calls[0]?.text).toBe(input.prompt);
      expect(calls[0]).not.toHaveProperty("modelSelection");

      const taggedPrompt = `Review the release ${formatAgentMention(ProjectId.make("designer"), "Designer")}`;
      channelThreadId = ThreadId.make("channel-chat-latest");
      yield* service.upsert({
        ...input,
        id: task.id,
        threadId: ThreadId.make("stale-chat"),
        prompt: taggedPrompt,
      });
      yield* TestClock.adjust(1);
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("succeeded");
      expect(calls).toHaveLength(2);
      expect(calls[1]?.sourceThreadId).toBe("channel-chat-latest");
      expect(calls[1]?.agentProjectId).toBe("designer");
      expect(calls[1]?.text).toBe(taggedPrompt);

      channelArchived = true;
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("failed");
      channelArchived = false;
      channelThreadId = undefined;
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("failed");
      channelThreadId = ThreadId.make("channel-chat-latest");
      designerArchived = true;
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("failed");
      designerArchived = false;

      yield* service.upsert({ ...input, id: task.id });
      leadArchived = true;
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("failed");
      leadArchived = false;
      leadMissing = true;
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("failed");
      leadMissing = false;
      yield* service.upsert({
        ...input,
        id: task.id,
        prompt: formatAgentMention(ProjectId.make("outsider"), "Outsider"),
      });
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("failed");
      expect(calls).toHaveLength(2);
    }).pipe(Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(dependencies))));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("uses the current agent conversation and preserves the schedule's model override", () =>
  Effect.gen(function* () {
    let project = yield* decodeProject({ ...projectInput, agentProfile: agentProfileInput });
    const calls: ThreadManagementService.ThreadManagementSendInput[] = [];
    let launches = 0;
    const dependencies = Layer.mergeAll(
      ManagedPolicy.layerTest(),
      NodeCrypto.layer,
      Scheduler.layer,
      Layer.mock(SecretRequests.SecretRequests)({}),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      Layer.mock(AgentDelegation.AgentDelegation)({}),
      Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedSome(project) }),
      Layer.mock(ThreadLaunchService.ThreadLaunchService)({
        launch: () => {
          launches += 1;
          return Effect.die(new Error("Agent schedules must not create threads"));
        },
      }),
      Layer.mock(ThreadManagementService.ThreadManagementService)({
        getThreadShell: (threadId) =>
          Effect.succeed(
            threadId === "stale-chat"
              ? ({ projectId: project.projectId, deletedAt: null, archivedAt: null } as never)
              : null,
          ),
        sendToThread: (input) => {
          calls.push(input);
          // The schedule records dispatch success without reading the returned thread projection.
          return Effect.succeed({ delivery: "queued" } as never);
        },
      }),
    );
    yield* Effect.gen(function* () {
      const service = yield* ScheduledTaskService.ScheduledTaskService;
      const input = yield* decodeUpsertInput({ ...scheduleInput, threadId: null });
      const task = (yield* service.upsert(input)).task;
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("succeeded");
      expect(calls[0]?.threadId).toBe("agent-chat");
      expect(calls[0]?.modelSelection).toEqual(input.modelSelection);
      expect(calls[0]?.scheduledTaskId).toBe(task.id);
      expect(calls[0]?.mode).toBe("queue");

      project = yield* decodeProject({
        ...project,
        agentProfile: { ...agentProfileInput, conversationThreadId: "agent-chat-latest" },
      });
      yield* service.upsert({ ...input, id: task.id, threadId: ThreadId.make("stale-chat") });
      yield* TestClock.adjust(1);
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("succeeded");
      expect(calls[1]?.threadId).toBe("agent-chat-latest");
      expect(calls[1]?.modelSelection).toEqual(input.modelSelection);

      for (const agentProfile of [
        { ...agentProfileInput, archived: true },
        { ...agentProfileInput, conversationThreadId: undefined },
      ]) {
        project = yield* decodeProject({ ...project, agentProfile });
        expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("failed");
      }
      project = yield* decodeProject({
        ...project,
        agentProfile: agentProfileInput,
        deletedAt: "2026-10-08T00:00:00Z",
      });
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("failed");
      expect(calls).toHaveLength(2);
      expect(launches).toBe(0);
    }).pipe(Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(dependencies))));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("launches project runs separately and preserves explicitly targeted legacy threads", () =>
  Effect.gen(function* () {
    const project = yield* decodeProject(projectInput);
    const launches: ThreadLaunchService.ThreadLaunchInput[] = [];
    const sends: ThreadManagementService.ThreadManagementSendInput[] = [];
    const dependencies = Layer.mergeAll(
      ManagedPolicy.layerTest(),
      NodeCrypto.layer,
      Scheduler.layer,
      Layer.mock(SecretRequests.SecretRequests)({}),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      Layer.mock(AgentDelegation.AgentDelegation)({}),
      Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedSome(project) }),
      Layer.mock(ThreadLaunchService.ThreadLaunchService)({
        launch: (input) => {
          launches.push(input);
          return Effect.succeed({ threadId: `run-${launches.length}`, resumed: false } as never);
        },
      }),
      Layer.mock(ThreadManagementService.ThreadManagementService)({
        getThreadShell: (threadId) =>
          Effect.succeed(
            threadId === "legacy-target"
              ? ({ projectId: project.projectId, deletedAt: null, archivedAt: null } as never)
              : null,
          ),
        sendToThread: (input) => {
          sends.push(input);
          return Effect.succeed({ delivery: "queued" } as never);
        },
      }),
    );
    yield* Effect.gen(function* () {
      const service = yield* ScheduledTaskService.ScheduledTaskService;
      const input = yield* decodeUpsertInput({ ...scheduleInput, threadId: null });
      const task = (yield* service.upsert(input)).task;
      const firstRun = yield* service.runNow({ id: task.id });
      expect(firstRun.task.lastRunStatus).toBe("succeeded");
      expect(firstRun.threadId).toBe("run-1");
      yield* TestClock.adjust(1);
      const secondRun = yield* service.runNow({ id: task.id });
      expect(secondRun.task.lastRunStatus).toBe("succeeded");
      expect(secondRun.threadId).toBe("run-2");
      expect(launches).toHaveLength(2);
      expect(launches[0]?.threadId).toBeUndefined();
      expect(launches[1]?.threadId).toBeUndefined();
      expect(launches[0]?.commandId).not.toBe(launches[1]?.commandId);
      expect(launches[0]?.initialMessage?.scheduledTaskId).toBe(task.id);
      expect(launches[0]?.modelSelection).toEqual(input.modelSelection);
      expect(sends).toHaveLength(0);

      yield* service.upsert({ ...input, id: task.id, threadId: ThreadId.make("legacy-target") });
      yield* TestClock.adjust(1);
      expect((yield* service.runNow({ id: task.id })).task.lastRunStatus).toBe("succeeded");
      expect(launches).toHaveLength(2);
      expect(sends).toHaveLength(1);
      expect(sends[0]?.threadId).toBe("legacy-target");
      expect(sends[0]).not.toHaveProperty("modelSelection");
    }).pipe(Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(dependencies))));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("keeps the task list order when a toggle or edit rewrites updated_at", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-07-01T09:00:00.000Z"));
    const layerDependencies = Layer.mergeAll(
      NodeCrypto.layer,
      Scheduler.layer,
      Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedNone }),
      Layer.mock(AgentDelegation.AgentDelegation)({}),
      ManagedPolicy.layerTest(),
      Layer.mock(ThreadLaunchService.ThreadLaunchService)({}),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      Layer.mock(ThreadManagementService.ThreadManagementService)({}),
      Layer.mock(SecretRequests.SecretRequests)({}),
    );
    yield* Effect.gen(function* () {
      const service = yield* ScheduledTaskService.ScheduledTaskService;
      const input = (id: string) => ({
        id,
        title: id,
        prompt: "Review the open pull requests.",
        enabled: true,
        schedule: { type: "interval", everyMs: 60_000 },
        projectId: "project-stable-order",
        workspaceStrategy: { type: "root" },
        modelSelection: { instanceId: "codex", model: "gpt-5.4" },
        runtimeMode: "full-access",
        interactionMode: "default",
      });
      const listedIds = service
        .list()
        .pipe(Effect.map(({ tasks }) => tasks.map((task) => String(task.id))));

      const older = yield* service.upsert(yield* decodeUpsertInput(input("scheduled-task:older")));
      yield* TestClock.adjust("1 second");
      yield* service.upsert(yield* decodeUpsertInput(input("scheduled-task:newer")));
      const order = ["scheduled-task:newer", "scheduled-task:older"];
      expect(yield* listedIds).toEqual(order);

      yield* TestClock.adjust("1 second");
      const toggled = yield* service.setEnabled({ id: older.task.id, enabled: false });
      expect(toggled.task.updatedAt > older.task.updatedAt).toBe(true);
      expect(yield* listedIds).toEqual(order);

      yield* TestClock.adjust("1 second");
      const edit = { ...input(older.task.id), requireExisting: true, title: "Edited" };
      yield* service.upsert(yield* decodeUpsertInput({ ...edit, enabled: false }));
      expect(yield* listedIds).toEqual(order);
    }).pipe(Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(layerDependencies))));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("keeps one queued occurrence of a recurring task while its bound thread is busy", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-07-01T09:00:00.000Z"));
    // The bound thread's own run never finishes, so every scheduled send lands
    // in its queue and stays there.
    const activeRun = {
      id: RunId.make("run:busy"),
      status: "running",
      userMessageId: MessageId.make("message:busy"),
    } as OrchestrationV2Run;
    const thread = yield* Ref.make<{
      readonly runs: ReadonlyArray<OrchestrationV2Run>;
      readonly messages: ReadonlyArray<OrchestrationV2ConversationMessage>;
      readonly providerThreads: ReadonlyArray<never>;
    }>({ runs: [activeRun], messages: [], providerThreads: [] });
    const runDueWork = yield* Ref.make<Effect.Effect<void>>(Effect.void);
    const sql = yield* SqlClient.SqlClient;
    const outcomeDuringLookup = yield* Ref.make(false);
    const layerDependencies = Layer.mergeAll(
      Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedNone }),
      Layer.mock(AgentDelegation.AgentDelegation)({}),
      NodeCrypto.layer,
      ManagedPolicy.layerTest(),
      // Capture the poll pass so the test drives each due interval directly.
      Layer.mock(Scheduler.Scheduler)({
        register: (name, work) =>
          name !== "scheduled-tasks"
            ? Effect.void
            : Effect.context<Effect.Services<typeof work>>().pipe(
                Effect.flatMap((context) =>
                  Ref.set(runDueWork, work.pipe(Effect.provideContext(context), Effect.ignore)),
                ),
              ),
      }),
      Layer.mock(ThreadLaunchService.ThreadLaunchService)({}),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      Layer.mock(ThreadManagementService.ThreadManagementService)({
        sendToThread: (input) =>
          Ref.modify(thread, (current) => {
            const run = {
              id: RunId.make(`run:${input.messageId}`),
              status: "queued",
              userMessageId: input.messageId,
            } as OrchestrationV2Run;
            const message = {
              id: input.messageId,
              threadId: input.threadId,
              runId: run.id,
              role: "user",
              text: input.text,
              ...(input.scheduledTaskId === undefined
                ? {}
                : { scheduledTaskId: input.scheduledTaskId }),
            } as OrchestrationV2ConversationMessage;
            return [
              {
                delivery: "queued",
                run,
                message,
              } as ThreadManagementService.ThreadManagementSendResult,
              {
                ...current,
                runs: [...current.runs, run],
                messages: [...current.messages, message],
              },
            ];
          }),
        getThreadRecords: (_id, fields) =>
          Effect.gen(function* () {
            if (
              fields.some((field) => field === "messages") &&
              (yield* Ref.get(outcomeDuringLookup))
            ) {
              yield* Ref.set(outcomeDuringLookup, false);
              yield* sql`UPDATE scheduled_tasks SET last_run_status = 'failed',
                last_run_error = 'Provider failed' WHERE task_id = 'scheduled-task:busy-thread'`;
            }
            return (yield* Ref.get(thread)) as never;
          }).pipe(Effect.orDie),
        getThreadShell: () =>
          Effect.succeed({
            projectId: "project-busy-thread",
            deletedAt: null,
            archivedAt: null,
          } as never),
      }),
      Layer.mock(SecretRequests.SecretRequests)({}),
    );
    yield* Effect.gen(function* () {
      const service = yield* ScheduledTaskService.ScheduledTaskService;
      const { task } = yield* service.upsert(
        yield* decodeUpsertInput({
          id: "scheduled-task:busy-thread",
          title: "Check progress",
          prompt: "Check progress",
          enabled: true,
          schedule: { type: "interval", everyMs: 60_000 },
          projectId: "project-busy-thread",
          threadId: "thread:busy",
          workspaceStrategy: { type: "root" },
          modelSelection: { instanceId: "codex", model: "gpt-5.4" },
          runtimeMode: "full-access",
          interactionMode: "default",
        }),
      );

      for (let interval = 0; interval < 3; interval++) {
        yield* TestClock.adjust("61 seconds");
        yield* Effect.flatten(Ref.get(runDueWork));
      }

      const queuedOccurrencesOf = (taskId: typeof task.id) =>
        Ref.get(thread).pipe(
          Effect.map(
            ({ runs, messages }) =>
              runs
                .filter((run) => run.status === "queued")
                .map((run) => messages.find((message) => message.id === run.userMessageId))
                .filter((message) => message?.scheduledTaskId === taskId).length,
          ),
        );
      const queuedOccurrences = queuedOccurrencesOf(task.id);
      expect(yield* queuedOccurrences).toBe(1);
      // Skipped intervals still move the schedule forward.
      const [listed] = (yield* service.list()).tasks;
      expect(Date.parse(listed?.nextRunAt ?? "")).toBeGreaterThan(
        Date.parse("2026-07-01T09:03:03.000Z"),
      );

      yield* Ref.update(thread, (current) => ({
        ...current,
        runs: current.runs.map((run) =>
          run.status === "queued" ? { ...run, queueHeld: true } : run,
        ),
      }));
      yield* TestClock.adjust("61 seconds");
      yield* Effect.flatten(Ref.get(runDueWork));
      const [blocked] = (yield* service.list()).tasks;
      expect(blocked?.lastRunStatus).toBe("failed");
      expect(blocked?.lastRunError).toBe(
        "A previous occurrence is held in the thread queue. Resume or remove it to run this task again.",
      );
      expect(yield* queuedOccurrences).toBe(1);

      // The prior run can finish while the poll is looking up its held occurrence.
      yield* sql`UPDATE scheduled_tasks SET last_run_status = 'succeeded', last_run_error = NULL
        WHERE task_id = ${task.id}`;
      yield* Ref.set(outcomeDuringLookup, true);
      yield* TestClock.adjust("61 seconds");
      yield* Effect.flatten(Ref.get(runDueWork));
      const [raced] = (yield* service.list()).tasks;
      expect(raced?.lastRunStatus).toBe("failed");
      expect(raced?.lastRunError).toBe("Provider failed");
      expect(Date.parse(raced?.nextRunAt ?? "")).toBeGreaterThan(
        Date.parse(blocked?.nextRunAt ?? ""),
      );

      // Run now is an explicit request, so it still queues behind the held one.
      yield* service.runNow({ id: task.id });
      expect(yield* queuedOccurrences).toBe(2);

      // Once the queued copies start, the next interval sends again.
      yield* Ref.update(thread, (current) => ({
        ...current,
        runs: current.runs.map((run) =>
          run.status === "queued" ? ({ ...run, status: "running" } as OrchestrationV2Run) : run,
        ),
      }));
      yield* TestClock.adjust("61 seconds");
      yield* Effect.flatten(Ref.get(runDueWork));
      expect(yield* queuedOccurrences).toBe(1);
      const [resumed] = (yield* service.list()).tasks;
      expect(resumed?.lastRunStatus).toBe("succeeded");
      expect(resumed?.lastRunError).toBeNull();

      // A one-time task's only scheduled occurrence still sends behind a queued Run now.
      const { task: once } = yield* service.upsert(
        yield* decodeUpsertInput({
          id: "scheduled-task:busy-thread-once",
          title: "Check once",
          prompt: "Check once",
          enabled: true,
          schedule: { type: "once", runAt: "2026-07-01T09:07:00.000Z" },
          projectId: "project-busy-thread",
          threadId: "thread:busy",
          workspaceStrategy: { type: "root" },
          modelSelection: { instanceId: "codex", model: "gpt-5.4" },
          runtimeMode: "full-access",
          interactionMode: "default",
        }),
      );
      yield* service.runNow({ id: once.id });
      yield* TestClock.adjust("61 seconds");
      yield* Effect.flatten(Ref.get(runDueWork));
      expect(yield* queuedOccurrencesOf(once.id)).toBe(2);
    }).pipe(Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(layerDependencies))));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "idle polls still wake for tasks saved later, recorded due times, and beside far-future tasks",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-07-01T09:00:00.000Z"));
      const launched = yield* Deferred.make<string>();
      const layerDependencies = Layer.mergeAll(
        Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedNone }),
        Layer.mock(AgentDelegation.AgentDelegation)({}),
        NodeCrypto.layer,
        Scheduler.layer,
        ManagedPolicy.layerTest(),
        Layer.mock(ThreadLaunchService.ThreadLaunchService)({
          launch: (input) =>
            Deferred.succeed(launched, input.title).pipe(
              Effect.as({ threadId: "thread-idle-poll", resumed: false } as never),
            ),
        }),
        Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
          namedProjectsRoot: "/projects",
          isScratchProject: () => Effect.succeed(false),
        }),
        Layer.mock(ThreadManagementService.ThreadManagementService)({}),
        Layer.mock(SecretRequests.SecretRequests)({}),
      );
      yield* Effect.gen(function* () {
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        // The first poll finds no tasks and remembers that nothing is due.
        yield* TestClock.adjust("6 seconds");
        // Its year-10000+ next run sorts first as text; it must not hide the task below.
        yield* service.upsert(
          yield* decodeUpsertInput({
            title: "Far future",
            prompt: "Review the open pull requests.",
            enabled: true,
            schedule: { type: "interval", everyMs: 3e14 },
            projectId: "project-idle-poll",
            workspaceStrategy: { type: "root" },
            modelSelection: { instanceId: "codex", model: "gpt-5.4" },
            runtimeMode: "full-access",
            interactionMode: "default",
          }),
        );
        const created = yield* service.upsert(
          yield* decodeUpsertInput({
            title: "Idle poll",
            prompt: "Review the open pull requests.",
            enabled: true,
            schedule: { type: "interval", everyMs: 60_000 },
            projectId: "project-idle-poll",
            workspaceStrategy: { type: "root" },
            modelSelection: { instanceId: "codex", model: "gpt-5.4" },
            runtimeMode: "full-access",
            interactionMode: "default",
          }),
        );
        // This poll records the new task's due time; the later ones must still fire it.
        yield* TestClock.adjust("6 seconds");
        yield* TestClock.adjust("60 seconds");
        expect(yield* Deferred.await(launched)).toBe(created.task.title);
      }).pipe(Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(layerDependencies))));
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("a fixed-time slot missed while the server was off shows on the task", () =>
  Effect.gen(function* () {
    const at = (hour: number, minute = 0, day = 1) =>
      DateTime.makeZonedUnsafe(
        { year: 2026, month: 7, day, hour, minute, second: 0, millisecond: 0 },
        { timeZone: DateTime.zoneMakeLocal(), adjustForTimeZone: true },
      );
    yield* TestClock.setTime(DateTime.toEpochMillis(at(8)));
    const launches = yield* Ref.make(0);
    const layerDependencies = Layer.mergeAll(
      Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedNone }),
      Layer.mock(AgentDelegation.AgentDelegation)({}),
      NodeCrypto.layer,
      Scheduler.layer,
      ManagedPolicy.layerTest(),
      Layer.mock(ThreadLaunchService.ThreadLaunchService)({
        launch: () =>
          Ref.update(launches, (count) => count + 1).pipe(
            Effect.as({ threadId: "thread-missed-slot", resumed: false } as never),
          ),
      }),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      Layer.mock(ThreadManagementService.ThreadManagementService)({}),
      Layer.mock(SecretRequests.SecretRequests)({}),
    );
    const withServer = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(
        Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(layerDependencies))),
      );

    const taskId = yield* withServer(
      Effect.gen(function* () {
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        const { task } = yield* service.upsert(
          yield* decodeUpsertInput({
            title: "Morning bookkeeping",
            prompt: "Update yesterday's notes.",
            enabled: true,
            schedule: { type: "fixed_time", timeOfDay: "09:00" },
            projectId: "project-missed-slot",
            workspaceStrategy: { type: "root" },
            modelSelection: { instanceId: "codex", model: "gpt-5.4" },
            runtimeMode: "full-access",
            interactionMode: "default",
          }),
        );
        yield* service.runNow({ id: task.id });
        return task.id;
      }),
    );

    // The server is off across the 09:00 slot and comes back at 09:30.
    yield* TestClock.setTime(DateTime.toEpochMillis(at(9, 30)));
    const [listed] = yield* withServer(
      Effect.gen(function* () {
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        yield* TestClock.adjust("6 seconds");
        return (yield* service.list()).tasks;
      }),
    );

    expect(listed?.id).toBe(taskId);
    expect(yield* Ref.get(launches)).toBe(1);
    expect(listed?.nextRunAt).toBe(DateTime.formatIso(DateTime.toUtc(at(9, 0, 2))));
    // The skipped slot must not read as the earlier manual run's clean success.
    expect({ status: listed?.lastRunStatus, error: listed?.lastRunError }).not.toEqual({
      status: "succeeded",
      error: null,
    });

    // Off again across the next slot, it comes back five minutes into the one after: that one runs.
    yield* TestClock.setTime(DateTime.toEpochMillis(at(9, 5, 3)));
    const [later] = yield* withServer(
      Effect.gen(function* () {
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        yield* TestClock.adjust("6 seconds");
        return (yield* service.list()).tasks;
      }),
    );

    expect(yield* Ref.get(launches)).toBe(2);
    expect(later?.nextRunAt).toBe(DateTime.formatIso(DateTime.toUtc(at(9, 0, 4))));

    // It stops during that run and stays off across the next slot. Five minutes into the one
    // after, that one runs too.
    const sql = yield* SqlClient.SqlClient;
    yield* sql`UPDATE scheduled_tasks SET last_run_status = 'running'`;
    yield* TestClock.setTime(DateTime.toEpochMillis(at(9, 5, 5)));
    const [recovered] = yield* withServer(
      Effect.gen(function* () {
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        yield* TestClock.adjust("6 seconds");
        return (yield* service.list()).tasks;
      }),
    );

    expect(yield* Ref.get(launches)).toBe(3);
    expect(recovered?.nextRunAt).toBe(DateTime.formatIso(DateTime.toUtc(at(9, 0, 6))));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "holds a fresh-session occurrence while the previous one awaits its background work",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-07-01T09:00:00.000Z"));
      const taskId = "scheduled-task:awaiting";
      // The previous occurrence ended its turn after registering a wait on a running command.
      const previousRun = {
        id: RunId.make("run:previous"),
        status: "completed",
        userMessageId: MessageId.make("message:previous"),
      } as OrchestrationV2Run;
      const records = {
        thread: { activeProviderThreadId: "provider-thread:previous" },
        runs: [previousRun],
        messages: [
          {
            id: previousRun.userMessageId,
            runId: previousRun.id,
            role: "user",
            text: "Run the check",
            scheduledTaskId: taskId,
          },
        ],
        providerThreads: [
          {
            id: "provider-thread:previous",
            status: "idle",
            pendingBackgroundTasks: [
              { kind: "command", taskId: "bg-1", runId: previousRun.id, awaited: true },
            ],
          },
        ],
        turnItems: [],
      };
      const sends = yield* Ref.make(0);
      const runDueWork = yield* Ref.make<Effect.Effect<void>>(Effect.void);
      const layerDependencies = Layer.mergeAll(
        Layer.mock(ProjectStore.ProjectStoreV2)({ get: () => Effect.succeedNone }),
        Layer.mock(AgentDelegation.AgentDelegation)({}),
        NodeCrypto.layer,
        ManagedPolicy.layerTest(),
        Layer.mock(Scheduler.Scheduler)({
          register: (name, work) =>
            name !== "scheduled-tasks"
              ? Effect.void
              : Effect.context<Effect.Services<typeof work>>().pipe(
                  Effect.flatMap((context) =>
                    Ref.set(runDueWork, work.pipe(Effect.provideContext(context), Effect.ignore)),
                  ),
                ),
        }),
        Layer.mock(ThreadLaunchService.ThreadLaunchService)({}),
        Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
          namedProjectsRoot: "/projects",
          isScratchProject: () => Effect.succeed(false),
        }),
        Layer.mock(ThreadManagementService.ThreadManagementService)({
          sendToThread: (input) =>
            Ref.update(sends, (count) => count + 1).pipe(
              Effect.as({
                delivery: "started",
                run: { id: RunId.make(`run:${input.messageId}`), status: "running" },
              } as ThreadManagementService.ThreadManagementSendResult),
            ),
          getThreadRecords: () => Effect.succeed(records as never),
          getThreadProjection: () => Effect.succeed(records as never),
          getThreadShell: () =>
            Effect.succeed({
              projectId: "project-awaiting",
              deletedAt: null,
              archivedAt: null,
            } as never),
        }),
        Layer.mock(SecretRequests.SecretRequests)({}),
      );
      yield* Effect.gen(function* () {
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        yield* service.upsert(
          yield* decodeUpsertInput({
            id: taskId,
            title: "Run the check",
            prompt: "Run the check",
            enabled: true,
            schedule: { type: "interval", everyMs: 60_000 },
            projectId: "project-awaiting",
            threadId: "thread:awaiting",
            threadMode: "fresh_session",
            workspaceStrategy: { type: "root" },
            modelSelection: { instanceId: "claudeAgent", model: "claude-haiku-4-5" },
            runtimeMode: "full-access",
            interactionMode: "default",
          }),
        );

        yield* TestClock.adjust("61 seconds");
        yield* Effect.flatten(Ref.get(runDueWork));

        expect(yield* Ref.get(sends)).toBe(0);
      }).pipe(Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(layerDependencies))));
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
