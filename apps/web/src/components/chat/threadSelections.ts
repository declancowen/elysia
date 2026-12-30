import { findLatestProposedPlan } from "../../session-logic";
import {
  deriveActivePlanState,
  selectComposerTasksPlan,
  isLatestRunSettled,
} from "../../session-logic";
import type { OrchestrationV2ProjectedTurnItem } from "@elysiatools/contracts/orchestrationV2";
import type {
  ThreadStructure,
  ThreadStructureVisibleTurnItem,
} from "@elysiatools/client-runtime/state/shell";
import {
  deriveLatestThreadRun,
  deriveProviderSubagentStatus,
  deriveResumableRunId,
  deriveRunlessWorkStartedAt,
  deriveThreadActivityRun,
  deriveThreadPendingBackgroundTasks,
  deriveThreadStructureRuntime,
  type ProviderDrivers,
} from "@elysiatools/client-runtime/state/thread-execution";
import { derivePendingThreadRequests } from "@elysiatools/client-runtime/state/thread-requests";
import { stopRequestedRunIds } from "@elysiatools/client-runtime/state/thread-workflows";
import { isCompleteTurnItemRow } from "@elysiatools/client-runtime/state/threads";
import { workspacePreparationRetryRunIds } from "@elysiatools/client-runtime/state/turn-item-presentation";
import { hasThreadStartCheckpoint } from "../ChatView.logic";

// ChatView reads these through useThreadStructureValue and useQuietThreadVisibleTurnItemsValue,
// which hold each result while it is equal. A tool call's start and finish replace rows and
// nodes, so reading the rows themselves would render the whole chat screen for each one.

type Rows = ReadonlyArray<ThreadStructureVisibleTurnItem>;

function isConversationRow(row: Rows[number]): row is OrchestrationV2ProjectedTurnItem {
  return (
    isCompleteTurnItemRow(row) &&
    (row.item.type === "user_message" || row.item.type === "user_input_request")
  );
}

function deriveRunState(structure: ThreadStructure | null, providers: ProviderDrivers | undefined) {
  if (structure === null) return null;
  const runtime = deriveThreadStructureRuntime(structure);
  return {
    latestRun: deriveLatestThreadRun(structure),
    activityRun: deriveThreadActivityRun(structure, providers),
    runtime,
    runlessWorkStartedAt: deriveRunlessWorkStartedAt(structure),
    providerSubagentStatus: deriveProviderSubagentStatus(structure),
    resumableRunId: deriveResumableRunId(structure, runtime),
    hasNonConversationRows: structure.visibleTurnItems.some((row) => !isConversationRow(row)),
    hasIncompleteRows: structure.visibleTurnItems.some((row) => !isCompleteTurnItemRow(row)),
  };
}

type RunStateSelector = (structure: ThreadStructure | null) => ReturnType<typeof deriveRunState>;

const selectRunStateWithoutProviders: RunStateSelector = (structure) =>
  deriveRunState(structure, undefined);
const runStateSelectors = new WeakMap<ProviderDrivers, RunStateSelector>();

/** One selector per provider list, so the list's identity decides when the value is re-read. */
export function runStateSelector(providers: ProviderDrivers | undefined): RunStateSelector {
  if (providers === undefined) return selectRunStateWithoutProviders;
  let select = runStateSelectors.get(providers);
  if (select === undefined) {
    select = (structure) => deriveRunState(structure, providers);
    runStateSelectors.set(providers, select);
  }
  return select;
}

export const selectRowCounts = (structure: ThreadStructure | null) =>
  structure === null
    ? null
    : {
        itemCount: structure.turnItems.length,
        visibleItemCount: structure.visibleTurnItems.length,
      };

export const selectPendingRequests = (structure: ThreadStructure | null) =>
  structure === null ? null : derivePendingThreadRequests(structure);

export const selectStopRequestedRunIds = (structure: ThreadStructure | null) =>
  stopRequestedRunIds(structure);

export const selectPendingBackgroundTasks = (structure: ThreadStructure | null) =>
  deriveThreadPendingBackgroundTasks(structure);

export const selectRetryableWorkspacePreparationRunIds = (structure: ThreadStructure | null) =>
  [...workspacePreparationRetryRunIds(structure?.runs ?? [], structure?.turnItems ?? [])].join(
    "\n",
  );

export const selectThreadStartCheckpointInFullHistory = (structure: ThreadStructure | null) =>
  hasThreadStartCheckpoint(structure, false);
export const selectThreadStartCheckpointInPagedHistory = (structure: ThreadStructure | null) =>
  hasThreadStartCheckpoint(structure, true);

/**
 * What the pending handoff reads: the runs, whether any row is loaded (one kept row stands for
 * that), and user messages of scheduled tasks, which it looks for only under an unstarted fresh run.
 */
export const selectPendingHandoffSource = (structure: ThreadStructure | null) => {
  if (structure === null) return null;
  const latest = structure.runs.findLast((run) => run.status !== "rolled_back");
  const scheduled =
    latest?.freshContext === true && latest.startedAt === null
      ? structure.visibleTurnItems.filter(
          ({ item }) => item.type === "user_message" && item.scheduledTaskId !== undefined,
        )
      : [];
  return {
    runs: structure.runs,
    visibleTurnItems: scheduled.length === 0 ? structure.visibleTurnItems.slice(0, 1) : scheduled,
  };
};

/** User messages and question cards: every row ChatView reads unless it anchors or shows feedback. */
export const selectConversationRows = (rows: Rows) => rows.filter(isConversationRow);

export const selectCompactionRows = (rows: Rows) =>
  rows.filter((row) => row.item.type === "compaction");

export const selectHasDeferredTurnWork = (rows: Rows) =>
  rows.some((row) => row.item.deferredWork?.deferredTurn === true);

export const selectAgentDelegationRows = (rows: Rows) =>
  rows
    .filter(
      (row) =>
        isCompleteTurnItemRow(row) &&
        row.item.type === "system_notice" &&
        row.item.agentDelegation !== undefined,
    )
    .filter(isCompleteTurnItemRow);

export const selectComposerTasksPlanState = (structure: ThreadStructure | null) => {
  const run = structure === null ? null : deriveThreadActivityRun(structure);
  const runtime = structure === null ? null : deriveThreadStructureRuntime(structure);
  return selectComposerTasksPlan(
    structure,
    deriveActivePlanState(structure, run?.runId),
    run?.runId ?? null,
    isLatestRunSettled(run, runtime),
  );
};

export const selectLatestProposedPlan = (structure: ThreadStructure | null) =>
  findLatestProposedPlan(
    structure,
    structure === null ? undefined : deriveThreadActivityRun(structure)?.runId,
  );
