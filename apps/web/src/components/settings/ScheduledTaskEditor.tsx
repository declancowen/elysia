import { T, useGT, useMessages, msg } from "gt-react";
import { WebhookEndpointField } from "./ScheduledTaskWebhook";
import { DEFAULT_WEBHOOK_PROMPT } from "@elysiatools/client-runtime/scheduled-task-webhook";
import {
  AuthOrchestrationOperateScope,
  MAX_WEBHOOK_DELIVERY_AGE_MINUTES,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
  type ScheduledTaskThreadMode,
  type ScheduledTask,
  type ScheduledTaskId,
  type ScheduledTaskUpsertInput,
  MIN_SCHEDULED_TASK_INTERVAL_MS,
  CONNECTIONS_ENABLED,
  ProviderInstanceId,
  resolveEnvironmentMachineKind,
} from "@elysiatools/contracts";
import { readEnvironmentScope } from "../../state/session";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@elysiatools/client-runtime/environment";
import { type ReactNode, useRef, useState, useId } from "react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@elysiatools/client-runtime/state/runtime";
import { useCodeWorkspace, useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useEnvironment } from "../../state/environments";
import { useProjects, useThreadShell, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { useThreadSearch } from "../../state/queries";
import { threadFamilies } from "../../state/threads";
import { MessageSquareIcon, ChevronDownIcon } from "~/icons";
import { createModelSelection } from "@elysiatools/shared/model";
import { TraitsPicker } from "../chat/TraitsPicker";
import {
  Combobox,
  ComboboxTrigger,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxEmpty,
  ComboboxList,
  ComboboxItem,
} from "../ui/combobox";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { WorktreeBaseBranchPicker } from "../WorktreeBaseBranchPicker";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ScheduledTaskSpace } from "./ScheduledTaskSpace";
import { ScheduledTaskPrompt } from "./ScheduledTaskPrompt";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  WEBHOOK_SIGNATURE_DEFAULTS,
  moveDraftToThread,
  scheduledTaskDestinationThreads,
  unbindDraftFromThread,
  scheduleFromDraft,
  scheduleDraftErrors,
  isScheduledTaskModelAvailable,
  matchesScheduledTaskScope,
  scheduledTaskDefaultModel,
  scheduledTaskWorkspaceStrategy,
  taskToDraft,
  type DraftState,
  type WorkspaceMode,
} from "./scheduledTasksSettings.logic";
import { Label } from "../ui/label";
import { ToggleGroup, Toggle } from "../ui/toggle-group";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Switch } from "../ui/switch";
import { stackedThreadToast, toastManager } from "../ui/toast";

/** JS day-of-week (0 = Sunday) rendered Monday-first, matching how people read a week. */
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const WEEKDAY_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

const WORKSPACE_MODE_LABELS: Record<WorkspaceMode, string> = {
  worktree: "Create a new worktree",
  root: "Use the project checkout",
  existing_worktree: "Use a specific checkout",
};

const EMPTY_DRAFT: DraftState = {
  editingId: null,
  title: "",
  prompt: "",
  enabled: true,
  scheduleMode: "fixed",
  runAt: "",
  savedRunAt: "",
  intervalMinutes: "15",
  timeOfDay: "09:00",
  weekdays: new Set([1, 2, 3, 4, 5]),
  projectId: "",
  threadId: "",
  savedThreadId: "",
  threadMode: "new_thread",
  workspaceMode: "worktree",
  baseRef: "main",
  startFromOrigin: true,
  existingWorktreePath: "",
  modelSelection: null,
  runtimeMode: "full-access",
  interactionMode: "default",
  signatureEnabled: false,
  ...WEBHOOK_SIGNATURE_DEFAULTS,
  signatureSecret: "",
  maxDeliveryAgeMinutes: "",
  replayKey: "",
  coalesceKey: "",
  coalesceWindowSeconds: "",
  filters: [],
  savedFilters: [],
};

/** Labelled field: a caption sitting above its control. */
function Field({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string | undefined;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label className="flex items-baseline justify-between" htmlFor={htmlFor}>
        <span>{label}</span>
        {hint ? (
          <span className="font-normal text-2xs text-muted-foreground/80">{hint}</span>
        ) : null}
      </Label>
      {children}
    </div>
  );
}

const NEW_THREAD_DESTINATION = " new-thread";

const THREAD_MODE_LABELS: Record<ScheduledTaskThreadMode, string> = {
  new_thread: msg("New thread each run"),
  continue: msg("One thread, continuing the conversation"),
  fresh_session: msg("One thread, fresh session each run"),
};

