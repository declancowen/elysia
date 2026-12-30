import { useGT } from "gt-react";
import { scopeThreadRef } from "@elysiatools/client-runtime/environment";
import { settlePromise, squashAtomCommandFailure } from "@elysiatools/client-runtime/state/runtime";
import { useNavigate } from "@tanstack/react-router";
import { SINGLE_PROVIDER_UI } from "@elysiatools/contracts/forkPolicy";
import { useRef, useState } from "react";
import { projectEnvironment } from "../../state/projects";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { currentConversationTabsStore } from "../../conversationTabsStore";
import { toastManager } from "../ui/toast";
import { type AgentRosterEntry } from "./useAgents";

export function useAgentActions({ project, thread, busy }: AgentRosterEntry) {
  const gt = useGT();
  const navigate = useNavigate();
  const updateProject = useAtomCommand(projectEnvironment.update, { reportFailure: false });
  const unarchiveThread = useAtomCommand(threadEnvironment.unarchive, { reportFailure: false });
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);

  async function perform(title: string, action: () => Promise<void>) {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPending(true);
    return settlePromise(action)
      .then((result) => {
        if (result._tag === "Success") return true;
        const cause = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title,
          description: cause instanceof Error ? cause.message : gt`Try again.`,
        });
        return false;
      })
      .finally(() => {
        pendingRef.current = false;
        setPending(false);
      });
  }

  function openConversation({ newTab = false }: { newTab?: boolean } = {}) {
    if (!thread || project.agentProfile!.archived) return Promise.resolve(false);
    const threadRef = scopeThreadRef(project.environmentId, thread.id);
    // Register an explicit extra tab even if the first click's navigation is still pending.
    if (SINGLE_PROVIDER_UI && thread.archivedAt === null) {
      currentConversationTabsStore().getState().open({ kind: "server", threadRef }, newTab);
    }
    return perform("Could not open agent", async () => {
      if (thread.archivedAt !== null) {
        const result = await unarchiveThread({
          environmentId: project.environmentId,
          input: { threadId: thread.id },
        });
        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
        if (SINGLE_PROVIDER_UI) {
          currentConversationTabsStore().getState().open({ kind: "server", threadRef }, newTab);
        }
      }
      await navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(threadRef),
      });
    });
  }

  function archive() {
    if (busy) return Promise.resolve(false);
    return perform("Could not archive agent", async () => {
      const result = await updateProject({
        environmentId: project.environmentId,
        input: {
          projectId: project.id,
          agentProfile: { ...project.agentProfile!, archived: true },
        },
      });
      if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    });
  }

  return { pending, openConversation, archive };
}
