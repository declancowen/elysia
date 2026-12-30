import {
  type AgentCreateInput,
  AgentResetInput,
  type AgentConversationPreviewsInput,
  type AgentConversationPreviewsResult,
  type AgentCreateResult,
} from "@elysiatools/contracts/agents";
import {
  CommandId,
  ProjectId,
  ThreadId,
  ProviderSessionId,
} from "@elysiatools/contracts/baseSchemas";
import {
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  RuntimeMode,
  ProviderInteractionMode,
} from "@elysiatools/contracts/providerPolicy";
import { OrchestrationDispatchCommandError } from "@elysiatools/contracts/orchestrationDispatch";
import { isEnabledProviderDriver } from "@elysiatools/contracts/forkPolicy";
import { ModelSelection } from "@elysiatools/contracts/modelSelection";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Option from "effect/Option";

import { ServerConfig } from "../config.ts";
import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import * as ProviderSessions from "./ProviderSessionManager.ts";
import * as KeyedLock from "@elysiatools/shared/KeyedLock";
import * as ProjectStore from "./ProjectStore.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";

const isDispatchError = Schema.is(OrchestrationDispatchCommandError);
const ResetIntent = Schema.Struct({
  ...AgentResetInput.fields,
  workspaceRoot: Schema.String,
  modelSelection: ModelSelection,
  runtimeMode: RuntimeMode,
  interactionMode: ProviderInteractionMode,
  providerSessionIds: Schema.Array(ProviderSessionId),
});
const decodeReset = Schema.decodeUnknownEffect(Schema.fromJsonString(ResetIntent));
const encodeReset = Schema.encodeEffect(Schema.fromJsonString(ResetIntent));

const createPersistentAgentImpl = Effect.fn("createPersistentAgent")(function* (
  input: AgentCreateInput,
) {
  const projects = yield* ProjectService.ProjectService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const config = yield* ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const crypto = yield* SecureRandom.SecureRandom;
  const group = input.agentProfile.group;
  if (group) {
    if (
      group.memberProjectIds.length < 2 ||
      group.memberProjectIds.length > 32 ||
      new Set(group.memberProjectIds).size !== group.memberProjectIds.length ||
      !group.memberProjectIds.includes(group.leadProjectId)
    ) {
      return yield* new OrchestrationDispatchCommandError({
        message: "Choose distinct agents and a lead who belongs to the channel.",
      });
    }
    const store = yield* ProjectStore.ProjectStoreV2;
    for (const memberId of group.memberProjectIds) {
      const member = yield* store.get(memberId).pipe(
        Effect.mapError(
          (cause) =>
            new OrchestrationDispatchCommandError({
              message: "Could not read the channel's agents.",
              cause,
            }),
        ),
      );
      if (
        Option.isNone(member) ||
        member.value.deletedAt !== null ||
        !member.value.agentProfile?.conversationThreadId ||
        member.value.agentProfile.archived ||
        member.value.agentProfile.group
      ) {
        return yield* new OrchestrationDispatchCommandError({
          message: "Groups need at least two available individual agents.",
        });
      }
    }
  }
  const providers = yield* (yield* ProviderRegistry).getProviders;
  const provider = providers.find(
    (entry) => entry.instanceId === input.defaultModelSelection.instanceId,
  );
  if (
    !provider?.enabled ||
    !isEnabledProviderDriver(provider.driver) ||
    !provider.models.some((entry) => entry.slug === input.defaultModelSelection.model)
  ) {
    return yield* new OrchestrationDispatchCommandError({
      message: "Choose an available Elysia model for this agent.",
    });
  }
  const uuid = yield* crypto.uuidV4().pipe(
    Effect.mapError(
      (cause) =>
        new OrchestrationDispatchCommandError({
          message: "Could not create the agent identity.",
          cause,
        }),
    ),
  );
  const projectId = ProjectId.make(uuid);
  const threadId = ThreadId.make(`agent-${uuid}`);
  const workspaceRoot = path.join(config.stateDir, "agents", uuid);
  yield* fs.makeDirectory(path.join(workspaceRoot, ".claude", "memory"), { recursive: true }).pipe(
    Effect.mapError(
      (cause) =>
        new OrchestrationDispatchCommandError({
          message: "Could not create the agent workspace.",
          cause,
        }),
    ),
  );
  yield* projects
    .create({
      commandId: CommandId.make(`agent-create-${uuid}`),
      projectId,
      title: input.name,
      workspaceRoot,
      agentProfile: { ...input.agentProfile, archived: false, conversationThreadId: threadId },
    })
    .pipe(
      Effect.mapError(
        (cause) =>
          new OrchestrationDispatchCommandError({
            message: "Could not create the agent project.",
            cause,
          }),
      ),
    );
  return yield* Effect.gen(function* () {
    // This explicit choice follows ordinary project model-default semantics.
    yield* projects
      .update({
        commandId: CommandId.make(`agent-model-${uuid}`),
        projectId,
        defaultModelSelection: input.defaultModelSelection,
      })
      .pipe(
        Effect.mapError(
          (cause) =>
            new OrchestrationDispatchCommandError({
              message: "Could not save the agent model.",
              cause,
            }),
        ),
      );
    if (input.enableAgentBrowserAccess !== undefined) {
      const settings = yield* ServerSettingsService;
      yield* settings
        .updateSettings({
          projectSettingsOverrides: {
            [projectId]: { enableAgentBrowserAccess: input.enableAgentBrowserAccess },
          },
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new OrchestrationDispatchCommandError({
                message: "Could not save the agent's browser access setting.",
                cause,
              }),
          ),
        );
    }
    yield* threads
      .dispatch({
        type: "thread.create",
        createdBy: "user",
        creationSource: "web",
        commandId: CommandId.make(`agent-thread-${uuid}`),
        threadId,
        projectId,
        title: input.name,
        modelSelection: input.defaultModelSelection,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
        branch: null,
        worktreePath: null,
      })
      .pipe(
        Effect.mapError(
          (cause) =>
            new OrchestrationDispatchCommandError({
              message: "Could not create the agent chat.",
              cause,
            }),
        ),
      );
    return { projectId, threadId };
  }).pipe(
    Effect.onError(() =>
      Effect.gen(function* () {
        yield* projects
          .delete({
            commandId: CommandId.make(`agent-create-cleanup-${uuid}`),
            projectId,
            force: true,
          })
          .pipe(Effect.ignoreCause({ log: true }));
        if (input.enableAgentBrowserAccess !== undefined) {
          const settings = yield* ServerSettingsService;
          yield* settings
            .updateSettings({ projectSettingsOverrides: { [projectId]: null } })
            .pipe(Effect.ignoreCause({ log: true }));
        }
      }),
    ),
  );
});

