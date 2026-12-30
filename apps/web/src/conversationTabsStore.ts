import { scopedThreadKey } from "@elysiatools/client-runtime/environment";
import { type ThreadRouteTarget } from "./threadRoutes";
import { type PullRequestRowTarget } from "./components/pullRequest/PullRequestRow";
import { type EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { type PageId } from "@elysiatools/contracts/page";
import { type WorkTaskId } from "@elysiatools/contracts/workTask";
import { scheduledTabKey, type ScheduledTabTarget } from "./scheduledTabsStore";
import { type SettingsPath } from "./components/settings/settingsSearch";
import { type SettingsScopeSearch } from "./components/settings/settingsScope";
import { createPaneTabsStore } from "./paneTabsStore";

export type WorkspaceItemTabTarget =
  | { kind: "agent-create"; channel?: boolean }
  | { kind: "page"; environmentId: EnvironmentId; id: PageId | null; title: string }
  | { kind: "task"; environmentId: EnvironmentId; id: WorkTaskId | null; title: string };

export type SurfaceTabTarget = {
  kind: "surface";
  path: SettingsPath | "/projects" | "/usage" | "/agents" | "/integrations/mcp";
  title: string;
  search?: SettingsScopeSearch;
};

export type ConversationTabTarget =
  | SurfaceTabTarget
  | { kind: "scheduled"; selection: ScheduledTabTarget }
  | WorkspaceItemTabTarget
  | ThreadRouteTarget
  | ({ kind: "pull-request" } & PullRequestRowTarget);
export interface ConversationTab {
  id: string;
  target: ConversationTabTarget;
}

function targetKey(target: ConversationTabTarget) {
  if (target.kind === "scheduled") return `scheduled:${scheduledTabKey(target.selection)}`;
  if (target.kind === "surface")
    return JSON.stringify([
      target.path,
      target.search?.project,
      target.search?.machine,
      target.search?.checkout,
    ]);
  if (target.kind === "agent-create") return target.channel ? "channel-create" : target.kind;
  if (target.kind === "page" || target.kind === "task") {
    return JSON.stringify([target.kind, target.environmentId, target.id]);
  }
  if (target.kind === "pull-request") {
    return JSON.stringify([
      target.kind,
      target.environmentId,
      target.projectId,
      target.host.toLowerCase(),
      target.repository,
      target.number,
    ]);
  }
  return target.kind === "draft"
    ? `draft:${target.draftId}`
    : `server:${scopedThreadKey(target.threadRef)}`;
}

// Tabs share navigation; each content surface retains its domain owner.
export const useConversationTabsStore = createPaneTabsStore<ConversationTabTarget>(targetKey);
export function currentConversationTabsStore() {
  return useConversationTabsStore;
}
