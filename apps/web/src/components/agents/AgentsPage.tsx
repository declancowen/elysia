import { T } from "gt-react";
import { scopedProjectKey } from "@elysiatools/client-runtime/environment";
import { useEffect, useRef } from "react";
import { type ScopedProjectRef } from "@elysiatools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useAllEnvironmentProjectSnapshotsReady } from "../../state/entities";
import { useAgentActions } from "./useAgentActions";
import { useAgentConversationPreviews } from "./useAgentConversationPreviews";
import { type AgentRosterEntry, useAgents } from "./useAgents";
import { isElectron } from "../../env";
import { useEscapeToGoBack } from "../../hooks/useNavigateBack";
import { BubblesIcon, ChannelIcon } from "../../icons";
import { Button } from "../ui/button";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription, EmptyMedia } from "../ui/empty";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { AgentGroupDialog } from "./AgentGroupDialog";
import {
  closeAgentDialog,
  openAgentDialog,
  openChannelDialog,
  useAgentDialogStore,
} from "./agentDialogStore";

export function AgentsPage({ editingGroupRef }: { editingGroupRef?: ScopedProjectRef }) {
  useEscapeToGoBack();
  const agents = useAgents();
  const hasAgents = agents.some(({ project }) => !project.agentProfile!.archived);
  const ready = useAllEnvironmentProjectSnapshotsReady();
  const { previews, loading } = useAgentConversationPreviews(agents);
  const recent = agents
    .filter(({ project, thread }) => !project.agentProfile!.archived && thread)
    .toSorted((left, right) =>
      (
        previews.get(
          scopedProjectKey({
            environmentId: right.project.environmentId,
            projectId: right.project.id,
          }),
        )?.updatedAt ?? right.thread!.updatedAt
      ).localeCompare(
        previews.get(
          scopedProjectKey({
            environmentId: left.project.environmentId,
            projectId: left.project.id,
          }),
        )?.updatedAt ?? left.thread!.updatedAt,
      ),
    )[0];
  const navigate = useNavigate();
  const returnHref = useAgentDialogStore((state) => state.returnHref);
  const editingGroup = editingGroupRef
    ? agents.find(
        ({ project }) =>
          project.id === editingGroupRef.projectId &&
          project.environmentId === editingGroupRef.environmentId,
      )
    : undefined;
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      {!editingGroupRef && ready && !loading && recent ? (
        <OpenRecentConversation agent={recent} />
      ) : null}
      <WorkspacePageHeader electron={isElectron} />
      {ready && !hasAgents && !editingGroupRef ? (
        <Empty>
          <EmptyMedia variant="illustration">
            <BubblesIcon aria-hidden />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>
              <T>No agents or channels</T>
            </EmptyTitle>
            <EmptyDescription>
              <T>Create an agent or channel to start a conversation.</T>
            </EmptyDescription>
          </EmptyHeader>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" onClick={() => openAgentDialog()}>
              <BubblesIcon />
              <T>Create agent</T>
            </Button>
            <Button size="sm" variant="outline" onClick={() => openChannelDialog()}>
              <ChannelIcon />
              <T>Create channel</T>
            </Button>
          </div>
        </Empty>
      ) : (
        <WorkspacePageContainer width="expanded">
          <h1 className="text-xl font-medium">
            <T>Agents</T>
          </h1>
          <p className="text-sm text-muted-foreground">
            <T>Choose an agent or channel from the sidebar.</T>
          </p>
        </WorkspacePageContainer>
      )}
      {editingGroup ? (
        <AgentGroupDialog
          key={`${editingGroup.project.environmentId}:${editingGroup.project.id}`}
          agents={agents}
          existing={editingGroup}
          onClose={() => {
            closeAgentDialog();
            void navigate({ href: returnHref ?? "/agents" });
          }}
        />
      ) : null}
    </SidebarInset>
  );
}

function OpenRecentConversation({ agent }: { agent: AgentRosterEntry }) {
  const { openConversation } = useAgentActions(agent);
  const opened = useRef(false);
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Apply the recent-conversation route redirect after the router commits this landing page.
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    void openConversation();
  }, [openConversation]);
  return null;
}