const resetPersistentAgentImpl = Effect.fn("PersistentAgents.reset")(function* (
  requested: AgentResetInput,
) {
  const projects = yield* ProjectService.ProjectService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const sessions = yield* ProviderSessions.ProviderSessionManagerV2;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{ intent_json: string; memory_cleared: number }>`
    SELECT intent_json, memory_cleared FROM persistent_agent_resets WHERE project_id=${requested.projectId}`;
  const retained = rows[0] ? yield* decodeReset(rows[0].intent_json) : null;
  const input = retained ?? requested;
  const project = yield* projects.getById(input.projectId);
  if (
    Option.isNone(project) ||
    !project.value.agentProfile ||
    project.value.agentProfile.archived
  ) {
    return yield* new OrchestrationDispatchCommandError({
      message: "Choose an available agent or channel.",
    });
  }
  const owner = project.value;
  const profile = owner.agentProfile!;
  // A retried reset must return its replacement instead of clearing the fresh chat.
  if (profile.conversationThreadId === input.threadId) {
    yield* sql`DELETE FROM persistent_agent_resets WHERE project_id=${input.projectId}`;
    return { projectId: input.projectId, threadId: input.threadId };
  }
  if (
    profile.conversationThreadId !== input.previousThreadId ||
    input.threadId === input.previousThreadId
  ) {
    return yield* new OrchestrationDispatchCommandError({
      message: "The conversation changed. Reopen the panel and try again.",
    });
  }
  const previous = retained
    ? null
    : yield* threads.getThreadRecords(input.previousThreadId, ["providerSessions"]);
  if (previous && previous.thread.projectId !== input.projectId) {
    return yield* new OrchestrationDispatchCommandError({
      message: "The conversation does not belong to this agent.",
    });
  }
  const intent = retained ?? {
    ...input,
    workspaceRoot: owner.workspaceRoot,
    modelSelection: owner.defaultModelSelection ?? previous!.thread.modelSelection,
    runtimeMode: previous!.thread.runtimeMode,
    interactionMode: previous!.thread.interactionMode,
    providerSessionIds: previous!.providerSessions.map((session) => session.id),
  };
  if (owner.workspaceRoot !== intent.workspaceRoot)
    return yield* new OrchestrationDispatchCommandError({
      message: "The agent workspace changed during its reset.",
    });
  // Validate before committing deletion; never follow memory links outside its owner.
  const workspace = yield* fs.realPath(owner.workspaceRoot);
  const claude = path.join(workspace, ".claude");
  if (yield* fs.exists(claude)) {
    if ((yield* fs.realPath(claude)) !== claude) {
      return yield* new OrchestrationDispatchCommandError({
        message: "The agent memory folder must stay within its workspace.",
      });
    }
  }
  const memory = path.join(claude, "memory");
  if (yield* fs.exists(memory)) {
    if ((yield* fs.realPath(memory)) !== memory) {
      return yield* new OrchestrationDispatchCommandError({
        message: "The agent memory folder must stay within its workspace.",
      });
    }
  }
  // Persist before deleting anything. A remounted UI or restarted server resumes
  // this exact replacement, and never clears memory after a fresh chat exists.
  yield* sql`INSERT OR IGNORE INTO persistent_agent_resets (project_id,intent_json)
    VALUES (${input.projectId},${yield* encodeReset(intent)})`;
  if (!rows[0]?.memory_cleared) {
    yield* threads.dispatch({
      type: "thread.delete",
      threadId: input.previousThreadId,
      commandId: CommandId.make(`${input.commandId}:delete`),
    });
    // Await native teardown before removing memory, so a running turn cannot write it back.
    for (const providerSessionId of intent.providerSessionIds) {
      yield* sessions.detach({
        providerSessionId,
        threadId: input.previousThreadId,
        revokeMcpCredential: true,
        detail: "Chat and memory cleared.",
      });
    }
    yield* fs.remove(memory, { recursive: true, force: true });
    yield* fs.makeDirectory(memory, { recursive: true });
    yield* sql`UPDATE persistent_agent_resets SET memory_cleared=1 WHERE project_id=${input.projectId}`;
  }
  yield* threads.dispatch({
    type: "thread.create",
    createdBy: "user",
    creationSource: "web",
    commandId: CommandId.make(`${input.commandId}:create`),
    threadId: input.threadId,
    projectId: input.projectId,
    title: owner.title,
    modelSelection: intent.modelSelection,
    runtimeMode: intent.runtimeMode,
    interactionMode: intent.interactionMode,
    branch: null,
    worktreePath: null,
  });
  yield* projects.resetAgentConversation({
    ...input,
    commandId: CommandId.make(`${input.commandId}:link`),
  });
  yield* sql`DELETE FROM persistent_agent_resets WHERE project_id=${input.projectId}`;
  return { projectId: input.projectId, threadId: input.threadId };
});

