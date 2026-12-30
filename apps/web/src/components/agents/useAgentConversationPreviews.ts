import { useAtomValue } from "@effect/atom-react";
import { scopedProjectKey } from "@elysiatools/client-runtime/environment";
import { type AgentConversationPreviewsResult } from "@elysiatools/contracts/agents";
import { type EnvironmentId, type ProjectId } from "@elysiatools/contracts/baseSchemas";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, useRef } from "react";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { projectEnvironment } from "../../state/projects";
import { type AgentRosterEntry } from "./useAgents";

function previewBatches(agents: readonly AgentRosterEntry[]) {
  const groups = new Map<EnvironmentId, ProjectId[]>();
  for (const { project } of agents) {
    if (project.agentProfile?.archived) continue;
    const ids = groups.get(project.environmentId) ?? [];
    ids.push(project.id);
    groups.set(project.environmentId, ids);
  }
  return [...groups].flatMap(([environmentId, ids]) => {
    const sorted = [...new Set(ids)].sort();
    return Array.from({ length: Math.ceil(sorted.length / 100) }, (_, index) => {
      const projectIds = sorted.slice(index * 100, (index + 1) * 100);
      return { environmentId, projectIds, key: `${environmentId}:${projectIds.join(",")}` };
    });
  });
}

// Query targets, rather than render allocations, own the composite subscription.
const previewValuesAtom = Atom.family((key: string) => {
  const targets = JSON.parse(key) as ReadonlyArray<readonly [EnvironmentId, ProjectId[]]>;
  const queries = targets.map(([environmentId, projectIds]) =>
    projectEnvironment.agentConversationPreviews({ environmentId, input: { projectIds } }),
  );
  return Atom.make((get) => queries.map((query) => get(query)));
});

/** Bounded snippets, batched by environment; transcript bodies stay out of shell hydration. */
export function useAgentConversationPreviews(agents: readonly AgentRosterEntry[]) {
  const batches = previewBatches(agents);
  const queries = batches.map(({ environmentId, projectIds }) =>
    projectEnvironment.agentConversationPreviews({ environmentId, input: { projectIds } }),
  );
  const values = useAtomValue(
    previewValuesAtom(
      JSON.stringify(batches.map(({ environmentId, projectIds }) => [environmentId, projectIds])),
    ),
  );
  const revisions = useRef(new Map<string, { value: string; dirty: boolean }>());
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Refresh bounded preview RPC leases when externally pushed conversation revisions change.
  useEffect(() => {
    const liveKeys = new Set(batches.map((batch) => batch.key));
    for (const key of revisions.current.keys())
      if (!liveKeys.has(key)) revisions.current.delete(key);
    batches.forEach((batch, index) => {
      const value = agents
        .filter(
          ({ project }) =>
            project.environmentId === batch.environmentId && batch.projectIds.includes(project.id),
        )
        .map(
          ({ project, thread }) =>
            `${project.id}:${thread?.latestRun?.runId}:${thread?.latestRun?.status}:${thread?.latestUserMessageAt}:${project.agentProfile?.group ? thread?.updatedAt : ""}`,
        )
        .join("|");
      const previous = revisions.current.get(batch.key);
      const revision = {
        value,
        dirty: Boolean(previous && (previous.dirty || previous.value !== value)),
      };
      revisions.current.set(batch.key, revision);
      if (revision.dirty && values[index] && !values[index]!.waiting) {
        revision.dirty = false;
        appAtomRegistry.refresh(queries[index]!);
      }
    });
  }, [agents, batches, queries, values]);
  const previews = new Map<string, AgentConversationPreviewsResult[number]>();
  values.forEach((value, index) => {
    for (const preview of Option.getOrNull(AsyncResult.value(value)) ?? []) {
      previews.set(
        scopedProjectKey({
          environmentId: batches[index]!.environmentId,
          projectId: preview.projectId,
        }),
        preview,
      );
    }
  });
  return {
    previews,
    loading: values.some((value) => value.waiting),
    failed: values.some((value) => value._tag === "Failure"),
  };
}
