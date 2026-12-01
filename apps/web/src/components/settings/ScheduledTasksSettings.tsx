import { T, useGT, msg, useLocale, useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { WebhookDeliveriesDialog } from "./ScheduledTaskWebhook";
import { scheduledTabKey, type ScheduledTabTarget } from "../../scheduledTabsStore";
import { useConversationTabsStore, type ConversationTab } from "../../conversationTabsStore";
import { ConversationTabs } from "../chat/ConversationTabs";
import { useConversationTabNavigation } from "../../hooks/useConversationTabNavigation";
import { useConversationRowClick } from "../../hooks/useConversationRowClick";
import { connectionStatusTitle } from "@elysiatools/client-runtime/connection";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import {
  Clock3Icon,
  InboxIcon,
  MoreHorizontalIcon,
  Edit03Icon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
  SquareArrowOutUpRightIcon,
} from "~/icons";
import { useEffect, useRef, useState } from "react";
import {
  type EnvironmentId,
  type ScheduledTask,
  type ScheduledTaskId,
  SINGLE_PROVIDER_UI,
  resolveEnvironmentMachineKind,
  type ThreadId,
  scheduledTaskThreadMode,
  AuthOrchestrationOperateScope,
} from "@elysiatools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@elysiatools/client-runtime/state/runtime";
import { formatRelativeTime } from "../../timestampFormat";
import { type EnvironmentPresentation } from "../../state/environments";

import { m, type MessageResolver } from "../../i18n/messages";
import { useClientSettings } from "../../hooks/useSettings";

import { requestConfirmDialog } from "../../confirmDialog";

import { Link } from "@tanstack/react-router";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useQuietThreadShell } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { scopeThreadRef } from "@elysiatools/client-runtime/environment";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";

import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ConnectionStatusDot, connectionPhaseDotClassName } from "../ConnectionStatusDot";

import { readEnvironmentScope } from "~/state/session";
import { useSettingsScope } from "./SettingsScopeContext";
import { matchesScheduledTaskScope, scheduleLabel } from "./scheduledTasksSettings.logic";
import { WorkspaceSidebarContent } from "../sidebar/WorkspaceSidebarContent";
import { SettingsScopeSentence } from "./SettingsScopeSentence";
import { CollectionSidebarHeader } from "../sidebar/CollectionSidebarHeader";
import { SidebarContent, SidebarGroup, useSidebar } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { cn } from "../../lib/utils";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { EnvironmentRow, environmentTransportLabel } from "./EnvironmentRow";
import { SettingsGroup } from "./SettingsGroup";
import { settingsScopeEnvironmentLabel, settingsScopeEnvironmentLabels } from "./settingsScopeAxis";

import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuSeparator } from "../ui/menu";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription, EmptyMedia } from "../ui/empty";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";

import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { ScheduledTaskEditor } from "./ScheduledTaskEditor";

import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

// Thread ids are trimmed, so the leading space keeps this from matching one.

const SCOPE_SUMMARY_TEMPLATES: Record<string, string> = {
  "Not connected:": msg("Not connected: {environments}"),
  "Loading scheduled tasks on": msg("Loading scheduled tasks on {environments}"),
  "Could not load scheduled tasks:": msg("Could not load scheduled tasks: {environments}"),
  "No tasks on": msg("No tasks on {environments}"),
};

/** formatRelativeTime handles only the past; upcoming runs need future labels. */
function relativeLabel(value: string | null, nowMs: number, resolve: MessageResolver = m): string {
  if (!value) return resolve(msg("Not scheduled"));
  const diffMs = new Date(value).getTime() - nowMs;
  if (diffMs <= 0) {
    const relative = formatRelativeTime(value, nowMs, resolve);
    if (!relative) return resolve(msg("Not scheduled"));
    return relative.label;
  }
  const minutes = Math.ceil(diffMs / 60_000);
  if (minutes < 2) return resolve(msg("in under a minute"));
  if (minutes < 60) return resolve(msg("in {minutes}m", { minutes }));
  const hours = Math.round(minutes / 60);
  if (hours < 24) return resolve(msg("in {hours}h", { hours }));
  return resolve(msg("in {days}d", { days: Math.round(hours / 24) }));
}

