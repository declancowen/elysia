import "../testUtils/upstreamForkPolicy.ts";
import type * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import { formatAgentMention } from "@elysiatools/shared/agentMentions";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import { expect, it, vi } from "@effect/vitest";
import {
  CommandId,
  EventId,
  MessageId,
  ProjectId,
  ProviderThreadId,
  RunId,
  ScheduledTaskId,
  ThreadId,
} from "@elysiatools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import {
  type ScheduledTask,
  type ScheduledTaskError,
  ScheduledTaskUpsertInput,
} from "@elysiatools/contracts/scheduledTask";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as EffectWorker from "../orchestration-v2/EffectWorker.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import {
  type CapturedTurn,
  makeCapturingCodexAdapter,
} from "../../testkit/CapturingCodexAdapter.ts";
import {
  makeMessage,
  makeProviderThread,
  makeRun,
  makeThread,
} from "../../testkit/PersistenceFixtures.ts";
import {
  makeScheduledTaskServiceLayer,
  makeStubLaunchResult,
} from "../../testkit/ScheduledTaskHarness.ts";
import * as ScheduledTaskService from "./ScheduledTaskService.ts";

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
    const layerDependencies = makeScheduledTaskServiceLayer({
      sql: yield* SqlClient.SqlClient,
      decorateManagedFolders: (real) => ({
        ...real,
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      decorateProjectStore: (real) => ({ ...real, get: () => Effect.succeedNone }),
    });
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
    }).pipe(Effect.provide(layerDependencies));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("preserves a due run when a save only pads the scheduled hour", () =>
  Effect.gen(function* () {
    const dueAt = DateTime.makeZonedUnsafe(
      { year: 2026, month: 7, day: 1, hour: 9, minute: 0, second: 0, millisecond: 0 },
      { timeZone: DateTime.zoneMakeLocal(), adjustForTimeZone: true },
    );
    yield* TestClock.setTime(DateTime.toEpochMillis(dueAt) - 1_000);

    const layerDependencies = makeScheduledTaskServiceLayer({
      sql: yield* SqlClient.SqlClient,
      decorateManagedFolders: (real) => ({
        ...real,
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      decorateProjectStore: (real) => ({ ...real, get: () => Effect.succeedNone }),
    });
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
    }).pipe(Effect.provide(layerDependencies));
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
    const calls: import("@elysiatools/contracts/agents").AgentDelegateInput[] = [];
    let channelThreadId: ThreadId | undefined = ThreadId.make("channel-chat");
    let channelArchived = false;
    let leadArchived = false;
    let designerArchived = false;
    let leadMissing = false;
    const dependencies = makeScheduledTaskServiceLayer({
      sql: yield* SqlClient.SqlClient,
      decorateManagedFolders: (real) => ({
        ...real,
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      decorateThreadManagement: (real) => ({
        ...real,
        getThreadShell: (threadId) =>
          Effect.succeed(
            threadId === "stale-chat"
              ? ({ projectId: channel.projectId, deletedAt: null, archivedAt: null } as never)
              : null,
          ),
      }),
      decorateProjectStore: (real) => ({
        ...real,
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
      decorateAgentDelegation: (real) => ({
        ...real,
        delegate: (input) => {
          calls.push(input);
          const member = input.agentProjectId === "lead" ? lead : designer;
          return Effect.succeed({
            projectId: member.projectId,
            threadId: member.agentProfile!.conversationThreadId!,
          });
        },
      }),
    });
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
    }).pipe(Effect.provide(dependencies));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("uses the current agent conversation and preserves the schedule's model override", () =>
  Effect.gen(function* () {
    let project = yield* decodeProject({ ...projectInput, agentProfile: agentProfileInput });
    const calls: ThreadManagementService.ThreadManagementSendInput[] = [];
    let launches = 0;
    const dependencies = makeScheduledTaskServiceLayer({
      sql: yield* SqlClient.SqlClient,
      decorateManagedFolders: (real) => ({
        ...real,
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      decorateProjectStore: (real) => ({ ...real, get: () => Effect.succeedSome(project) }),
      decorateLaunch: (real) => ({
        ...real,
        launch: () => {
          launches += 1;
          return Effect.die(new Error("Agent schedules must not create threads"));
        },
      }),
      decorateThreadManagement: (real) => ({
        ...real,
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
    });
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
    }).pipe(Effect.provide(dependencies));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("launches project runs separately and preserves explicitly targeted legacy threads", () =>
  Effect.gen(function* () {
    const project = yield* decodeProject(projectInput);
    const launches: ThreadLaunchService.ThreadLaunchInput[] = [];
    const sends: ThreadManagementService.ThreadManagementSendInput[] = [];
    const dependencies = makeScheduledTaskServiceLayer({
      sql: yield* SqlClient.SqlClient,
      decorateManagedFolders: (real) => ({
        ...real,
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
      decorateProjectStore: (real) => ({ ...real, get: () => Effect.succeedSome(project) }),
      decorateLaunch: (real) => ({
        ...real,
        launch: (input) => {
          launches.push(input);
          return Effect.succeed({ threadId: `run-${launches.length}`, resumed: false } as never);
        },
      }),
      decorateThreadManagement: (real) => ({
        ...real,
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
    });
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
    }).pipe(Effect.provide(dependencies));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("keeps the task list order when a toggle or edit rewrites updated_at", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-07-01T09:00:00.000Z"));
    const layerDependencies = makeScheduledTaskServiceLayer({
      sql: yield* SqlClient.SqlClient,
      decorateProjectStore: (real) => ({ ...real, get: () => Effect.succeedNone }),
      decorateManagedFolders: (real) => ({
        ...real,
        namedProjectsRoot: "/projects",
        isScratchProject: () => Effect.succeed(false),
      }),
    });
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
    }).pipe(Effect.provide(layerDependencies));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("keeps one queued occurrence of a recurring task while its bound thread is busy", () =>
  Effect.gen(function* () {
    const startIso = "2026-07-01T09:00:00.000Z";
    const startAt = DateTime.makeUnsafe(startIso);
    yield* TestClock.setTime(Date.parse(startIso));

    const threadId = ThreadId.make("thread:busy");
    const projectId = ProjectId.make("project-busy-thread");

    const runDueWork = yield* Ref.make<Effect.Effect<void>>(Effect.void);
    const outcomeDuringLookup = yield* Ref.make(false);
    const capturedTurns = yield* Ref.make<ReadonlyArray<CapturedTurn>>([]);
    const sentNow: Array<RunId> = [];
    const sql = yield* SqlClient.SqlClient;
    const modelSelection = {
      instanceId: ProviderInstanceId.make("codex"),
      model: "gpt-5.4",
    } as const;

    const serviceLayer = makeScheduledTaskServiceLayer({
      sql,
      adapters: [
        makeCapturingCodexAdapter(capturedTurns, {
          response: "ok",
          modelSelection,
          holdTurn: Effect.never,
        }),
      ],
      // Capture the poll pass so the test drives each due interval directly.
      scheduler: {
        register: (name, work) =>
          name !== "scheduled-tasks"
            ? Effect.void
            : Effect.context<Effect.Services<typeof work>>().pipe(
                Effect.flatMap((context) =>
                  Ref.set(runDueWork, work.pipe(Effect.provideContext(context), Effect.ignore)),
                ),
              ),
      },
      decorateLaunch: (real) => ({
        ...real,
        isNonGitProject: () => Effect.succeed(false),
      }),
      decorateThreadManagement: (real) => ({
        ...real,
        steerQueuedRun: (input) =>
          real
            .steerQueuedRun(input)
            .pipe(
              Effect.tap((steered) =>
                steered ? Effect.sync(() => void sentNow.push(input.queuedRunId)) : Effect.void,
              ),
            ),
        getThreadRecords: (id, fields, filter) =>
          Effect.gen(function* () {
            if (
              fields.some((field) => field === "messages") &&
              (yield* Ref.get(outcomeDuringLookup))
            ) {
              yield* Ref.set(outcomeDuringLookup, false);
              yield* sql`UPDATE scheduled_tasks SET last_run_status = 'failed',
                last_run_error = 'Provider failed' WHERE task_id = 'scheduled-task:busy-thread'`;
            }
            return yield* real.getThreadRecords(id, fields, filter);
          }).pipe(Effect.orDie),
      }),
    });

    yield* Effect.gen(function* () {
      const eventSink = yield* EventSink.EventSinkV2;
      const effectWorker = yield* EffectWorker.OrchestrationEffectWorkerV2;
      const threadManagement = yield* ThreadManagementService.ThreadManagementService;
      const service = yield* ScheduledTaskService.ScheduledTaskService;

      // Seed the bound thread and start a real running turn held open by the fake adapter.
      yield* eventSink.write({
        events: [
          {
            id: EventId.make("seed:busy:thread"),
            type: "thread.created",
            threadId,
            occurredAt: startAt,
            payload: makeThread(threadId, startAt, { projectId }),
          },
        ],
      });
      yield* threadManagement.sendToThread({
        commandId: CommandId.make("command:seed-busy-turn"),
        projectId,
        threadId,
        messageId: MessageId.make("message:active"),
        text: "Working on task",
        attachments: [],
        modelSelection,
        createdBy: "user",
        creationSource: "web",
        mode: "auto",
      });
      yield* effectWorker.drain();
      yield* threadManagement
        .streamStoredEventsFrom({
          threadId,
          afterSequence: 0,
          eventType: "provider-turn.updated",
        })
        .pipe(
          Stream.filter(
            ({ event }) =>
              event.type === "provider-turn.updated" && event.payload.status === "running",
          ),
          Stream.runHead,
        );

      const input = yield* decodeUpsertInput({
        id: "scheduled-task:busy-thread",
        title: "Check progress",
        prompt: "Check progress",
        enabled: true,
        schedule: { type: "interval", everyMs: 60_000 },
        projectId,
        threadId,
        workspaceStrategy: { type: "root" },
        modelSelection: { instanceId: "codex", model: "gpt-5.4" },
        runtimeMode: "full-access",
        interactionMode: "default",
      });
      const createdFrom = { threadId: ThreadId.make("thread:scheduler") };
      const { task } = yield* service.upsert({ ...input, createdFrom });

      const runPoll = (taskId: ScheduledTaskId = task.id) =>
        Effect.gen(function* () {
          const before = (yield* service.list()).tasks.find((candidate) => candidate.id === taskId);
          yield* Effect.flatten(Ref.get(runDueWork));
          yield* service.subscribeList().pipe(
            Stream.map(({ tasks }) => tasks.find((candidate) => candidate.id === taskId)),
            Stream.filter(
              (current) =>
                current !== undefined &&
                current.lastRunStatus !== "running" &&
                (current.nextRunAt !== before?.nextRunAt ||
                  current.updatedAt !== before?.updatedAt),
            ),
            Stream.runHead,
          );
        });

      for (let interval = 0; interval < 3; interval++) {
        yield* TestClock.adjust("61 seconds");
        yield* runPoll();
        // Each late poll keeps the next occurrence on the task's minute cadence.
        expect((yield* service.list()).tasks[0]?.nextRunAt).toBe(
          `2026-07-01T09:0${interval + 2}:00.000Z`,
        );
      }

      const queuedOccurrencesOf = (taskId: typeof task.id) =>
        threadManagement.getThreadRecords(threadId, ["runs", "messages"]).pipe(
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
      // Accepted is not delivered: the agent has not read the waiting copy.
      expect(listed?.lastRunQueued).toBe(true);

      // A steering task sends the waiting copy now instead of skipping or adding a second one.
      const { task: edited } = yield* service.upsert({ ...input, sendMode: "auto" });
      expect(edited.createdFrom).toEqual(createdFrom);
      yield* TestClock.adjust("61 seconds");
      // A finished turn that cannot be decoded does not stop the steer, because it is never read.
      yield* sql`INSERT INTO orchestration_v2_projection_provider_turns
        (provider_turn_id, provider_thread_id, thread_id, node_id, ordinal, status, payload_json)
        VALUES ('provider-turn:old', 'provider-thread:old', ${threadId}, 'node:old', 0, 'completed', '{}')`;
      yield* runPoll();
      yield* sql`DELETE FROM orchestration_v2_projection_provider_turns
        WHERE provider_turn_id = 'provider-turn:old'`;
      expect(sentNow).toHaveLength(1);

      // Promotion removed the queued run while the unread steer is still in flight; the next
      // interval sees the unread steer and does not enqueue a second copy.
      yield* TestClock.adjust("61 seconds");
      yield* runPoll();
      const recordsAfterSteer = yield* threadManagement.getThreadRecords(threadId, ["messages"]);
      expect(
        recordsAfterSteer.messages.filter((message) => message.scheduledTaskId === task.id),
      ).toHaveLength(1);

      // The provider declines the steer and its message returns to a held queue.
      yield* effectWorker.drain();
      const declinedMessage = recordsAfterSteer.messages.find(
        (message) => message.scheduledTaskId === task.id,
      )!;
      const heldRunId = RunId.make("run:held-requeued");
      yield* eventSink.write({
        events: [
          {
            id: EventId.make("seed:busy:steer-requeued"),
            type: "run.created",
            threadId,
            occurredAt: yield* DateTime.now,
            payload: makeRun(threadId, heldRunId, yield* DateTime.now, {
              ordinal: 3,
              status: "queued",
              queuePosition: 1,
              queueHeld: true,
              userMessageId: declinedMessage.id,
            }),
          },
        ],
      });
      yield* service.upsert({ ...input, sendMode: "queue" });
      yield* TestClock.adjust("61 seconds");
      yield* runPoll();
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
      yield* runPoll();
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
      const beforeStart = yield* threadManagement.getThreadRecords(threadId, ["runs"]);
      const queuedRuns = beforeStart.runs.filter((run) => run.status === "queued");
      const nowRunning = yield* DateTime.now;
      yield* eventSink.write({
        events: queuedRuns.map((run, index) => ({
          id: EventId.make(`seed:busy:start-queued:${index}`),
          type: "run.updated" as const,
          threadId,
          occurredAt: nowRunning,
          payload: { ...run, status: "running" as const, startedAt: nowRunning },
        })),
      });
      yield* TestClock.adjust("61 seconds");
      yield* runPoll();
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
          schedule: {
            type: "once",
            runAt: DateTime.formatIso(DateTime.add(yield* DateTime.now, { seconds: 60 })),
          },
          projectId,
          threadId,
          workspaceStrategy: { type: "root" },
          modelSelection: { instanceId: "codex", model: "gpt-5.4" },
          runtimeMode: "full-access",
          interactionMode: "default",
        }),
      );
      yield* service.runNow({ id: once.id });
      yield* TestClock.adjust("61 seconds");
      yield* runPoll(once.id);
      expect(yield* queuedOccurrencesOf(once.id)).toBe(2);
    }).pipe(Effect.provide(serviceLayer));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "idle polls still wake for tasks saved later, recorded due times, and beside far-future tasks",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-07-01T09:00:00.000Z"));
      const launched = yield* Deferred.make<string>();
      const serviceLayer = makeScheduledTaskServiceLayer({
        decorateLaunch: (real) => ({
          ...real,
          isNonGitProject: () => Effect.succeed(false),
          launch: (input) =>
            Deferred.succeed(launched, input.title).pipe(
              Effect.as(makeStubLaunchResult(ThreadId.make("thread-idle-poll"), input)),
            ),
        }),
      });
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
      }).pipe(Effect.provide(serviceLayer));
    }),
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
    const sql = yield* SqlClient.SqlClient;
    const withServer = <A, E>(
      effect: Effect.Effect<A, E, ScheduledTaskService.ScheduledTaskService>,
    ) =>
      effect.pipe(
        Effect.provide(
          Layer.fresh(
            makeScheduledTaskServiceLayer({
              sql,
              decorateLaunch: (real) => ({
                ...real,
                isNonGitProject: () => Effect.succeed(false),
                launch: (input) =>
                  Ref.update(launches, (count) => count + 1).pipe(
                    Effect.as(makeStubLaunchResult(ThreadId.make("thread-missed-slot"), input)),
                  ),
              }),
            }),
          ),
        ),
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

    // The slot was saved an hour's zone to the east, so its 09:00 is 08:00 here. The day still
    // gets one run, at 09:00 here.
    yield* sql`UPDATE scheduled_tasks SET next_run_at = ${DateTime.formatIso(DateTime.toUtc(at(8, 0, 6)))}`;
    const pollAt = (time: DateTime.Zoned) =>
      Effect.gen(function* () {
        yield* TestClock.setTime(DateTime.toEpochMillis(time));
        return yield* withServer(
          Effect.gen(function* () {
            const service = yield* ScheduledTaskService.ScheduledTaskService;
            yield* TestClock.adjust("6 seconds");
            return (yield* service.list()).tasks[0]?.nextRunAt;
          }),
        );
      });
    expect(yield* pollAt(at(8, 0, 6))).toBe(DateTime.formatIso(DateTime.toUtc(at(9, 0, 6))));
    expect(yield* Ref.get(launches)).toBe(3);
    expect(yield* pollAt(at(9, 0, 6))).toBe(DateTime.formatIso(DateTime.toUtc(at(9, 0, 7))));
    expect(yield* Ref.get(launches)).toBe(4);
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "holds a fresh-session occurrence while the previous one awaits its background work",
  () =>
    Effect.gen(function* () {
      const startIso = "2026-07-01T09:00:00.000Z";
      const startAt = DateTime.makeUnsafe(startIso);
      yield* TestClock.setTime(Date.parse(startIso));

      const taskId = ScheduledTaskId.make("scheduled-task:awaiting");
      const projectId = ProjectId.make("project-awaiting");
      const threadId = ThreadId.make("thread:awaiting");
      const previousRunId = RunId.make("run:previous");
      const previousMessageId = MessageId.make("message:previous");
      const providerThreadId = ProviderThreadId.make("provider-thread:previous");

      const sends = yield* Ref.make(0);
      const runDueWork = yield* Ref.make<Effect.Effect<void>>(Effect.void);
      const serviceLayer = makeScheduledTaskServiceLayer({
        scheduler: {
          register: (name, work) =>
            name !== "scheduled-tasks"
              ? Effect.void
              : Effect.context<Effect.Services<typeof work>>().pipe(
                  Effect.flatMap((context) =>
                    Ref.set(runDueWork, work.pipe(Effect.provideContext(context), Effect.ignore)),
                  ),
                ),
        },
        decorateLaunch: (real) => ({
          ...real,
          isNonGitProject: () => Effect.succeed(false),
        }),
        decorateThreadManagement: (real) => ({
          ...real,
          sendToThread: (input) =>
            Ref.update(sends, (count) => count + 1).pipe(Effect.andThen(real.sendToThread(input))),
        }),
      });

      yield* Effect.gen(function* () {
        const eventSink = yield* EventSink.EventSinkV2;
        const service = yield* ScheduledTaskService.ScheduledTaskService;

        // Seed the previous occurrence that ended its turn while awaiting a running background command.
        const claudeInstanceId = ProviderInstanceId.make("claudeAgent");
        const claudeModel = { instanceId: claudeInstanceId, model: "claude-haiku-4-5" };
        yield* eventSink.write({
          events: [
            {
              id: EventId.make("seed:awaiting:thread"),
              type: "thread.created",
              threadId,
              occurredAt: startAt,
              payload: makeThread(threadId, startAt, {
                projectId,
                providerInstanceId: claudeInstanceId,
                modelSelection: claudeModel,
                activeProviderThreadId: providerThreadId,
              }),
            },
            {
              id: EventId.make("seed:awaiting:provider-thread"),
              type: "provider-thread.updated",
              threadId,
              occurredAt: startAt,
              payload: makeProviderThread(threadId, providerThreadId, startAt, {
                driver: ProviderDriverKind.make("claudeAgent"),
                providerInstanceId: claudeInstanceId,
                status: "idle",
                pendingBackgroundTasks: [
                  {
                    kind: "command",
                    taskId: "bg-1",
                    runId: previousRunId,
                    awaited: true,
                  },
                ],
              }),
            },
            {
              id: EventId.make("seed:awaiting:run"),
              type: "run.created",
              threadId,
              occurredAt: startAt,
              payload: makeRun(threadId, previousRunId, startAt, {
                status: "completed",
                providerInstanceId: claudeInstanceId,
                modelSelection: claudeModel,
                providerThreadId,
                userMessageId: previousMessageId,
              }),
            },
            {
              id: EventId.make("seed:awaiting:message"),
              type: "message.updated",
              threadId,
              occurredAt: startAt,
              payload: makeMessage(threadId, previousMessageId, startAt, {
                runId: previousRunId,
                role: "user",
                text: "Run the check",
                scheduledTaskId: taskId,
              }),
            },
          ],
        });

        yield* service.upsert(
          yield* decodeUpsertInput({
            id: taskId,
            title: "Run the check",
            prompt: "Run the check",
            enabled: true,
            schedule: { type: "interval", everyMs: 60_000 },
            projectId,
            threadId,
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
      }).pipe(Effect.provide(serviceLayer));
    }),
);

it.effect("a dispatch that never returns does not stop other due tasks", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-07-01T09:00:00.000Z"));
    const launched = yield* Ref.make<ReadonlyArray<string>>([]);
    const serviceLayer = makeScheduledTaskServiceLayer({
      decorateLaunch: (real) => ({
        ...real,
        launch: (input) =>
          Ref.update(launched, (titles) => [...titles, input.title]).pipe(
            Effect.andThen(
              input.title === "Hangs"
                ? Effect.never
                : Effect.succeed(
                    makeStubLaunchResult(ThreadId.make(`thread-${input.title}`), input),
                  ),
            ),
          ),
        isNonGitProject: () => Effect.succeed(false),
      }),
    });
    yield* Effect.gen(function* () {
      const service = yield* ScheduledTaskService.ScheduledTaskService;
      const upsert = (title: string) =>
        decodeUpsertInput({
          title,
          prompt: "Review the open pull requests.",
          enabled: true,
          schedule: { type: "interval", everyMs: 60_000 },
          projectId: "project-hung-dispatch",
          workspaceStrategy: { type: "root" },
          modelSelection: { instanceId: "codex", model: "gpt-5.4" },
          runtimeMode: "full-access",
          interactionMode: "default",
        }).pipe(Effect.flatMap(service.upsert));
      yield* upsert("Hangs");
      yield* TestClock.adjust("1 second");
      yield* upsert("Healthy");
      // Both are due within one tick; the first one's launch never returns.
      for (let minute = 0; minute < 5; minute++) yield* TestClock.adjust("61 seconds");
      expect(yield* Ref.get(launched)).toContain("Healthy");
    }).pipe(Effect.provide(serviceLayer));
  }),
);

const withClockPolls = <A, E, R>(
  schedule: ScheduledTaskUpsertInput["schedule"],
  use: (
    pollAt: (time: string) => Effect.Effect<number, ScheduledTaskError>,
    task: Effect.Effect<ScheduledTask | undefined, ScheduledTaskError>,
  ) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const launches = yield* Ref.make(0);
    const runDueWork = yield* Ref.make<Effect.Effect<void>>(Effect.void);
    const serviceLayer = makeScheduledTaskServiceLayer({
      // Capture the poll pass: a jump of the test clock would poll at every tick in between.
      scheduler: {
        register: (name, work) =>
          name !== "scheduled-tasks"
            ? Effect.void
            : Effect.context<Effect.Services<typeof work>>().pipe(
                Effect.flatMap((context) =>
                  Ref.set(runDueWork, work.pipe(Effect.provideContext(context), Effect.ignore)),
                ),
              ),
      },
      decorateLaunch: (real) => ({
        ...real,
        isNonGitProject: () => Effect.succeed(false),
        launch: (input) =>
          Ref.update(launches, (count) => count + 1).pipe(
            Effect.as(makeStubLaunchResult(ThreadId.make("thread-clock"), input)),
          ),
      }),
    });
    return yield* Effect.gen(function* () {
      const service = yield* ScheduledTaskService.ScheduledTaskService;
      yield* service.upsert(
        yield* decodeUpsertInput({
          title: "Recurring",
          prompt: "Check progress",
          enabled: true,
          schedule,
          projectId: "project-clock",
          workspaceStrategy: { type: "root" },
          modelSelection: { instanceId: "codex", model: "gpt-5.4" },
          runtimeMode: "full-access",
          interactionMode: "default",
        }),
      );
      return yield* use(
        (time) =>
          TestClock.setTime(Date.parse(time)).pipe(
            Effect.andThen(Effect.flatten(Ref.get(runDueWork))),
            Effect.andThen(service.list()),
            Effect.andThen(Ref.get(launches)),
          ),
        service.list().pipe(Effect.map(({ tasks }) => tasks[0])),
      );
    }).pipe(Effect.provide(serviceLayer));
  });

it.effect("a recurring task keeps running after the clock was briefly ahead", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-07-01T10:00:00.000Z"));
    yield* withClockPolls({ type: "interval", everyMs: 300_000 }, (pollAt) =>
      Effect.gen(function* () {
        expect(yield* pollAt("2026-07-02T10:00:00.000Z")).toBe(1);
        // The clock is right again, and an hour passes.
        yield* pollAt("2026-07-01T10:01:00.000Z");
        expect(yield* pollAt("2026-07-01T11:01:00.000Z")).toBeGreaterThan(1);
      }),
    );
  }),
);

it.effect.each([
  { schedule: { type: "fixed_time", timeOfDay: "09:00" }, back: "2026-07-01T09:06:00.000Z" },
  { schedule: { type: "fixed_time", timeOfDay: "09:00" }, back: "2026-07-01T14:00:00.000Z" },
  { schedule: { type: "interval", everyMs: 86_400_000 }, back: "2026-07-01T14:00:00.000Z" },
] as const)("a clock briefly behind does not repeat a $schedule.type run at $back", (row) =>
  Effect.gen(function* () {
    vi.stubEnv("TZ", "UTC");
    yield* Effect.addFinalizer(() => Effect.sync(() => vi.unstubAllEnvs()));
    yield* TestClock.setTime(Date.parse("2026-06-30T09:00:00.000Z"));
    yield* withClockPolls(row.schedule, (pollAt, task) =>
      Effect.gen(function* () {
        expect(yield* pollAt("2026-07-01T09:00:02.000Z")).toBe(1);
        const ran = yield* task;
        yield* pollAt("2026-06-30T09:06:00.000Z");
        expect(yield* pollAt(row.back)).toBe(1);
        expect(yield* task).toMatchObject({
          nextRunAt: ran?.nextRunAt,
          lastRunStatus: ran?.lastRunStatus,
        });
      }),
    );
  }),
);