const conversationPreviewsImpl = Effect.fn("PersistentAgents.conversationPreviews")(function* (
  input: AgentConversationPreviewsInput,
) {
  if (input.projectIds.length > 100)
    return yield* new OrchestrationDispatchCommandError({
      message: "Request at most 100 agent previews at a time.",
    });
  if (input.projectIds.length === 0) return [];
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<AgentConversationPreviewsResult[number]>`
    SELECT project.project_id AS projectId, thread.thread_id AS threadId,
      SUBSTR(COALESCE((
        SELECT json_extract(record.value, '$.payload.handoff.ask')
        FROM json_each(message.payload_json, '$.context.records') record
        WHERE json_extract(record.value, '$.kind') = 'elysia-agent-delegation-source'
          AND json_type(record.value, '$.payload.handoff.ask') = 'text'
        LIMIT 1
      ), json_extract(message.payload_json, '$.text')), 1, 240) AS text,
      json_extract(message.payload_json, '$.updatedAt') AS updatedAt
    FROM projection_projects project
    JOIN orchestration_v2_projection_threads thread
      ON thread.thread_id = json_extract(project.agent_profile_json, '$.conversationThreadId')
      AND thread.project_id = project.project_id AND thread.deleted_at IS NULL
    JOIN orchestration_v2_projection_messages message
      ON message.thread_id = thread.thread_id
      AND message.message_id = (
        SELECT json_extract(item.payload_json, '$.messageId')
        FROM orchestration_v2_projection_turn_items item
        LEFT JOIN orchestration_v2_projection_runs run ON run.thread_id = item.thread_id AND run.run_id = item.run_id
        WHERE item.thread_id = thread.thread_id AND item.type IN ('user_message', 'assistant_message')
          AND (item.run_id IS NULL OR run.status != 'rolled_back')
          AND LENGTH(TRIM(json_extract(item.payload_json, '$.text'))) > 0
        ORDER BY item.ordinal DESC LIMIT 1
      )
    WHERE project.project_id IN ${sql.in([...new Set(input.projectIds)])}
      AND project.deleted_at IS NULL AND project.agent_profile_json IS NOT NULL
  `.pipe(
    Effect.mapError(
      (cause) =>
        new OrchestrationDispatchCommandError({
          message: "Could not read agent previews. Try again.",
          cause,
        }),
    ),
  );
  return rows.map((row) => ({ ...row, text: row.text.slice(0, 240) }));
});