// The clock is the label's own minute tick: the React Compiler caches a
// `Date.now()` read in render on the timestamp alone.
export function ScheduledRelativeLabel(props: { value: string | null }) {
  const messages = useMessages();
  const nowMinute = useNowMinute();
  return relativeLabel(props.value, Date.parse(`${nowMinute}:00.000Z`), messages);
}

const RUN_STATUS_LABELS: Record<ScheduledTask["lastRunStatus"], string> = {
  never: msg("Never run"),
  running: msg("Running", { $context: "scheduled task run status" }),
  succeeded: msg("Succeeded"),
  failed: msg("Failed", { $context: "scheduled task run status" }),
};

function statusVariant(status: ScheduledTask["lastRunStatus"]) {
  if (status === "failed") return "error";
  if (status === "succeeded" || status === "running") return "info";
  return "outline";
}

const scheduledTaskCreatePermissionsAtom = environmentAtomList(
  "web-scheduled-task-create-permissions",
  (environmentId) => serverEnvironment.upsertScheduledTask.permissionAtom(environmentId),
);

function useScheduledTaskCreationEnvironment(
  connectedEnvironments: ReadonlyArray<EnvironmentPresentation>,
  defaultEnvironment: EnvironmentPresentation | undefined | null,
) {
  const createPermissions = useAtomValue(
    scheduledTaskCreatePermissionsAtom(
      environmentIdsKey(connectedEnvironments.map((entry) => entry.environmentId)),
    ),
  );
  const permittedEnvironments = connectedEnvironments.filter(
    (_entry, index) => createPermissions[index],
  );
  return (
    permittedEnvironments.find(
      (entry) => entry.environmentId === defaultEnvironment?.environmentId,
    ) ?? permittedEnvironments[0]
  );
}

type ScheduledTasksTarget = {
  readonly environmentId?: EnvironmentId | undefined;
  readonly taskId?: ScheduledTaskId | undefined;
};

export function ScheduledTasksSettings(target: ScheduledTasksTarget) {
  return SINGLE_PROVIDER_UI ? (
    <ScheduledTasksWorkspace {...target} />
  ) : (
    <LegacyScheduledTasksSettings {...target} />
  );
}

