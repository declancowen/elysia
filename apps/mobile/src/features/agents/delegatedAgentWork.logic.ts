import { type MessageResolver } from "../../i18n/messages";
import { mSource, msg, plural, part } from "gt-react-native";
import type { AgentGetDelegationResult } from "@elysiatools/contracts/agents";
import type { EnvironmentThreadShell } from "@elysiatools/client-runtime/state/shell";
import { isAgentDelegationActive } from "@elysiatools/shared/agentMentions";

export function delegationShellRevision(
  shell: Pick<
    EnvironmentThreadShell,
    "updatedAt" | "latestRun" | "runtime" | "hasPendingApprovals" | "hasPendingUserInput"
  > | null,
  memberShells: ReadonlyArray<EnvironmentThreadShell> = [],
): string | null {
  if (memberShells.length > 0) {
    return JSON.stringify([
      delegationShellRevision(shell),
      [...memberShells]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((member) => [member.id, delegationShellRevision(member)]),
    ]);
  }
  return shell === null
    ? null
    : JSON.stringify([
        shell.updatedAt,
        shell.latestRun?.runId,
        shell.latestRun?.status,
        shell.runtime?.status,
        shell.runtime?.activeRunId,
        shell.hasPendingApprovals,
        shell.hasPendingUserInput,
      ]);
}

export function delegatedAgentStatusLabel(
  status: AgentGetDelegationResult["status"],
  resolve: MessageResolver = mSource,
) {
  switch (status) {
    case "queued":
      return resolve(msg("Queued"));
    case "working":
      return resolve(msg("Working"));
    case "waiting":
      return resolve(msg("Needs input"));
    case "completed":
      return resolve(msg("Completed"));
    case "interrupted":
      return resolve(msg("Stopped"));
    case "error":
      return resolve(msg("Failed"));
    case "unavailable":
      return resolve(msg("Unavailable"));
  }
}

export function delegatedAgentsStatusLabel(
  statuses: ReadonlyArray<AgentGetDelegationResult["status"]>,
  resolve: MessageResolver = mSource,
) {
  const working = statuses.filter(isAgentDelegationActive).length;
  if (working)
    return resolve(
      msg`${plural({ count: working }, { one: part`${{ count: working }} agent`, other: part`${{ count: working }} agents` })} working`,
    );
  const state = statuses.includes("error")
    ? "error"
    : statuses.includes("unavailable")
      ? "unavailable"
      : statuses.includes("interrupted")
        ? "interrupted"
        : "completed";
  return resolve(
    msg`${{ count: statuses.length }} agents · ${{ state: delegatedAgentStatusLabel(state, resolve) }}`,
  );
}

/** Only active tasks follow their agent shell; later unrelated work must not refresh old results. */
export function delegationShellRevisionToRefresh(input: {
  readonly previousRevision: string | null;
  readonly currentRevision: string | null;
  readonly status: AgentGetDelegationResult["status"] | null;
  readonly pending: boolean;
  readonly cachedActiveOnMount?: boolean;
}) {
  return (
    input.status !== null &&
    isAgentDelegationActive(input.status) &&
    !input.pending &&
    (input.cachedActiveOnMount === true ||
      (input.currentRevision !== input.previousRevision && input.currentRevision !== null))
  );
}