export class PersistentAgents extends Context.Service<
  PersistentAgents,
  {
    readonly conversationPreviews: (
      input: AgentConversationPreviewsInput,
    ) => Effect.Effect<AgentConversationPreviewsResult, OrchestrationDispatchCommandError>;
    readonly reset: (
      input: AgentResetInput,
    ) => Effect.Effect<AgentCreateResult, OrchestrationDispatchCommandError>;
    readonly create: (
      input: AgentCreateInput,
    ) => Effect.Effect<AgentCreateResult, OrchestrationDispatchCommandError>;
  }
>()("@elysiatools/server/orchestration-v2/PersistentAgents") {}
const make = Effect.gen(function* () {
  const context = yield* Effect.context<
    | Effect.Services<ReturnType<typeof createPersistentAgentImpl>>
    | Effect.Services<ReturnType<typeof resetPersistentAgentImpl>>
    | SqlClient.SqlClient
  >();
  const resets = yield* KeyedLock.make<ProjectId>();
  const reset = (input: AgentResetInput) =>
    resets.withLock(
      input.projectId,
      resetPersistentAgentImpl(input).pipe(
        Effect.provide(context),
        Effect.uninterruptible,
        Effect.mapError((cause) =>
          isDispatchError(cause)
            ? cause
            : new OrchestrationDispatchCommandError({
                message: "Could not clear the chat and memory. Try again.",
                cause,
              }),
        ),
      ),
    );
  const sql = yield* SqlClient.SqlClient;
  const scheduler = yield* Scheduler.Scheduler;
  yield* scheduler.register(
    "persistent-agent-resets",
    Effect.gen(function* () {
      const pending = yield* sql<{
        intent_json: string;
      }>`SELECT intent_json FROM persistent_agent_resets LIMIT 100`;
      for (const row of pending) {
        yield* decodeReset(row.intent_json).pipe(
          Effect.flatMap(reset),
          Effect.catch((error) =>
            Effect.logWarning("Could not finish persistent agent reset", { error }),
          ),
        );
      }
    }),
  );
  return PersistentAgents.of({
    reset,
    conversationPreviews: Effect.fn("PersistentAgents.conversationPreviews")((input) =>
      conversationPreviewsImpl(input).pipe(Effect.provide(context)),
    ),
    create: Effect.fn("PersistentAgents.create")((input) =>
      createPersistentAgentImpl(input).pipe(Effect.provide(context)),
    ),
  });
});
export const layer = Layer.effect(PersistentAgents, make).pipe(Layer.provide(Scheduler.layer));
export const createPersistentAgent = Effect.fn("PersistentAgents.create")(function* (
  input: AgentCreateInput,
) {
  return yield* (yield* PersistentAgents).create(input);
});

export const getAgentConversationPreviews = Effect.fn("PersistentAgents.conversationPreviews")(
  function* (input: AgentConversationPreviewsInput) {
    return yield* (yield* PersistentAgents).conversationPreviews(input);
  },
);

export const resetPersistentAgent = Effect.fn("PersistentAgents.reset")(function* (
  input: AgentResetInput,
) {
  return yield* (yield* PersistentAgents).reset(input);
});
