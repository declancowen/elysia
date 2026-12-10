import { assert, describe, it } from "@effect/vitest";
import * as NodeSqliteClient from "@elysiatools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";

import { migrationManifest, runMigrations } from "./Migrations.ts";
import PullRequestFilesViewed from "./Migrations/053_PullRequestFilesViewed.ts";
import RemoveRedundantProjectionIndexes from "./Migrations/056_RemoveRedundantProjectionIndexes.ts";
import OrchestrationV2 from "./Migrations/055_OrchestrationV2.ts";
import { reconciledV2PreviewHistory } from "./reconcileV2PreviewMigration.ts";

const encodeUnknownJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

// The V2 schema is unchanged from the published September 15–16 previews.
const seedPreview = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* runMigrations({ toMigrationInclusive: 52 });
  yield* Migrator.make({})({
    loader: Migrator.fromRecord({ "53_OrchestrationV2": OrchestrationV2 }),
  });
  yield* sql`
    INSERT INTO orchestration_v2_legacy_imports
      (thread_id, source_updated_at, shell_imported_at, transcript_imported_at, imported_message_count)
    VALUES ('preview-thread', '2026-09-15', '2026-09-15', '2026-09-16', 42)
  `;
  yield* sql`
    UPDATE effect_sql_migrations SET created_at = '2026-09-15 00:00:00' WHERE migration_id = 53
  `;
});