function LegacyScheduledTasksSettings(target: ScheduledTasksTarget) {
  const gt = useGT();
  const { scope, environments, connectedEnvironments, environment } = useSettingsScope();
  const [editor, setEditor] = useState<{
    environmentId: EnvironmentId;
    task: ScheduledTask | null;
  } | null>(null);
  const openForEdit = (environmentId: EnvironmentId, task: ScheduledTask) => {
    setEditor({ environmentId, task });
  };
  const defaultEnvironment = environment ?? connectedEnvironments[0];
  const linkedEnvironmentId = target.environmentId ?? defaultEnvironment?.environmentId;
  const linkedEnvironmentConnected = environments.some(
    (entry) =>
      entry.environmentId === linkedEnvironmentId &&
      entry.connection.phase === "connected" &&
      entry.serverConfig !== null,
  );
  const linkedTasksQuery = useEnvironmentQuery(
    target.taskId !== undefined && linkedEnvironmentId !== undefined && linkedEnvironmentConnected
      ? serverEnvironment.scheduledTasksLive({ environmentId: linkedEnvironmentId, input: {} })
      : null,
  );
  const linkedTask = linkedTasksQuery.data?.tasks.find(
    (task) =>
      task.id === target.taskId &&
      linkedEnvironmentId !== undefined &&
      matchesScheduledTaskScope(scope, linkedEnvironmentId, task.projectId),
  );
  const [openedLinkTaskId, setOpenedLinkTaskId] = useState<ScheduledTaskId | undefined>();
  if (target.taskId === undefined && openedLinkTaskId !== undefined) setOpenedLinkTaskId(undefined);
  if (linkedTask && linkedEnvironmentId !== undefined && openedLinkTaskId !== target.taskId) {
    setOpenedLinkTaskId(target.taskId);
    if (editor === null) setEditor({ environmentId: linkedEnvironmentId, task: linkedTask });
  }
  const creationEnvironment = useScheduledTaskCreationEnvironment(
    connectedEnvironments,
    defaultEnvironment,
  );
  return (
    <SettingsPageContainer>
      <SettingsSection
        title={gt("Scheduled")}
        variant="plain"
        headerAction={
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={!creationEnvironment}
            onClick={() =>
              creationEnvironment &&
              setEditor({ environmentId: creationEnvironment.environmentId, task: null })
            }
          >
            <PlusIcon className="size-3" />
            <T>New task</T>
          </Button>
        }
      >
        {scope.kind === "unavailable" ? (
          <SettingsSection title={gt("Unavailable selection")}>
            <SettingsRow title={scope.message} />
          </SettingsSection>
        ) : environments.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Clock3Icon />
              </EmptyMedia>
              <EmptyTitle>
                <T>No environments available</T>
              </EmptyTitle>
              <EmptyDescription>
                <T>Connect an environment to manage scheduled tasks.</T>
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : environments.length > 1 ? (
          <ScheduledTaskEnvironmentList
            key={`${target.environmentId ?? defaultEnvironment?.environmentId}:${target.taskId ?? ""}`}
            environmentId={target.environmentId ?? defaultEnvironment?.environmentId}
            taskId={target.taskId}
            onEdit={openForEdit}
          />
        ) : (
          <div className="space-y-8">
            {environments.map((entry) => (
              <ScheduledTaskEnvironmentSection
                key={`${entry.environmentId}:${target.taskId ?? ""}`}
                environment={entry}
                showEnvironmentHeading={environments.length > 1}
                taskId={
                  (target.environmentId ?? defaultEnvironment?.environmentId) ===
                  entry.environmentId
                    ? target.taskId
                    : undefined
                }
                onEdit={openForEdit}
              />
            ))}
          </div>
        )}
      </SettingsSection>
      {editor ? (
        <ScheduledTaskEditor
          key={`${editor.environmentId}:${editor.task?.id ?? "new"}`}
          initialEnvironmentId={editor.environmentId}
          task={editor.task}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </SettingsPageContainer>
  );
}

function ScheduledTasksWorkspace(target: ScheduledTasksTarget) {
  const gt = useGT();
  const [search, setSearch] = useState("");
  const { scope, environments, connectedEnvironments, environment } = useSettingsScope();
  const { isMobile, setOpenMobile, setOpen } = useSidebar();
  const desktopHeader = useMediaQuery("(min-width: 768px)");
  const navigateTab = useConversationTabNavigation();
  const state = useConversationTabsStore();
  const tabs = state.tabs.filter(
    (
      tab,
    ): tab is ConversationTab & {
      target: Extract<ConversationTab["target"], { kind: "scheduled" }>;
    } => tab.target.kind === "scheduled",
  );
  const { activeId, close } = state;
  const open = (selection: ScheduledTabTarget, newTab = false) => {
    const store = useConversationTabsStore.getState();
    const active = store.tabs.find((tab) => tab.id === store.activeId);
    store.open({ kind: "scheduled", selection }, newTab || active?.target.kind !== "scheduled");
  };
  const retarget = (previous: ScheduledTabTarget, selection: ScheduledTabTarget) =>
    state.retarget({ kind: "scheduled", selection: previous }, { kind: "scheduled", selection });
  const activeTab = tabs.find((tab) => tab.id === activeId);
  const editor = activeTab?.target.selection.kind === "task" ? activeTab.target.selection : null;
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Registers the scheduled route in the shared conversation-tab store when it has no active scheduled tab.
  useEffect(() => {
    const store = useConversationTabsStore.getState();
    if (store.tabs.find((tab) => tab.id === store.activeId)?.target.kind === "scheduled") return;
    const existing = store.tabs.toReversed().find((tab) => tab.target.kind === "scheduled");
    if (existing) store.activate(existing.id);
    else open({ kind: "empty" });
  }, [open]);
  const defaultEnvironment = environment ?? connectedEnvironments[0];
  const creationEnvironment = useScheduledTaskCreationEnvironment(
    connectedEnvironments,
    defaultEnvironment,
  );
  const linkedEnvironment = environments.find(
    (entry) => entry.environmentId === (target.environmentId ?? defaultEnvironment?.environmentId),
  );
  const linkedTasks = useEnvironmentQuery(
    target.taskId &&
      linkedEnvironment?.connection.phase === "connected" &&
      linkedEnvironment.serverConfig
      ? serverEnvironment.scheduledTasksLive({
          environmentId: linkedEnvironment.environmentId,
          input: {},
        })
      : null,
  );
  const linkedTask = linkedTasks.data?.tasks.find(
    (task) =>
      task.id === target.taskId &&
      linkedEnvironment &&
      matchesScheduledTaskScope(scope, linkedEnvironment.environmentId, task.projectId),
  );
  const openedLink = useRef<string | null>(null);
  const openForEdit = (environmentId: EnvironmentId, task: ScheduledTask, newTab = false) => {
    open({ kind: "task", environmentId, task }, newTab);
    if (isMobile) setOpenMobile(false);
  };
  const createTask = () => {
    if (!creationEnvironment) return;
    open({ kind: "task", environmentId: creationEnvironment.environmentId, task: null });
    if (isMobile) setOpenMobile(false);
  };
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Opens a requested scheduled-task deep link once its remote record arrives.
  useEffect(() => {
    if (
      linkedTask &&
      linkedEnvironment &&
      openedLink.current !== `${linkedEnvironment.environmentId}:${linkedTask.id}`
    ) {
      openedLink.current = `${linkedEnvironment.environmentId}:${linkedTask.id}`;
      if (editor === null) openForEdit(linkedEnvironment.environmentId, linkedTask);
    }
  }, [linkedTask, linkedEnvironment, openForEdit, editor]);
  return (
    <>
      <WorkspaceSidebarContent>
        <CollectionSidebarHeader
          title={gt("Scheduled")}
          query={search}
          onQueryChange={setSearch}
          actions={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={gt("Create scheduled task")}
              disabled={!creationEnvironment}
              onClick={createTask}
            >
              <PlusIcon />
            </Button>
          }
        />
        <SidebarContent
          fixedHeader={
            <SidebarGroup>
              <SettingsScopeSentence compact />
            </SidebarGroup>
          }
        >
          {scope.kind === "unavailable" ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              <T>Choose another project or agent to view its tasks.</T>
            </p>
          ) : environments.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              <T>Reconnect Elysia to view scheduled tasks.</T>
            </p>
          ) : (
            environments.map((entry) => (
              <ScheduledTaskEnvironmentSection
                key={`${entry.environmentId}:${target.taskId ?? ""}`}
                environment={entry}
                showEnvironmentHeading={false}
                taskId={
                  (target.environmentId ?? defaultEnvironment?.environmentId) ===
                  entry.environmentId
                    ? target.taskId
                    : undefined
                }
                onEdit={openForEdit}
                onEditInNewTab={(environmentId, task) => openForEdit(environmentId, task, true)}
                compact
                search={search}
                selectedTaskId={
                  editor?.environmentId === entry.environmentId ? editor.task?.id : undefined
                }
              />
            ))
          )}
        </SidebarContent>
      </WorkspaceSidebarContent>
      {!desktopHeader && (
        <WorkspacePageHeader>
          <ConversationTabs />
        </WorkspacePageHeader>
      )}
      {tabs.map((tab) => (
        <div
          key={`${tab.id}:${scheduledTabKey(tab.target.selection)}`}
          className={cn("min-h-0 flex-1 flex-col", tab.id === activeId ? "flex" : "hidden")}
        >
          {tab.target.selection.kind === "task" ? (
            <ScheduledTaskEditor
              initialEnvironmentId={tab.target.selection.environmentId}
              task={tab.target.selection.task}
              onSaved={(environmentId, task) =>
                retarget(tab.target.selection, { kind: "task", environmentId, task })
              }
              onClose={() => {
                if (state.tabs[0]?.id === tab.id) retarget(tab.target.selection, { kind: "empty" });
                else {
                  const next = close(tab.id);
                  if (next) void navigateTab(next);
                }
              }}
              inline
            />
          ) : (
            <Empty>
              <EmptyMedia variant="illustration">
                <Clock3Icon aria-hidden />
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>
                  {target.taskId && linkedTasks.data && !linkedTask
                    ? gt("Task unavailable")
                    : gt("Choose a scheduled task")}
                </EmptyTitle>
                <EmptyDescription>
                  <T>Select a task from the sidebar to edit it, or create a new task.</T>
                </EmptyDescription>
              </EmptyHeader>
              <Button
                variant="outline"
                size="sm"
                onClick={() => (isMobile ? setOpenMobile(true) : setOpen(true))}
              >
                <T>Show tasks</T>
              </Button>
            </Empty>
          )}
        </div>
      ))}
    </>
  );
}