function useScheduledTaskThread(environmentId: EnvironmentId, threadId: ThreadId | null) {
  const ref = threadId === null ? null : scopeThreadRef(environmentId, threadId);
  const shell = useThreadShell(ref);
  // The shell can omit older settled threads; their family read still carries the row.
  const family = useEnvironmentQuery(
    ref !== null && shell === null ? threadFamilies.familyAtom(environmentId, ref.threadId) : null,
  );
  return shell ?? family.data?.threads.find((row) => row.id === threadId) ?? null;
}

function ScheduledTaskDestination({
  environmentId,
  projectId,
  threadId,
  threadMode,
  disabled,
  onSelect,
  onThreadModeChange,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: string;
  readonly threadId: ThreadId | null;
  readonly threadMode: ScheduledTaskThreadMode;
  readonly disabled: boolean;
  readonly onSelect: (thread: { id: ThreadId; projectId: ProjectId } | null) => void;
  /** Absent on servers that predate thread modes. */
  readonly onThreadModeChange: ((mode: ScheduledTaskThreadMode) => void) | undefined;
}) {
  const messages = useMessages();
  const gt = useGT();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = threadId === null ? null : scopeThreadRef(environmentId, threadId);
  const thread = useScheduledTaskThread(environmentId, threadId);
  const currentLabel =
    ref !== null
      ? thread?.title.trim() || gt("Thread {id}", { id: ref.threadId })
      : threadMode === "new_thread"
        ? gt("New thread each run")
        : gt("Started by the first run");
  const shells = useVisibleThreadShells(open);
  // Mounts older settled threads matching the query, which shells may leave out.
  useThreadSearch(open && projectId ? [environmentId] : [], query, {
    titlesOnly: true,
    projectIds: [projectId as ProjectId],
  });
  const threads = scheduledTaskDestinationThreads(shells, {
    environmentId,
    projectId,
    currentThreadId: threadId,
    query,
  });
  const search = query.trim().toLocaleLowerCase();
  const items: ReadonlyArray<string> = [
    ...(search ? [] : [NEW_THREAD_DESTINATION]),
    ...(threadId !== null && currentLabel.toLocaleLowerCase().includes(search) ? [threadId] : []),
    ...threads.map((row) => row.id),
  ];
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };
  const detail =
    threadMode === "new_thread"
      ? gt("Each run starts a new thread with the workspace and model below.")
      : ref === null
        ? threadMode === "continue"
          ? gt(
              "The first run starts a thread with the workspace and model below. Later runs continue that conversation.",
            )
          : gt(
              "The first run starts a thread with the workspace and model below. Later runs post there, each in a fresh session without earlier runs' context.",
            )
        : threadMode === "continue"
          ? gt("Each run continues this conversation, in its workspace and with its current model.")
          : gt("Each run starts a fresh session in this thread, without earlier runs' context.");
  return (
    <Field label={gt("Destination")} htmlFor={`${formId}-scheduled-task-destination`}>
      {onThreadModeChange ? (
        <Select
          value={threadMode}
          onValueChange={(value) => onThreadModeChange(value as ScheduledTaskThreadMode)}
        >
          <SelectTrigger size="sm" id={`${formId}-scheduled-task-destination`}>
            <SelectValue>{messages(THREAD_MODE_LABELS[threadMode])}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {(Object.keys(THREAD_MODE_LABELS) as ScheduledTaskThreadMode[]).map((mode) => (
              <SelectItem key={mode} value={mode}>
                {messages(THREAD_MODE_LABELS[mode])}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      ) : null}
      {!onThreadModeChange || threadMode !== "new_thread" ? (
        <Combobox
          items={items}
          filteredItems={items}
          filter={null}
          autoHighlight
          open={open && !disabled}
          onOpenChange={handleOpenChange}
          value={threadId ?? (threadMode === "new_thread" ? NEW_THREAD_DESTINATION : null)}
          onValueChange={(value) => {
            if (value === NEW_THREAD_DESTINATION) {
              onSelect(null);
              handleOpenChange(false);
              return;
            }
            const picked = threads.find((row) => row.id === value);
            if (picked) onSelect(picked);
            handleOpenChange(false);
          }}
        >
          <ComboboxTrigger
            id={
              onThreadModeChange
                ? `${formId}-scheduled-task-destination-thread`
                : `${formId}-scheduled-task-destination`
            }
            aria-label={onThreadModeChange ? gt("Destination thread") : undefined}
            disabled={disabled}
            render={<Button variant="outline" size="sm" />}
            className="w-full justify-between"
          >
            <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-left">{currentLabel}</span>
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </ComboboxTrigger>
          <ComboboxPopup align="start" side="bottom" className="w-80">
            <ComboboxSearchInput
              aria-label={gt("Search threads")}
              placeholder={gt("Search all threads...")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <ComboboxEmpty>
              <T>No threads found.</T>
            </ComboboxEmpty>
            <ComboboxList scrollAreaClassName="max-h-72">
              {items.map((value, index) => (
                <ComboboxItem key={value} index={index} value={value}>
                  <span className="block truncate">
                    {value === NEW_THREAD_DESTINATION
                      ? gt("New thread each run")
                      : value === threadId
                        ? currentLabel
                        : threads.find((row) => row.id === value)?.title || gt("Untitled thread")}
                  </span>
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxPopup>
        </Combobox>
      ) : null}
      <div className="space-y-1 text-sm">
        <p className="text-muted-foreground">{detail}</p>
        {threadMode !== "new_thread" ? (
          <p className="text-muted-foreground">
            <T>Deleting the thread also deletes this task.</T>
          </p>
        ) : null}
      </div>
    </Field>
  );
}

export function ScheduledTaskEditor({
  initialEnvironmentId,
  task,
  onClose,
  onSaved,
  inline = false,
}: {
  readonly initialEnvironmentId: EnvironmentId;
  readonly task: ScheduledTask | null;
  readonly onClose: () => void;
  readonly onSaved?: ((environmentId: EnvironmentId, task: ScheduledTask) => void) | undefined;
  readonly inline?: boolean;
}) {
  const gt = useGT();
  const formId = useId();
  const { scope, connectedEnvironments } = useSettingsScope();
  const codeWorkspace = useCodeWorkspace();
  const [environmentId, setEnvironmentId] = useState(initialEnvironmentId);
  const environment = useEnvironment(environmentId);
  const connected =
    environment?.connection.phase === "connected" && environment.serverConfig !== null;
  const tasksQuery = useEnvironmentQuery(
    connected ? serverEnvironment.scheduledTasksLive({ environmentId, input: {} }) : null,
  );
  const runAtZone = tasksQuery.data?.timeZone === "Etc/UTC" ? "UTC" : tasksQuery.data?.timeZone;
  const allProjects = useProjects();
  const projects = allProjects.filter(
    (project) =>
      project.environmentId === environmentId &&
      !project.agentProfile?.archived &&
      (inline || matchesScheduledTaskScope(scope, environmentId, project.id)),
  );
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const upsertTask = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    label: "scheduled task upsert",
  });
  const [draft, setDraft] = useState<DraftState>(() =>
    task
      ? taskToDraft(task)
      : {
          ...EMPTY_DRAFT,
          projectId:
            projects.find((project) => matchesScheduledTaskScope(scope, environmentId, project.id))
              ?.id ??
            projects[0]?.id ??
            "",
        },
  );
  const [saving, setSaving] = useState(false);
  const liveTask = task
    ? (tasksQuery.data?.tasks.find((entry) => entry.id === task.id) ?? task)
    : null;
  const canOperate = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(environmentId),
  );
  const submissionPending = useRef(false);
  const editingTaskMissing =
    draft.editingId !== null &&
    tasksQuery.data !== null &&
    !tasksQuery.data.tasks.some((entry) => entry.id === draft.editingId);
  const selectedProjectId =
    draft.projectId ||
    projects.find((project) => matchesScheduledTaskScope(scope, environmentId, project.id))?.id ||
    projects[0]?.id ||
    "";
  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const instanceEntries = providerInstanceEntriesFor(
    providers,
    settings,
    selectedProject?.id ?? null,
  );
  const projectGroups = [
    {
      label: gt("Agents"),
      projects: projects.filter((project) => project.agentProfile && !project.agentProfile.group),
    },
    { label: gt("Channels"), projects: projects.filter((project) => project.agentProfile?.group) },
    { label: gt("Projects"), projects: projects.filter((project) => !project.agentProfile) },
  ];
  const agentProfile = selectedProject?.agentProfile;
  const boundToOrdinaryThread = !agentProfile && draft.threadId !== "";
  const boundThread = useScheduledTaskThread(
    environmentId,
    boundToOrdinaryThread ? (draft.threadId as ThreadId) : null,
  );
  const offersThreadModes =
    environment?.serverConfig?.environment?.capabilities.scheduledTaskThreadModes === true;
  const agentThread = useThreadShell(
    agentProfile?.conversationThreadId
      ? scopeThreadRef(environmentId, agentProfile.conversationThreadId)
      : null,
  );
  const showWorkspaceControls = codeWorkspace && !agentProfile;

  // The real model picker is keyed by a `${instanceId}:${model}` string, which
  // is exactly how the draft stores its selection.
  const firstInstance = instanceEntries[0];
  const preferredSelection = draft.modelSelection ?? agentThread?.modelSelection;
  const unavailableSelection = Boolean(
    preferredSelection && !isScheduledTaskModelAvailable(preferredSelection, instanceEntries),
  );
  const activeSelection =
    preferredSelection && (!agentProfile?.group || !unavailableSelection)
      ? preferredSelection
      : scheduledTaskDefaultModel(settings, selectedProject ?? null, instanceEntries);
  const needsReplacementModel =
    unavailableSelection && !agentProfile?.group && !boundToOrdinaryThread;
  const activeInstanceId =
    activeSelection?.instanceId ?? firstInstance?.instanceId ?? ("" as ProviderInstanceId);
  const activeModel = activeSelection?.model ?? "";
  const shownSelection = boundToOrdinaryThread ? boundThread?.modelSelection : activeSelection;
  const shownInstanceId = shownSelection?.instanceId ?? activeInstanceId;
  const shownModel = boundToOrdinaryThread ? (shownSelection?.model ?? "") : activeModel;
  const activeEntry = instanceEntries.find((entry) => entry.instanceId === activeInstanceId);
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    providers,
    shownInstanceId,
    shownModel,
  );

  const reportFailure = (title: string, error: unknown) => {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: error instanceof Error ? error.message : String(error),
      }),
    );
  };

  const submit = async () => {
    if (
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope) ||
      submissionPending.current ||
      saving ||
      editingTaskMissing ||
      !connected ||
      tasksQuery.data === null
    )
      return;
    const selection = activeSelection;
    if (agentProfile && (agentProfile.archived || !agentThread)) {
      reportFailure(
        gt("Agent chat is unavailable"),
        gt("Open the agent chat before scheduling a task."),
      );
      return;
    }
    if (needsReplacementModel) {
      reportFailure(
        gt("Model unavailable"),
        gt("Choose a model available in the installed provider."),
      );
      return;
    }
    if (
      !draft.title.trim() ||
      !draft.prompt.trim() ||
      !projects.some((project) => project.id === selectedProjectId) ||
      selection === null
    ) {
      reportFailure(
        gt("Scheduled task is incomplete"),
        gt("Add a title, prompt, project, and model."),
      );
      return;
    }
    const scheduleErrors = scheduleDraftErrors(draft);
    if (scheduleErrors.length > 0) {
      for (const error of scheduleErrors) reportFailure(error.title, error.description);
      return;
    }
    const schedule = scheduleFromDraft(draft);
    if (schedule === null) {
      reportFailure(
        gt("Invalid age limit"),
        gt("Enter whole minutes from 1 to {MAX_WEBHOOK_DELIVERY_AGE_MINUTES}, or leave it blank.", {
          MAX_WEBHOOK_DELIVERY_AGE_MINUTES: MAX_WEBHOOK_DELIVERY_AGE_MINUTES,
        }),
      );
      return;
    }
    if (
      schedule.type === "webhook" &&
      schedule.signature &&
      (!schedule.signature.header ||
        (!schedule.signature.secret &&
          !(liveTask?.schedule.type === "webhook" && liveTask.webhook?.hasSecret)))
    ) {
      reportFailure(gt("Signing secret is required"), gt("Enter the signature header and secret."));
      return;
    }

    if (
      schedule.type === "interval" &&
      (!Number.isSafeInteger(schedule.everyMs) || schedule.everyMs < MIN_SCHEDULED_TASK_INTERVAL_MS)
    ) {
      reportFailure(gt("Invalid interval"), gt("Enter an interval of at least one minute."));
      return;
    }
    if (
      showWorkspaceControls &&
      draft.workspaceMode === "existing_worktree" &&
      !draft.existingWorktreePath.trim()
    ) {
      reportFailure(
        gt("Checkout path is required"),
        gt("Enter the path of the checkout to run in."),
      );
      return;
    }
    // Keep the original selection object (with provider options) when the
    // picker still points at the same instance+model.
    const modelSelection =
      draft.modelSelection !== null &&
      draft.modelSelection.instanceId === selection.instanceId &&
      draft.modelSelection.model === selection.model
        ? draft.modelSelection
        : selection;
    const workspaceStrategy = scheduledTaskWorkspaceStrategy(draft, showWorkspaceControls);
    const input: ScheduledTaskUpsertInput = {
      ...(draft.editingId ? { id: draft.editingId as ScheduledTaskId, requireExisting: true } : {}),
      title: draft.title.trim(),
      prompt: draft.prompt.trim(),
      enabled: draft.enabled,
      schedule,
      projectId: selectedProjectId as ProjectId,
      threadId: agentThread?.id ?? (draft.threadId ? (draft.threadId as ThreadId) : null),
      ...(!agentProfile && draft.threadId === "" && draft.savedThreadId !== ""
        ? { unbindThread: true }
        : {}),
      ...(!agentProfile && offersThreadModes ? { threadMode: draft.threadMode } : {}),
      workspaceStrategy,
      modelSelection,
      runtimeMode: agentThread?.runtimeMode ?? draft.runtimeMode,
      interactionMode: agentThread?.interactionMode ?? draft.interactionMode,
      creationSource: "web",
    };
    // Lock before React renders, and keep successful creates locked until the form closes.
    submissionPending.current = true;
    setSaving(true);
    const result = await upsertTask({ environmentId, input });
    setSaving(false);
    if (result._tag === "Failure") {
      submissionPending.current = false;
      if (!isAtomCommandInterrupted(result)) {
        reportFailure(gt("Could not save scheduled task"), squashAtomCommandFailure(result));
      }
      return;
    }
    if (onSaved) {
      setDraft(taskToDraft(result.value.task));
      submissionPending.current = false;
      onSaved(environmentId, result.value.task);
    } else {
      onClose();
    }
  };

  const fields = (
    <fieldset disabled={saving || !canOperate} className="space-y-5">
      {!connected ? (
        <p className="text-sm text-destructive">
          <T>Reconnect this environment before saving.</T>
        </p>
      ) : null}
      {CONNECTIONS_ENABLED && (
        <Field label={gt("Runs on")} htmlFor={`${formId}-scheduled-task-environment`}>
          <Select
            value={environmentId}
            disabled={task !== null || saving}
            onValueChange={(id) => {
              const next = connectedEnvironments.find((entry) => entry.environmentId === id);
              if (!next) return;
              setEnvironmentId(next.environmentId);
              setDraft((current) => ({
                ...current,
                projectId: "",
                modelSelection: null,
                baseRef: "main",
                startFromOrigin: true,
                existingWorktreePath: "",
              }));
            }}
          >
            <SelectTrigger id={`${formId}-scheduled-task-environment`} size="sm">
              <SelectValue>
                <span className="flex items-center gap-2">
                  <EnvironmentMachineIcon
                    kind={resolveEnvironmentMachineKind(environment?.serverConfig ?? null)}
                    className="size-4"
                  />
                  {environment?.label ?? gt("Unavailable environment")}
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {connectedEnvironments.map((entry) => (
                <SelectItem key={entry.environmentId} value={entry.environmentId}>
                  <EnvironmentMachineIcon
                    kind={resolveEnvironmentMachineKind(entry.serverConfig)}
                    className="size-4"
                  />
                  {entry.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>
      )}
      {tasksQuery.error ? (
        <p className="text-sm text-destructive" role="status">
          {tasksQuery.error}
        </p>
      ) : null}
      {editingTaskMissing ? (
        <p className="text-xs text-destructive" role="status">
          <T>This scheduled task no longer exists.</T>
        </p>
      ) : null}
      <Field label={gt("Name")} htmlFor={`${formId}-scheduled-task-title`}>
        <Input
          id={`${formId}-scheduled-task-title`}
          placeholder={gt("e.g. Check for Sentry issues")}
          value={draft.title}
          onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
        />
      </Field>

      {!agentProfile ? (
        <ScheduledTaskDestination
          environmentId={environmentId}
          projectId={selectedProjectId}
          threadId={draft.threadId ? (draft.threadId as ThreadId) : null}
          threadMode={draft.threadMode}
          disabled={saving || !connected}
          onSelect={(thread) =>
            setDraft((current) =>
              thread === null
                ? { ...unbindDraftFromThread(current), threadMode: "new_thread" }
                : moveDraftToThread(current, thread),
            )
          }
          onThreadModeChange={
            offersThreadModes
              ? (threadMode) =>
                  setDraft((current) => ({
                    ...(threadMode === "new_thread" ? unbindDraftFromThread(current) : current),
                    threadMode,
                  }))
              : undefined
          }
        />
      ) : null}
      <div className={showWorkspaceControls ? "grid gap-3 sm:grid-cols-2" : "grid gap-3"}>
        <Field label={gt("Project, agent or channel")} htmlFor={`${formId}-scheduled-task-project`}>
          <Select
            value={selectedProjectId}
            onValueChange={(projectId) =>
              setDraft((current) => ({
                ...current,
                projectId: projectId ?? "",
                threadId: "",
                modelSelection: null,
              }))
            }
          >
            <SelectTrigger size="sm" id={`${formId}-scheduled-task-project`}>
              <SelectValue placeholder={gt("Select a project, agent or channel")}>
                {selectedProject ? (
                  <ScheduledTaskSpace project={selectedProject} projects={allProjects} />
                ) : null}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {projectGroups
                .filter((group) => group.projects.length > 0)
                .map((group) => (
                  <SelectGroup key={group.label}>
                    <SelectGroupLabel>{group.label}</SelectGroupLabel>
                    {group.projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        <ScheduledTaskSpace project={project} projects={allProjects} />
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
            </SelectPopup>
          </Select>
        </Field>

        {showWorkspaceControls && (
          <Field label={gt("Workspace")} htmlFor={`${formId}-scheduled-task-workspace`}>
            <Select
              value={draft.workspaceMode}
              onValueChange={(value) =>
                setDraft((current) => ({ ...current, workspaceMode: value as WorkspaceMode }))
              }
            >
              <SelectTrigger size="sm" id={`${formId}-scheduled-task-workspace`}>
                <SelectValue>{WORKSPACE_MODE_LABELS[draft.workspaceMode]}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="worktree">
                  <T>Create a new worktree</T>
                </SelectItem>
                <SelectItem value="root">
                  <T>Use the project checkout</T>
                </SelectItem>
                <SelectItem value="existing_worktree">
                  <T>Use a specific checkout</T>
                </SelectItem>
              </SelectPopup>
            </Select>
          </Field>
        )}
      </div>

      {showWorkspaceControls && draft.workspaceMode === "worktree" ? (
        <Field label={gt("Base branch")} htmlFor={`${formId}-scheduled-task-base-ref`}>
          <WorktreeBaseBranchPicker
            key={`${environmentId}:${selectedProjectId}`}
            id={`${formId}-scheduled-task-base-ref`}
            environmentId={environmentId}
            cwd={selectedProject?.workspaceRoot ?? null}
            value={draft.baseRef}
            onValueChange={(baseRef) => setDraft((current) => ({ ...current, baseRef }))}
            startFromOrigin={draft.startFromOrigin}
            onStartFromOriginChange={(startFromOrigin) =>
              setDraft((current) => ({ ...current, startFromOrigin }))
            }
            disabled={saving || !connected}
          />
        </Field>
      ) : null}
      {showWorkspaceControls && draft.workspaceMode === "existing_worktree" ? (
        <Field label={gt("Checkout path")} htmlFor={`${formId}-scheduled-task-checkout`}>
          <Input
            id={`${formId}-scheduled-task-checkout`}
            value={draft.existingWorktreePath}
            placeholder="/path/to/checkout"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                existingWorktreePath: event.target.value,
              }))
            }
          />
        </Field>
      ) : null}

      <Field
        label={gt("Prompt")}
        htmlFor={`${formId}-scheduled-task-prompt`}
        hint={
          agentProfile?.group ? gt("Runs through a mentioned member or the lead agent") : undefined
        }
      >
        <ScheduledTaskPrompt
          environmentId={environmentId}
          project={selectedProject ?? null}
          projects={allProjects}
          value={draft.prompt}
          disabled={saving || !canOperate}
          onChange={(prompt) => setDraft((current) => ({ ...current, prompt }))}
        />
      </Field>

      {agentProfile?.group ? (
        <p className="text-sm text-muted-foreground">
          <T>Channel members use their own selected models.</T>
        </p>
      ) : (
        <div className="flex items-center justify-between gap-4">
          <Label>
            <T>Model</T>
          </Label>
          <ProviderModelPicker
            environmentId={environmentId}
            disabled={saving || !connected || boundToOrdinaryThread}
            activeInstanceId={shownInstanceId}
            model={shownModel}
            lockedProvider={null}
            instanceEntries={instanceEntries}
            modelOptionsByInstance={modelOptionsByInstance}
            isComposerOwned={false}
            triggerVariant="outline"
            triggerAriaLabel={gt("Scheduled task model")}
            {...(needsReplacementModel ? { triggerLabel: gt("Choose model") } : {})}
            onInstanceModelChange={(instanceId, model) => {
              if (instanceId === activeSelection?.instanceId && model === activeSelection.model)
                return;
              setDraft((current) => ({
                ...current,
                modelSelection: createModelSelection(instanceId, model),
              }));
            }}
          />
          {!boundToOrdinaryThread && activeSelection && activeEntry ? (
            <TraitsPicker
              provider={activeEntry.driverKind}
              models={activeEntry.models}
              model={activeModel}
              modelOptions={activeSelection.options ?? []}
              allowPromptInjectedEffort={false}
              includePlanAgent={selectsPlanAgent(activeSelection.options)}
              disabled={saving || !connected}
              onModelOptionsChange={(options) =>
                setDraft((current) => ({
                  ...current,
                  modelSelection: createModelSelection(activeInstanceId, activeModel, options),
                }))
              }
            />
          ) : null}
        </div>
      )}
      {needsReplacementModel ? (
        <p role="status" className="text-sm text-muted-foreground">
          <T>The saved model (</T>
          {preferredSelection?.model}
          <T>) is unavailable. Choose another model to save this task.</T>
        </p>
      ) : null}

      <div className="space-y-3">
        {task?.schedule.type === "interval" &&
        task.schedule.everyMs < MIN_SCHEDULED_TASK_INTERVAL_MS ? (
          <p className="text-sm text-muted-foreground" role="status">
            <T>
              This task uses a legacy interval below one minute. Saving updates it to at least one
              minute.
            </T>
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <Label>
            <T>Schedule</T>
          </Label>
          <ToggleGroup
            aria-label={gt("Schedule type")}
            value={[draft.scheduleMode]}
            onValueChange={(values) => {
              const mode = values[0];
              if (mode === "fixed" || mode === "once" || mode === "interval" || mode === "webhook")
                setDraft((current) => ({
                  ...current,
                  scheduleMode: mode,
                  prompt:
                    mode === "webhook" && !current.prompt.trim()
                      ? DEFAULT_WEBHOOK_PROMPT
                      : current.prompt,
                }));
            }}
          >
            <Toggle value="once">
              <T>Once</T>
            </Toggle>
            <Toggle value="fixed">
              <T>At a time</T>
            </Toggle>
            <Toggle value="interval">
              <T>Every interval</T>
            </Toggle>
            <Toggle value="webhook">
              <T>On webhook</T>
            </Toggle>
          </ToggleGroup>
        </div>

        {draft.scheduleMode === "webhook" ? (
          <div className="space-y-4">
            <WebhookEndpointField environmentId={environmentId} task={liveTask} />
            <p className="text-xs text-muted-foreground">
              {gt(
                "Each request runs the prompt. Use '{{body.path}}', '{{headers.name}}', '{{query.name}}', '{{body}}' or '{{request}}' in the prompt; only what it names reaches the agent.",
              )}
            </p>
            <Field
              label={gt("Skip requests older than")}
              hint={gt("minutes, optional")}
              htmlFor={`${formId}-scheduled-task-max-age`}
            >
              <Input
                id={`${formId}-scheduled-task-max-age`}
                type="number"
                nativeInput
                min={1}
                max={MAX_WEBHOOK_DELIVERY_AGE_MINUTES}
                placeholder={gt("Run every request")}
                value={draft.maxDeliveryAgeMinutes}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    maxDeliveryAgeMinutes: event.target.value,
                  }))
                }
              />
            </Field>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <Label htmlFor={`${formId}-scheduled-task-signature`}>
                  <T>Require signature</T>
                </Label>
                <p className="text-sm text-muted-foreground">
                  <T>Reject requests without a valid HMAC-SHA256 signature of the body.</T>
                </p>
              </div>
              <Switch
                id={`${formId}-scheduled-task-signature`}
                checked={draft.signatureEnabled}
                onCheckedChange={(signatureEnabled) =>
                  setDraft((current) => ({ ...current, signatureEnabled }))
                }
              />
            </div>
            {draft.signatureEnabled ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={gt("Header")} htmlFor={`${formId}-scheduled-task-signature-header`}>
                  <Input
                    id={`${formId}-scheduled-task-signature-header`}
                    value={draft.signatureHeader}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        signatureHeader: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field label={gt("Prefix")} htmlFor={`${formId}-scheduled-task-signature-prefix`}>
                  <Input
                    id={`${formId}-scheduled-task-signature-prefix`}
                    value={draft.signaturePrefix}
                    placeholder={gt("None")}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        signaturePrefix: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field
                  label={gt("Encoding")}
                  htmlFor={`${formId}-scheduled-task-signature-encoding`}
                >
                  <Select
                    value={draft.signatureEncoding}
                    onValueChange={(value) =>
                      setDraft((current) => ({
                        ...current,
                        signatureEncoding: value === "base64" ? "base64" : "hex",
                      }))
                    }
                  >
                    <SelectTrigger size="sm" id={`${formId}-scheduled-task-signature-encoding`}>
                      <SelectValue>{draft.signatureEncoding}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="hex">hex</SelectItem>
                      <SelectItem value="base64">base64</SelectItem>
                    </SelectPopup>
                  </Select>
                </Field>
                <Field label={gt("Secret")} htmlFor={`${formId}-scheduled-task-signature-secret`}>
                  <Input
                    id={`${formId}-scheduled-task-signature-secret`}
                    type="password"
                    autoComplete="off"
                    value={draft.signatureSecret}
                    placeholder={
                      liveTask?.schedule.type === "webhook" && liveTask.webhook?.hasSecret
                        ? gt("Unchanged")
                        : gt("Shared secret")
                    }
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        signatureSecret: event.target.value,
                      }))
                    }
                  />
                </Field>
              </div>
            ) : null}
          </div>
        ) : draft.scheduleMode === "once" ? (
          <Field label={gt("Run once at")} htmlFor={`${formId}-scheduled-task-once`}>
            <Input
              type="datetime-local"
              id={`${formId}-scheduled-task-once`}
              nativeInput
              value={draft.runAt}
              onChange={(event) =>
                setDraft((current) => ({ ...current, runAt: event.target.value }))
              }
            />
            <p className="text-xs text-muted-foreground">
              <T>Uses your browser's time zone.</T>
            </p>
          </Field>
        ) : draft.scheduleMode === "fixed" ? (
          <div className="flex items-center justify-between gap-4">
            <Label className="shrink-0" htmlFor={`${formId}-scheduled-task-time`}>
              <T>Run at</T>
            </Label>
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
              <div className="flex items-center gap-2">
                <Input
                  type="time"
                  id={`${formId}-scheduled-task-time`}
                  nativeInput
                  className="w-32"
                  value={draft.timeOfDay}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, timeOfDay: event.target.value }))
                  }
                />
                {runAtZone === undefined ? null : (
                  <span className="text-xs text-muted-foreground">{runAtZone}</span>
                )}
                <span className="text-xs text-muted-foreground">on</span>
              </div>
              <ToggleGroup
                multiple
                variant="outline"
                size="sm"
                aria-label={gt("Days to run")}
                value={[...draft.weekdays].map(String)}
                onValueChange={(values) => {
                  if (values.length === 0) return;
                  setDraft((current) => ({
                    ...current,
                    weekdays: new Set(values.map(Number)),
                  }));
                }}
              >
                {WEEKDAY_ORDER.map((day) => (
                  <Toggle key={day} value={String(day)} aria-label={WEEKDAY_SHORT[day]}>
                    {WEEKDAY_SHORT[day]}
                  </Toggle>
                ))}
              </ToggleGroup>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor={`${formId}-scheduled-task-interval`}>
              <T>Run every</T>
            </Label>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                id={`${formId}-scheduled-task-interval`}
                nativeInput
                min={1}
                step="any"
                className="w-24"
                value={draft.intervalMinutes}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, intervalMinutes: event.target.value }))
                }
              />
              <span className="text-xs text-muted-foreground">
                {gt("{count, plural, one {minute} other {minutes}}", {
                  count: Number(draft.intervalMinutes),
                })}
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor={`${formId}-scheduled-task-enabled`}>
            <T>Enabled</T>
          </Label>
          <Switch
            id={`${formId}-scheduled-task-enabled`}
            aria-describedby={`${formId}-scheduled-task-enabled-description`}
            checked={draft.enabled}
            onCheckedChange={(enabled) => setDraft((current) => ({ ...current, enabled }))}
          />
        </div>
        <p
          id={`${formId}-scheduled-task-enabled-description`}
          className="text-sm text-muted-foreground/65"
        >
          <T>Disabled tasks stay saved but do not run.</T>
        </p>
      </div>
    </fieldset>
  );
  const actions = (
    <>
      <Button variant="outline" disabled={saving} onClick={onClose}>
        <T>Cancel</T>
      </Button>
      <Button
        variant="outline"
        disabled={
          !canOperate ||
          saving ||
          editingTaskMissing ||
          !connected ||
          !tasksQuery.data ||
          needsReplacementModel
        }
        onClick={() => void submit()}
      >
        {draft.editingId ? gt("Save task") : gt("Create task")}
      </Button>
    </>
  );
  const title = draft.editingId ? "Edit task" : "New task";
  const description = "Run a prompt automatically on a schedule or when a webhook arrives.";
  if (inline)
    return (
      <section aria-label={title} className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 pt-6 pb-12 sm:px-6">
          <header className="space-y-1">
            <h2 className="text-xl font-medium">{title}</h2>
            <p className="text-sm text-muted-foreground">{description}</p>
          </header>
          {fields}
          <div className="flex justify-end gap-2">{actions}</div>
        </div>
      </section>
    );
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogPanel>{fields}</DialogPanel>
        <DialogFooter>{actions}</DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