describe("V2 preview upgrade", () => {
  it.effect("upgrades the released Elysia migration 55 without dropping agent profiles", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 54 });
      yield* sql`ALTER TABLE projection_projects ADD COLUMN agent_profile_json TEXT`;
      yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (55, 'ProjectionProjectAgentProfile')`;
      const legacyHistory = yield* sql<{ readonly migration_id: number; readonly name: string }>`
        SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id
      `;
      assert.deepStrictEqual(
        reconciledV2PreviewHistory(
          legacyHistory.map(({ migration_id: id, name }) => ({ id, name })),
        ),
        legacyHistory
          .filter(({ migration_id }) => migration_id !== 55)
          .map(({ migration_id: id, name }) => ({ id, name })),
      );
      const profile = yield* encodeUnknownJson({
        instructions: "Keep my memory",
        title: "Research",
        avatar: { preset: "brain", color: "blue" },
        notificationsEnabled: true,
        archived: false,
        conversationThreadId: "owned-chat",
      });
      yield* sql`INSERT INTO projection_projects (project_id, title, workspace_root, scripts_json, created_at, updated_at, agent_profile_json)
        VALUES ('agent', 'Alex', '/tmp/alex', '[]', '2026-10-02', '2026-10-02', ${profile})`;
      assert.deepStrictEqual(yield* runMigrations(), [
        [55, "OrchestrationV2"],
        [56, "RemoveRedundantProjectionIndexes"],
        [57, "ProjectionProjectAgentProfile"],
        [58, "WorkTasks"],
        [59, "Pages"],
        [60, "WorkspaceChatLinks"],
        [61, "ElysiaToolNames"],
        [62, "PersistentAgentResets"],
        [63, "ScheduledTaskWebhooks"],
        [64, "WebhookRelayDeliveries"],
        [65, "PageFolders"],
        [66, "McpAppModelContext"],
        [67, "ThreadSnapshotWindowIndexes"],
        [68, "PullRequestReviewGuides"],
        [69, "ThreadFailureLookupIndex"],
        [70, "DropUnusedV1Projections"],
        [71, "CanonicalizeThreadPullRequestLinks"],
        [72, "CodexUsageNativeTurnIndex"],
        [73, "RepairClientSettlementTimestamps"],
        [74, "WebhookDedupe"],
        [75, "ShellStopRequestIndex"],
        [76, "ThreadMessageSearch"],
        [77, "PeerLinks"],
        [78, "PeerLinkFence"],
        [79, "WaitingLinkRequestIndex"],
        [80, "ActiveTurnItemIndexes"],
        [81, "ExcludeAttachmentPlaceholdersFromSearch"],
        [82, "SubagentDeliveryState"],
        [83, "ProjectionProjectsPinArchive"],
        [84, "RepairBooleanSettledOverride"],
        [85, "DropOrchestrationEventCorrelationIndex"],
        [86, "DelegatedRecoveryIndexes"],
        [87, "ScheduledTaskThreadMode"],
        [88, "ProjectionMessageSearchText"],
        [89, "TurnItemConversationIndex"],
        [90, "CommandReadIndexes"],
        [91, "LastExecutedRunIndex"],
        [92, "TurnItemCounts"],
        [93, "QueuedTurnInputIndex"],
        [94, "ProjectionProjectsCustomTitle"],
        [95, "TurnItemTypeStatusIndex"],
        [96, "ShellThreadReadIndexes"],
        [97, "AuthConnectDevices"],
        [98, "AuthConnectDeniedRequests"],
        [99, "QueuedTurnInputIndexJsonValid"],
        [100, "ProviderTurnAttemptIndex"],
        [101, "TurnItemMessageOrdinalIndex"],
        [102, "TurnItemInlineWorkOutput"],
        [103, "RepairStaleTitleRegeneration"],
        [104, "IssueTrackerBindings"],
        [105, "ActiveShellIndexIndexes"],
        [106, "BackgroundRecoveryIndexes"],
        [107, "TurnStartReadIndexes"],
        [108, "DelegatedTaskReadIndexes"],
        [109, "ThreadItemCounts"],
        [110, "IssueTrackerAdditionalScopes"],
        [111, "ProjectionProjectsTrackedFolders"],
        [112, "TaskFolders"],
        [113, "WorktreePathKeyIndex"],
        [114, "DeferredSlashCommandIndex"],
        [115, "AgentFeedback"],
        [116, "IssueTrackerAccounts"],
        [117, "Workflows"],
        [118, "SupersededRunAttemptIndex"],
        [119, "LayoutCommandApprovals"],
        [120, "WorkflowSkippedRuns"],
        [121, "WorkflowRunIndexes"],
        [122, "WorkflowRunTags"],
        [123, "ForkHistoryMembership"],
        [124, "WorkflowMailSender"],
        [125, "WorkflowPools"],
        [126, "WorkflowRunSubject"],
        [127, "PeerLinkReachabilityErrors"],
        [128, "AgentFeedbackErrorCode"],
        [129, "WorkflowOpenedRunReceipts"],
        [130, "WorkflowRunTagIndex"],
        [131, "PullRequestThreadIndex"],
        [132, "WorkflowRunReferenceLookup"],
        [133, "ScheduledTaskPendingOutcome"],
        [134, "ScheduledRunPromptIndex"],
        [135, "RunRestartContinuationIndex"],
        [136, "PendingSettleScripts"],
        [137, "CleanMessageSearchIndex"],
        [138, "WorkflowRunResultPreviews"],
        [139, "DropCommandReceiptSequenceIndex"],
        [140, "StripStoredToolOutputImageBytes"],
      ]);
      assert.deepStrictEqual(
        yield* sql`SELECT agent_profile_json FROM projection_projects WHERE project_id = 'agent'`,
        [{ agent_profile_json: profile }],
      );
      assert.deepStrictEqual(yield* runMigrations(), []);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("upgrades a published preview without replaying V2 or losing import progress", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* seedPreview;
      const imports = yield* sql`SELECT * FROM orchestration_v2_legacy_imports`;
      assert.deepStrictEqual(yield* runMigrations(), [
        [53, "PullRequestFilesViewed"],
        [54, "ProjectionThreadsAutoSettleDisabledAt"],
        [56, "RemoveRedundantProjectionIndexes"],
        [57, "ProjectionProjectAgentProfile"],
        [58, "WorkTasks"],
        [59, "Pages"],
        [60, "WorkspaceChatLinks"],
        [61, "ElysiaToolNames"],
        [62, "PersistentAgentResets"],
        [63, "ScheduledTaskWebhooks"],
        [64, "WebhookRelayDeliveries"],
        [65, "PageFolders"],
        [66, "McpAppModelContext"],
        [67, "ThreadSnapshotWindowIndexes"],
        [68, "PullRequestReviewGuides"],
        [69, "ThreadFailureLookupIndex"],
        [70, "DropUnusedV1Projections"],
        [71, "CanonicalizeThreadPullRequestLinks"],
        [72, "CodexUsageNativeTurnIndex"],
        [73, "RepairClientSettlementTimestamps"],
        [74, "WebhookDedupe"],
        [75, "ShellStopRequestIndex"],
        [76, "ThreadMessageSearch"],
        [77, "PeerLinks"],
        [78, "PeerLinkFence"],
        [79, "WaitingLinkRequestIndex"],
        [80, "ActiveTurnItemIndexes"],
        [81, "ExcludeAttachmentPlaceholdersFromSearch"],
        [82, "SubagentDeliveryState"],
        [83, "ProjectionProjectsPinArchive"],
        [84, "RepairBooleanSettledOverride"],
        [85, "DropOrchestrationEventCorrelationIndex"],
        [86, "DelegatedRecoveryIndexes"],
        [87, "ScheduledTaskThreadMode"],
        [88, "ProjectionMessageSearchText"],
        [89, "TurnItemConversationIndex"],
        [90, "CommandReadIndexes"],
        [91, "LastExecutedRunIndex"],
        [92, "TurnItemCounts"],
        [93, "QueuedTurnInputIndex"],
        [94, "ProjectionProjectsCustomTitle"],
        [95, "TurnItemTypeStatusIndex"],
        [96, "ShellThreadReadIndexes"],
        [97, "AuthConnectDevices"],
        [98, "AuthConnectDeniedRequests"],
        [99, "QueuedTurnInputIndexJsonValid"],
        [100, "ProviderTurnAttemptIndex"],
        [101, "TurnItemMessageOrdinalIndex"],
        [102, "TurnItemInlineWorkOutput"],
        [103, "RepairStaleTitleRegeneration"],
        [104, "IssueTrackerBindings"],
        [105, "ActiveShellIndexIndexes"],
        [106, "BackgroundRecoveryIndexes"],
        [107, "TurnStartReadIndexes"],
        [108, "DelegatedTaskReadIndexes"],
        [109, "ThreadItemCounts"],
        [110, "IssueTrackerAdditionalScopes"],
        [111, "ProjectionProjectsTrackedFolders"],
        [112, "TaskFolders"],
        [113, "WorktreePathKeyIndex"],
        [114, "DeferredSlashCommandIndex"],
        [115, "AgentFeedback"],
        [116, "IssueTrackerAccounts"],
        [117, "Workflows"],
        [118, "SupersededRunAttemptIndex"],
        [119, "LayoutCommandApprovals"],
        [120, "WorkflowSkippedRuns"],
        [121, "WorkflowRunIndexes"],
        [122, "WorkflowRunTags"],
        [123, "ForkHistoryMembership"],
        [124, "WorkflowMailSender"],
        [125, "WorkflowPools"],
        [126, "WorkflowRunSubject"],
        [127, "PeerLinkReachabilityErrors"],
        [128, "AgentFeedbackErrorCode"],
        [129, "WorkflowOpenedRunReceipts"],
        [130, "WorkflowRunTagIndex"],
        [131, "PullRequestThreadIndex"],
        [132, "WorkflowRunReferenceLookup"],
        [133, "ScheduledTaskPendingOutcome"],
        [134, "ScheduledRunPromptIndex"],
        [135, "RunRestartContinuationIndex"],
        [136, "PendingSettleScripts"],
        [137, "CleanMessageSearchIndex"],
        [138, "WorkflowRunResultPreviews"],
        [139, "DropCommandReceiptSequenceIndex"],
        [140, "StripStoredToolOutputImageBytes"],
      ]);
      assert.deepStrictEqual(yield* runMigrations(), []);
      assert.deepStrictEqual(yield* sql`SELECT * FROM orchestration_v2_legacy_imports`, imports);
      const history = yield* sql<{ readonly migration_id: number; readonly name: string }>`
        SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id
      `;
      assert.deepStrictEqual(
        history.map((row) => [row.migration_id, row.name] as const),
        migrationManifest,
      );
      assert.deepStrictEqual(
        yield* sql`SELECT created_at FROM effect_sql_migrations WHERE migration_id = 55`,
        [{ created_at: "2026-09-15 00:00:00" }],
      );
      yield* sql`
        INSERT INTO pull_request_files_viewed
          (provider, host, repository, number, viewer, path, revision, viewed_at)
        VALUES ('github', 'github.com', 'owner/repo', 1, 'viewer', 'file.ts', 'revision', '2026-09-17')
      `;
      assert.strictEqual((yield* sql`SELECT * FROM pull_request_files_viewed`).length, 1);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect.each([true])("upgrades preview migration 54 with index cleanup %s", (withIndexes) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 52 });
      yield* Migrator.make({})({
        loader: Migrator.fromRecord({
          "53_PullRequestFilesViewed": PullRequestFilesViewed,
          "54_OrchestrationV2": OrchestrationV2,
          ...(withIndexes
            ? { "55_RemoveRedundantProjectionIndexes": RemoveRedundantProjectionIndexes }
            : {}),
        }),
      });
      yield* runMigrations();
      assert.deepStrictEqual(yield* runMigrations(), []);
      const history = yield* sql<{
        readonly migration_id: number;
        readonly name: string;
      }>`SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id`;
      assert.deepStrictEqual(
        history.map((row) => [row.migration_id, row.name] as const),
        migrationManifest,
      );
      const columns = yield* sql<{
        readonly name: string;
      }>`PRAGMA table_info(projection_threads)`;
      assert.ok(columns.some((column) => column.name === "auto_settle_disabled_at"));
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("rolls back schema and ledger together on failure and can retry", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* seedPreview;
      yield* sql`
        CREATE TRIGGER fail_preview_upgrade BEFORE INSERT ON effect_sql_migrations
        WHEN NEW.name = 'PullRequestFilesViewed'
        BEGIN SELECT RAISE(ABORT, 'injected failure'); END
      `;
      assert.ok(Exit.isFailure(yield* Effect.exit(runMigrations())));
      assert.deepStrictEqual(
        yield* sql`SELECT migration_id, name FROM effect_sql_migrations WHERE migration_id >= 53`,
        [{ migration_id: 53, name: "OrchestrationV2" }],
      );
      assert.deepStrictEqual(
        yield* sql`SELECT name FROM sqlite_master WHERE name = 'pull_request_files_viewed'`,
        [],
      );
      assert.strictEqual((yield* sql`SELECT * FROM orchestration_v2_legacy_imports`).length, 1);
      yield* sql`DROP TRIGGER fail_preview_upgrade`;
      assert.deepStrictEqual(yield* runMigrations(), [
        [53, "PullRequestFilesViewed"],
        [54, "ProjectionThreadsAutoSettleDisabledAt"],
        [56, "RemoveRedundantProjectionIndexes"],
        [57, "ProjectionProjectAgentProfile"],
        [58, "WorkTasks"],
        [59, "Pages"],
        [60, "WorkspaceChatLinks"],
        [61, "ElysiaToolNames"],
        [62, "PersistentAgentResets"],
        [63, "ScheduledTaskWebhooks"],
        [64, "WebhookRelayDeliveries"],
        [65, "PageFolders"],
        [66, "McpAppModelContext"],
        [67, "ThreadSnapshotWindowIndexes"],
        [68, "PullRequestReviewGuides"],
        [69, "ThreadFailureLookupIndex"],
        [70, "DropUnusedV1Projections"],
        [71, "CanonicalizeThreadPullRequestLinks"],
        [72, "CodexUsageNativeTurnIndex"],
        [73, "RepairClientSettlementTimestamps"],
        [74, "WebhookDedupe"],
        [75, "ShellStopRequestIndex"],
        [76, "ThreadMessageSearch"],
        [77, "PeerLinks"],
        [78, "PeerLinkFence"],
        [79, "WaitingLinkRequestIndex"],
        [80, "ActiveTurnItemIndexes"],
        [81, "ExcludeAttachmentPlaceholdersFromSearch"],
        [82, "SubagentDeliveryState"],
        [83, "ProjectionProjectsPinArchive"],
        [84, "RepairBooleanSettledOverride"],
        [85, "DropOrchestrationEventCorrelationIndex"],
        [86, "DelegatedRecoveryIndexes"],
        [87, "ScheduledTaskThreadMode"],
        [88, "ProjectionMessageSearchText"],
        [89, "TurnItemConversationIndex"],
        [90, "CommandReadIndexes"],
        [91, "LastExecutedRunIndex"],
        [92, "TurnItemCounts"],
        [93, "QueuedTurnInputIndex"],
        [94, "ProjectionProjectsCustomTitle"],
        [95, "TurnItemTypeStatusIndex"],
        [96, "ShellThreadReadIndexes"],
        [97, "AuthConnectDevices"],
        [98, "AuthConnectDeniedRequests"],
        [99, "QueuedTurnInputIndexJsonValid"],
        [100, "ProviderTurnAttemptIndex"],
        [101, "TurnItemMessageOrdinalIndex"],
        [102, "TurnItemInlineWorkOutput"],
        [103, "RepairStaleTitleRegeneration"],
        [104, "IssueTrackerBindings"],
        [105, "ActiveShellIndexIndexes"],
        [106, "BackgroundRecoveryIndexes"],
        [107, "TurnStartReadIndexes"],
        [108, "DelegatedTaskReadIndexes"],
        [109, "ThreadItemCounts"],
        [110, "IssueTrackerAdditionalScopes"],
        [111, "ProjectionProjectsTrackedFolders"],
        [112, "TaskFolders"],
        [113, "WorktreePathKeyIndex"],
        [114, "DeferredSlashCommandIndex"],
        [115, "AgentFeedback"],
        [116, "IssueTrackerAccounts"],
        [117, "Workflows"],
        [118, "SupersededRunAttemptIndex"],
        [119, "LayoutCommandApprovals"],
        [120, "WorkflowSkippedRuns"],
        [121, "WorkflowRunIndexes"],
        [122, "WorkflowRunTags"],
        [123, "ForkHistoryMembership"],
        [124, "WorkflowMailSender"],
        [125, "WorkflowPools"],
        [126, "WorkflowRunSubject"],
        [127, "PeerLinkReachabilityErrors"],
        [128, "AgentFeedbackErrorCode"],
        [129, "WorkflowOpenedRunReceipts"],
        [130, "WorkflowRunTagIndex"],
        [131, "PullRequestThreadIndex"],
        [132, "WorkflowRunReferenceLookup"],
        [133, "ScheduledTaskPendingOutcome"],
        [134, "ScheduledRunPromptIndex"],
        [135, "RunRestartContinuationIndex"],
        [136, "PendingSettleScripts"],
        [137, "CleanMessageSearchIndex"],
        [138, "WorkflowRunResultPreviews"],
        [139, "DropCommandReceiptSequenceIndex"],
        [140, "StripStoredToolOutputImageBytes"],
      ]);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );
});