const scheduledTasksListAtom = environmentAtomList("web-scheduled-tasks-list", (environmentId) =>
  serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
);

function ScheduledTaskEnvironmentList({
  environmentId,
  taskId,
  onEdit,
}: {
  readonly environmentId: EnvironmentId | undefined;
  readonly taskId: ScheduledTaskId | undefined;
  readonly onEdit: (environmentId: EnvironmentId, task: ScheduledTask) => void;
}) {
  const messages = useMessages();
  const gt = useGT();
  const { scope, environments } = useSettingsScope();
  const connectedIds = environments.flatMap((environment) =>
    environment.connection.phase === "connected" && environment.serverConfig !== null
      ? [environment.environmentId]
      : [],
  );
  const queries = useAtomValue(scheduledTasksListAtom(environmentIdsKey(connectedIds)));
  const states = environments.map((environment) => {
    const index = connectedIds.indexOf(environment.environmentId);
    const query = index < 0 ? null : queries[index]!;
    const data = query === null ? null : Option.getOrNull(AsyncResult.value(query));
    return {
      environment,
      connected: index >= 0,
      timeZone: data?.timeZone,
      tasks: data?.tasks.filter((task) =>
        matchesScheduledTaskScope(scope, environment.environmentId, task.projectId),
      ),
      error: query?._tag === "Failure" ? formatEnvironmentQueryError(query.cause, messages) : null,
    };
  });
  const linkedState = states.find((state) => state.environment.environmentId === environmentId);
  const linkedTask = linkedState?.tasks?.find((task) => task.id === taskId);
  const loaded = states.filter((state) => state.connected && state.error === null && state.tasks);
  const populated = loaded.filter((state) => state.tasks && state.tasks.length > 0);
  const loading = states.some((state) => state.connected && state.error === null && !state.tasks);
  // Until one machine has tasks to show, rows stand in for the list instead of a status line.
  const placeholder = loading && populated.length === 0;
  const summaries: Record<string, string[]> = {
    "Not connected:": [],
    "Loading scheduled tasks on": [],
    "Could not load scheduled tasks:": [],
    "No tasks on": [],
  };
  for (const { environment, connected, tasks, error } of states) {
    const label = settingsScopeEnvironmentLabel(environment, environments);
    if (!connected) {
      summaries["Not connected:"]!.push(
        `${label} (${connectionStatusTitle(environment.connection, messages)})`,
      );
    } else if (error !== null) {
      summaries["Could not load scheduled tasks:"]!.push(`${label}: ${error}`);
    } else if (!tasks) {
      if (!placeholder) summaries["Loading scheduled tasks on"]!.push(label);
    } else if (tasks.length === 0 && populated.length > 0) {
      summaries["No tasks on"]!.push(label);
    }
  }

  return (
    <SettingsGroup>
      {populated.map(({ environment, tasks, timeZone }) => {
        const { primary, secondary } = settingsScopeEnvironmentLabels(environment, environments);
        const transport = environmentTransportLabel(environment);
        return (
          <div key={environment.environmentId} className="divide-y divide-border/50">
            <EnvironmentRow
              kind={resolveEnvironmentMachineKind(environment.serverConfig)}
              label={primary}
              subtitle={
                <>
                  {secondary && secondary !== transport ? (
                    <span className="block truncate">{secondary}</span>
                  ) : null}
                  <span className="block truncate">{transport}</span>
                </>
              }
            >
              <ConnectionStatusDot
                dotClassName={connectionPhaseDotClassName(environment.connection.phase)}
                tooltipText={connectionStatusTitle(environment.connection, messages)}
              />
              <span className="text-xs text-muted-foreground">
                {connectionStatusTitle(environment.connection, messages)}
              </span>
            </EnvironmentRow>
            {tasks?.map((task) => (
              <ScheduledTaskRow
                key={task.id}
                environmentId={environment.environmentId}
                task={task}
                timeZone={timeZone}
                onEdit={() => onEdit(environment.environmentId, task)}
              />
            ))}
          </div>
        );
      })}
      {taskId && linkedState?.tasks && linkedState.error === null && !linkedTask ? (
        <SettingsRow
          title={gt("Task unavailable")}
          description={gt(
            "This task was deleted or belongs to a different project. Check your project filter.",
          )}
          role="status"
        />
      ) : null}
      {placeholder ? <ScheduledTaskRowsSkeleton /> : null}
      {populated.length === 0 && loaded.length > 0 && !loading ? (
        <SettingsRow
          title={gt("No scheduled tasks")}
          description={gt("No tasks match this environment and project selection.")}
        />
      ) : null}
      {Object.entries(summaries).map(([label, entries]) => {
        if (entries.length === 0) return null;
        const summary = messages(SCOPE_SUMMARY_TEMPLATES[label] ?? label, {
          environments: entries.join(", "),
        });
        return (
          <SharedTooltipTrigger
            key={label}
            render={
              <p
                className="truncate px-3 py-2.5 text-xs text-muted-foreground sm:px-4"
                role="status"
              />
            }
            label={summary}
          >
            {summary}
          </SharedTooltipTrigger>
        );
      })}
    </SettingsGroup>
  );
}

export function ScheduledTaskEnvironmentSection({
  environment,
  showEnvironmentHeading,
  taskId,
  onEdit,
  onEditInNewTab,
  compact = false,
  selectedTaskId,
  search = "",
}: {
  readonly onEditInNewTab?:
    | ((environmentId: EnvironmentId, task: ScheduledTask) => void)
    | undefined;
  readonly compact?: boolean;
  readonly search?: string;
  readonly selectedTaskId?: ScheduledTaskId | undefined;
  readonly environment: EnvironmentPresentation;
  readonly showEnvironmentHeading: boolean;
  readonly taskId?: ScheduledTaskId | undefined;
  readonly onEdit: (environmentId: EnvironmentId, task: ScheduledTask) => void;
}) {
  const gt = useGT();
  const { scope } = useSettingsScope();
  const connected =
    environment.connection.phase === "connected" && environment.serverConfig !== null;
  const tasksQuery = useEnvironmentQuery(
    connected
      ? serverEnvironment.scheduledTasksLive({
          environmentId: environment.environmentId,
          input: {},
        })
      : null,
    useMessages(),
  );
  const tasks = tasksQuery.data?.tasks.filter(
    (task) =>
      matchesScheduledTaskScope(scope, environment.environmentId, task.projectId) &&
      task.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const linkedTask = tasksQuery.data?.tasks.find((task) => task.id === taskId);
  const rows = (
    <>
      {!connected ? (
        compact ? (
          <p className="px-3 py-2 text-sm text-muted-foreground">
            <T>Reconnect Elysia to view its tasks.</T>
          </p>
        ) : (
          <SettingsRow
            title={gt("Environment disconnected")}
            description={gt("Reconnect {label} to view its scheduled tasks.", {
              label: environment.label,
            })}
          />
        )
      ) : tasksQuery.error ? (
        compact ? (
          <p role="status" className="px-3 py-2 text-sm text-destructive">
            {tasksQuery.error}
          </p>
        ) : (
          <SettingsRow
            title={gt("Could not load scheduled tasks")}
            description={tasksQuery.error}
          />
        )
      ) : !tasks ? (
        compact ? (
          <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
            <T>Loading scheduled tasks…</T>
          </p>
        ) : (
          <SettingsRow title={gt("Loading scheduled tasks…")} role="status" />
        )
      ) : (
        <>
          {taskId && !linkedTask ? (
            compact ? (
              <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
                <T>This task no longer exists or is outside this selection.</T>
              </p>
            ) : (
              <SettingsRow
                title={gt("Task unavailable")}
                description={gt(
                  "This task no longer exists or is outside the selected project scope.",
                )}
                role="status"
              />
            )
          ) : null}
          {tasks.length === 0 ? (
            compact ? (
              <p className="px-2.5 py-2 text-sm text-muted-foreground">
                <T>No scheduled tasks</T>
              </p>
            ) : (
              <SettingsRow
                title={gt("No scheduled tasks")}
                description={gt("No tasks match this environment and project selection.")}
              />
            )
          ) : (
            tasks.map((task) => (
              <ScheduledTaskRow
                key={task.id}
                environmentId={environment.environmentId}
                task={task}
                timeZone={tasksQuery.data?.timeZone}
                onEdit={() => onEdit(environment.environmentId, task)}
                onEditInNewTab={
                  onEditInNewTab ? () => onEditInNewTab(environment.environmentId, task) : undefined
                }
                compact={compact}
                selected={task.id === selectedTaskId}
              />
            ))
          )}
        </>
      )}
    </>
  );
  return compact ? (
    <section aria-label={gt("Scheduled tasks")} className="space-y-1 px-2">
      {rows}
    </section>
  ) : (
    <SettingsSection
      title={environment.label}
      hideTitle={!showEnvironmentHeading}
      icon={
        <EnvironmentMachineIcon
          kind={resolveEnvironmentMachineKind(environment.serverConfig)}
          className="size-3.5"
        />
      }
    >
      {rows}
    </SettingsSection>
  );
}

const SKELETON_ROWS = [0, 1] as const;

function ScheduledTaskRowsSkeleton() {
  const gt = useGT();
  return (
    <div
      role="status"
      aria-label={gt("Loading scheduled tasks…")}
      className="divide-y divide-border/50"
    >
      {SKELETON_ROWS.map((row) => (
        <div
          key={row}
          aria-hidden
          className="flex items-center justify-between gap-3 px-3 py-3 sm:px-4"
        >
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton shape="pill" className="h-4 w-40" />
            <Skeleton shape="pill" className="h-3 w-full max-w-sm" />
            <Skeleton shape="pill" className="h-3 w-48" />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Skeleton shape="pill" className="h-5 w-9" />
            <Skeleton className="size-7" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ScheduledTaskRow({
  environmentId,
  task,
  timeZone,
  onEdit,
  onEditInNewTab,
  compact = false,
  selected = false,
}: {
  readonly environmentId: EnvironmentId;
  readonly compact?: boolean;
  readonly selected?: boolean;
  readonly task: ScheduledTask;
  readonly timeZone: string | undefined;
  readonly onEdit: () => void;
  readonly onEditInNewTab?: (() => void) | undefined;
}) {
  const conversationClick = useConversationRowClick(onEdit, onEditInNewTab ?? onEdit);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextPoint, setContextPoint] = useState<{ x: number; y: number } | null>(null);
  const alreadyOpen = useConversationTabsStore((state) =>
    state.isOpen({ kind: "scheduled", selection: { kind: "task", environmentId, task } }),
  );
  const canOperate = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(environmentId),
  );
  const messages = useMessages();
  const locale = useLocale();
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [deliveriesOpen, setDeliveriesOpen] = useState(false);
  const isWebhook = task.schedule.type === "webhook";
  const lastRunLabel = task.lastRunStatus === "succeeded" ? "Dispatched" : task.lastRunStatus;
  const toggle = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "scheduled task enabled",
  });
  const run = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "scheduled task run now",
  });
  const remove = useAtomCommand(serverEnvironment.deleteScheduledTask, {
    label: "scheduled task delete",
  });
  const act = async (action: "toggle" | "run" | "delete") => {
    if (busy || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
    if (action === "delete") {
      const message = `${gt('Delete "{title}"?', { title: task.title })}\n${gt("This cannot be undone.")}`;
      const confirmed =
        (await requestConfirmDialog(message, { variant: "destructive" })) ??
        window.confirm(message);
      if (!confirmed) return;
    }
    setBusy(true);
    const result =
      action === "toggle"
        ? await toggle({ environmentId, input: { id: task.id, enabled: !task.enabled } })
        : action === "run"
          ? await run({ environmentId, input: { id: task.id } })
          : await remove({ environmentId, input: { id: task.id } });
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not update scheduled task"),
          description: String(squashAtomCommandFailure(result)),
        }),
      );
    }
  };
  const controls = (
    <>
      <div className="flex items-center gap-2">
        {!compact && (
          <Switch
            checked={task.enabled}
            disabled={busy || !canOperate}
            aria-label={gt("Enable {title}", { title: task.title })}
            onCheckedChange={() => void act("toggle")}
          />
        )}
        <Menu
          open={menuOpen}
          onOpenChange={(value) => {
            setMenuOpen(value);
            if (!value) setContextPoint(null);
          }}
        >
          <MenuTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={busy || !canOperate}
                aria-label={gt("Actions for {title}", { title: task.title })}
              />
            }
          >
            <MoreHorizontalIcon className="size-4" />
          </MenuTrigger>
          <MenuPopup
            align={contextPoint ? "start" : "end"}
            anchor={
              contextPoint
                ? {
                    getBoundingClientRect: () => new DOMRect(contextPoint.x, contextPoint.y, 0, 0),
                  }
                : undefined
            }
          >
            {SINGLE_PROVIDER_UI && onEditInNewTab && !alreadyOpen ? (
              <MenuItem onClick={onEditInNewTab}>
                <SquareArrowOutUpRightIcon />
                <T>Open in new tab</T>
              </MenuItem>
            ) : null}
            <MenuItem onClick={onEdit}>
              <Edit03Icon />
              <T>Edit</T>
            </MenuItem>
            {isWebhook ? (
              <MenuItem onClick={() => setDeliveriesOpen(true)}>
                <InboxIcon />
                <T>Deliveries</T>
              </MenuItem>
            ) : (
              <MenuItem onClick={() => void act("run")}>
                <PlayIcon />
                <T>Run now</T>
              </MenuItem>
            )}
            <MenuSeparator />
            <MenuItem variant="destructive" onClick={() => void act("delete")}>
              <Trash2Icon />
              <T context="verb, delete the scheduled task">Delete</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
      {deliveriesOpen ? (
        <WebhookDeliveriesDialog
          environmentId={environmentId}
          task={task}
          onClose={() => setDeliveriesOpen(false)}
        />
      ) : null}
    </>
  );
  if (compact)
    return (
      <div
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (busy || !canOperate) return;
          setContextPoint({ x: event.clientX, y: event.clientY });
          setMenuOpen(true);
        }}
        className={cn(
          "flex min-w-0 items-center gap-1 rounded-xl px-2.5 py-1 hover:bg-sidebar-row-hover",
          selected && "bg-sidebar-row-active hover:bg-sidebar-row-active",
        )}
      >
        <button
          type="button"
          aria-label={gt("Edit {title}", { title: task.title })}
          aria-current={selected ? "true" : undefined}
          {...conversationClick}
          className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="truncate text-sm font-medium">{task.title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {task.enabled ? scheduleLabel(task.schedule, "locale") : gt("Paused")}
          </span>
          {task.lastRunStatus !== "never" ? (
            <span
              className={cn(
                "text-xs text-muted-foreground",
                task.lastRunStatus === "failed" && "text-destructive",
              )}
            >
              {task.lastRunError ?? lastRunLabel}
            </span>
          ) : null}
        </button>
        {controls}
      </div>
    );
  return (
    <SettingsRow
      title={task.title}
      description={<span className="line-clamp-2">{task.prompt}</span>}
      status={
        <div className="flex flex-wrap items-center gap-2">
          <span>
            {scheduleLabel(
              task.schedule,
              timestampFormat,
              timeZone,
              task.nextRunAt,
              messages,
              locale,
            )}{" "}
            ·{" "}
            {task.blockedByPolicy !== undefined ? (
              task.blockedByPolicy
            ) : !task.enabled ? (
              gt("Paused")
            ) : isWebhook ? (
              gt("Listening")
            ) : task.nextRunAt ? (
              <T>
                Next run <ScheduledRelativeLabel value={task.nextRunAt} />
              </T>
            ) : (
              gt("Not scheduled")
            )}
          </span>
          {task.lastRunStatus !== "never" ? (
            <Badge variant={statusVariant(task.lastRunStatus)}>
              {messages(RUN_STATUS_LABELS[task.lastRunStatus])}
            </Badge>
          ) : null}
          {task.threadId !== null && scheduledTaskThreadMode(task) !== "new_thread" ? (
            <ScheduledTaskThreadLink environmentId={environmentId} threadId={task.threadId} />
          ) : null}
          {task.lastRunError ? <span className="text-destructive">{task.lastRunError}</span> : null}
        </div>
      }
      control={controls}
    />
  );
}

function ScheduledTaskThreadLink({
  environmentId,
  threadId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const ref = scopeThreadRef(environmentId, threadId);
  const title = useQuietThreadShell(ref)?.title.trim();
  return (
    <Link
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(ref)}
      className="max-w-64 truncate underline underline-offset-2 hover:text-foreground"
    >
      {title || gt("Open thread")}
    </Link>
  );
}
