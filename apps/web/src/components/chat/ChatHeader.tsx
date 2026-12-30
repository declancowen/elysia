import { textDirection } from "~/textDirection";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopeProjectRef } from "@elysiatools/client-runtime/environment";
import {
  resolveProjectDisplayTitle,
  selectProjectGroupingSettings,
} from "@elysiatools/client-runtime/state/project-grouping";

import { hostEnvironmentIdAtom } from "../../state/primaryEnvironment";

import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@elysiatools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@elysiatools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@elysiatools/contracts/auth";
import { SINGLE_PROVIDER_UI } from "@elysiatools/contracts/forkPolicy";
import type { EditorId } from "@elysiatools/contracts/editor";
import type { EnvironmentId, ThreadId } from "@elysiatools/contracts/baseSchemas";
import type { ProjectScript } from "@elysiatools/contracts/project";
import type { ResolvedKeybindingsConfig } from "@elysiatools/contracts/keybindings";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { useGT, useMessages } from "gt-react";
import { ChevronDownIcon, ChannelIcon, FolderClosedIcon, MessageCircleIcon } from "~/icons";
import { thrownErrorMessage } from "@elysiatools/client-runtime/errors";
import type { ScopedThreadRef } from "@elysiatools/contracts/environment";

import {
  memo,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import type { DraftId } from "~/composerDraftStore";
import { useElysiaProjectFileScripts } from "~/hooks/useElysiaProjectFileScripts";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useClientSettings, useCodeWorkspace } from "~/hooks/useSettings";
import { isTrailingDoubleClick } from "../Sidebar.logic";

import { toastManager } from "../ui/toast";
import { useThreadActionMenu } from "~/hooks/useThreadActionMenu";
import { cn } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { useProjects } from "../../state/entities";
import { useRemoteOpenState } from "../../remoteOpen";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import GitActionsControl from "../GitActionsControl";
import { ProjectFavicon } from "../ProjectFavicon";
import ProjectScriptsControl, {
  type NewProjectScriptInput,
  type ProjectScriptActionResult,
} from "../ProjectScriptsControl";

import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { AgentAvatar } from "../agents/AgentAvatar";
import { AgentDetailsPopover } from "../agents/AgentDetailsPopover";
import { showAgentContextMenu } from "../agents/agentContextMenu";
import { openAgentDialog } from "../agents/agentDialogStore";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ConversationTabs } from "./ConversationTabs";
import { OpenInPicker } from "./OpenInPicker";
import { shouldShowOpenInPicker } from "./OpenInPicker.logic";
import { ThreadOverviewPanel, type ThreadOverviewPanelProps } from "./ThreadOverviewPanel";
import { canShareWithGuestAtom } from "./guestShareAvailability";
import { shortcutLabelForCommand } from "../../keybindings";
import { useChatHeaderColumn } from "./useChatHeaderColumn";
import { useChatHeaderPanels } from "./useChatHeaderPanels";

interface ChatHeaderProps {
  activeThreadEnvironmentId: EnvironmentId;
  activeThreadId: ThreadId;
  draftId?: DraftId;
  activeThreadTitle: string;
  threadStatus?: ReactNode;
  /** Drafts have no server thread yet, so the title carries no action menu. */
  isServerThread: boolean;
  activeProject: EnvironmentProject | null;
  openInCwd: string | null;
  activeProjectScripts: ReadonlyArray<ProjectScript> | undefined;
  preferredScriptId: string | null;
  keybindings: ResolvedKeybindingsConfig;
  availableEditors: ReadonlyArray<EditorId>;
  parentThreadLink?: { threadId: ThreadId; title: string } | null;
  onOpenThread?: (threadId: ThreadId) => void;
  rightPanelOpen: boolean;
  gitCwd: string | null;
  overview?: ThreadOverviewPanelProps;
  workspaceBranchControls?: ReactNode;
  mainLayoutControls?: ReactNode;
  layoutControls?: ReactNode;
  onTabBarHostChange?: (node: HTMLDivElement | null) => void;
  inlinePanel?: boolean;
  readonly onOpenPullRequest?: ((number: number) => void) | undefined;
  onNewThreadInProject?: (() => void) | undefined;
  /** Where the thread came from: its parent, the thread it was forked from or that launched it. */
  originTitle?: string | null;
  /** How it came from there, for the link's tooltip and accessible name. */
  originDescription?: string | null;
  onOpenOrigin?: () => void;
  /** The origin thread, for its own menu. Omitted when the thread came from a workflow run. */
  originThreadEnvironmentId?: EnvironmentId | undefined;
  originThreadId?: ThreadId | undefined;
  onOpenProjectSettings?: (() => void) | undefined;
  onRunProjectScript: (script: ProjectScript) => void;
  onAddProjectScript: (input: NewProjectScriptInput) => Promise<ProjectScriptActionResult>;
  onUpdateProjectScript: (
    scriptId: string,
    input: NewProjectScriptInput,
  ) => Promise<ProjectScriptActionResult>;
  onDeleteProjectScript: (scriptId: string) => Promise<ProjectScriptActionResult>;
}

function resolveRenameCommit(input: {
  readonly title: string;
  readonly originalTitle: string;
}): { action: "commit"; title: string } | { action: "reject-empty" } | { action: "noop" } {
  const trimmed = input.title.trim();
  if (trimmed.length === 0) return { action: "reject-empty" };
  if (trimmed === input.originalTitle) return { action: "noop" };
  return { action: "commit", title: trimmed };
}

// Delay the input-swallowing native menu through the double-click rename interval.
const TITLE_MENU_OPEN_DELAY_MS = 500;

export const ChatHeader = memo(function ChatHeader({
  activeThreadEnvironmentId,
  activeThreadId,
  draftId,
  activeThreadTitle,
  threadStatus,
  isServerThread,
  activeProject,
  openInCwd,
  activeProjectScripts,
  preferredScriptId,
  keybindings,
  availableEditors,
  parentThreadLink,
  onOpenThread,
  originTitle,
  originDescription,
  onOpenOrigin,
  originThreadEnvironmentId,
  originThreadId,
  rightPanelOpen,
  gitCwd,
  overview,
  workspaceBranchControls,
  mainLayoutControls,
  layoutControls,
  onTabBarHostChange,
  inlinePanel = false,
  onNewThreadInProject,
  onOpenProjectSettings,
  onRunProjectScript,
  onAddProjectScript,
  onUpdateProjectScript,
  onDeleteProjectScript,
}: ChatHeaderProps) {
  const gt = useGT();
  const { headerRef, mainColumnWidth, mainColumnHidden } = useChatHeaderColumn(
    inlinePanel,
    overview?.threadBoundaryRef,
  );
  const widePanels = useMediaQuery("xl") && !rightPanelOpen;
  const panels = useChatHeaderPanels(
    activeProject ? `${activeProject.environmentId}:${activeProject.id}` : undefined,
    widePanels,
    overview?.onDockedChange,
  );
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const projectless = activeProject?.isScratch === true;
  const m = useMessages();
  const projects = useProjects();
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const activeProjectName = activeProject
    ? activeProject.isScratch
      ? gt`Chats`
      : resolveProjectDisplayTitle(activeProject, projects, projectGroupingSettings)
    : undefined;
  const activeProjectCwd = activeProject?.workspaceRoot ?? null;
  const fileScripts = useElysiaProjectFileScripts(
    activeThreadEnvironmentId,
    activeProjectScripts ? activeProjectCwd : null,
  );
  const remoteOpenState = useRemoteOpenState(activeThreadEnvironmentId);
  const showOpenInPicker = shouldShowOpenInPicker({
    activeProjectName,
    activeThreadEnvironmentId,
    primaryEnvironmentId,
    hostEnvironmentId: useAtomValue(hostEnvironmentIdAtom),
    remoteOpenMode: remoteOpenState.mode,
  });
  const activeThreadRef = scopeThreadRef(activeThreadEnvironmentId, activeThreadId);
  const canOperateThread = useEnvironmentScope(
    activeThreadEnvironmentId,
    AuthOrchestrationOperateScope,
  );
  const canShareWithGuest = useAtomValue(canShareWithGuestAtom(activeThreadEnvironmentId));
  const parentTitle = originTitle ?? parentThreadLink?.title;
  const openParent =
    onOpenOrigin ??
    (parentThreadLink && onOpenThread ? () => onOpenThread(parentThreadLink.threadId) : undefined);
  const originThreadRef: ScopedThreadRef | null =
    originThreadEnvironmentId !== undefined && originThreadId !== undefined
      ? scopeThreadRef(originThreadEnvironmentId, originThreadId)
      : null;
  const canShareOriginWithGuest = useAtomValue(
    canShareWithGuestAtom(originThreadEnvironmentId ?? activeThreadEnvironmentId),
  );
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  // Inline rename, keyed by thread: navigating away drops an in-progress
  // rename instead of committing stale text. Cleared on thread change (not
  // just hidden) so returning to the thread doesn't revive the old draft.
  const [renaming, setRenaming] = useState<{
    threadId: ThreadId;
    environmentId: EnvironmentId;
    title: string;
  } | null>(null);
  if (
    renaming !== null &&
    (renaming.threadId !== activeThreadId ||
      renaming.environmentId !== activeThreadEnvironmentId ||
      !canOperateThread)
  ) {
    setRenaming(null);
  }
  const renamingTitle =
    canOperateThread &&
    renaming?.threadId === activeThreadId &&
    renaming.environmentId === activeThreadEnvironmentId
      ? renaming.title
      : null;
  const renameCommittedRef = useRef(false);
  const titleButtonRef = useRef<HTMLButtonElement>(null);
  const startRename = () => {
    if (
      !isServerThread ||
      !readEnvironmentScope(activeThreadEnvironmentId, AuthOrchestrationOperateScope)
    )
      return;
    renameCommittedRef.current = false;
    setRenaming({
      environmentId: activeThreadEnvironmentId,
      threadId: activeThreadId,
      title: activeThreadTitle,
    });
  };
  const closeRename = () => {
    flushSync(() => setRenaming(null));
    titleButtonRef.current?.focus({ preventScroll: true });
  };
  const commitRename = (title: string) => {
    setRenaming(null);
    if (!readEnvironmentScope(activeThreadEnvironmentId, AuthOrchestrationOperateScope)) return;
    const resolution = resolveRenameCommit({
      title,
      originalTitle: renaming?.title ?? activeThreadTitle,
    });
    if (resolution.action === "reject-empty") {
      toastManager.add({ type: "warning", title: gt`Thread title cannot be empty` });
      return;
    }
    if (resolution.action === "noop") return;
    void updateThreadMetadata({
      environmentId: activeThreadEnvironmentId,
      input: { threadId: activeThreadId, title: resolution.title },
    }).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: gt`Failed to rename thread`,
          description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
        });
      }
    });
  };
  const { openMenu, closeMenu } = useThreadActionMenu({
    threadRef: isServerThread && activeProject?.agentProfile == null ? activeThreadRef : null,
    projectCwd: activeProjectCwd,
    projectless,
    onStartRename: startRename,
    canShareWithGuest,
    shortcutLabel: (command) => shortcutLabelForCommand(keybindings, command),
  });
  const titleMenuTimerRef = useRef<number | null>(null);
  const cancelPendingTitleMenu = () => {
    if (titleMenuTimerRef.current === null) return;
    clearTimeout(titleMenuTimerRef.current);
    titleMenuTimerRef.current = null;
  };
  // Drop a pending menu-open when the thread changes or the header unmounts,
  // so it can never fire for a thread the user already left.
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Cancel the pending title-menu timer when its thread header changes ownership or unmounts.
  useEffect(
    () => () => {
      if (titleMenuTimerRef.current === null) return;
      clearTimeout(titleMenuTimerRef.current);
      titleMenuTimerRef.current = null;
    },
    [activeThreadEnvironmentId, activeThreadId],
  );
  const openTitleMenuNow = () => {
    cancelPendingTitleMenu();
    const rect = titleButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    openMenu({ x: rect.left, y: rect.bottom + 4 });
  };
  const { openMenu: openOriginMenu } = useThreadActionMenu({
    threadRef: originThreadRef,
    projectCwd: null,
    canShareWithGuest: canShareOriginWithGuest,
  });
  const handleOriginContextMenu = (event: ReactMouseEvent) => {
    // The header's own handler opens the current thread's menu.
    event.stopPropagation();
    if (originThreadRef === null) return;
    event.preventDefault();
    openOriginMenu({ x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
  };
  const openMenuFromTitle = (event: ReactMouseEvent<HTMLButtonElement>) => {
    // The trailing click of a double-click belongs to rename, not the menu.
    if (isTrailingDoubleClick(event.detail)) return;
    // Keyboard activation and the explicit chevron affordance can never be
    // the first half of a double-click, so they open without waiting.
    const clickedChevron =
      (event.target as HTMLElement).closest("[data-thread-title-chevron]") !== null;
    if (event.detail === 0 || clickedChevron || window.desktopBridge === undefined) {
      openTitleMenuNow();
      return;
    }
    // Stay pending long enough for dblclick to cancel the open before the
    // native menu appears and swallows the second click.
    cancelPendingTitleMenu();
    titleMenuTimerRef.current = window.setTimeout(() => {
      titleMenuTimerRef.current = null;
      openTitleMenuNow();
    }, TITLE_MENU_OPEN_DELAY_MS);
  };
  const handleTitleDoubleClick = (event: ReactMouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // The chevron is the explicit menu affordance; only the title text renames.
    if ((event.target as HTMLElement).closest("[data-thread-title-chevron]") !== null) return;
    closeMenu();
    startRename();
  };
  const handleHeaderContextMenu = (event: ReactMouseEvent) => {
    if (renamingTitle !== null) return;
    // The right-side controls (git, scripts, open-in) keep their own
    // behavior; only the breadcrumb area opens the thread menu.
    if ((event.target as HTMLElement).closest("[data-chat-header-actions]")) return;
    if (activeProject?.agentProfile) {
      event.preventDefault();
      void showAgentContextMenu(
        scopeProjectRef(activeProject.environmentId, activeProject.id),
        {
          x: event.clientX,
          y: event.clientY,
        },
        !!activeProject.agentProfile.group,
      );
      return;
    }
    if (!isServerThread && onOpenProjectSettings === undefined) return;
    event.preventDefault();
    if (!isServerThread) {
      const api = readLocalApi();
      if (!api) return;
      void api.contextMenu
        .show(
          [
            {
              id: "project-settings",
              label: projectless ? gt`Chat settings` : gt`Project settings`,
              icon: "settings",
            },
          ],
          {
            x: event.clientX,
            y: event.clientY,
          },
        )
        .then((action) => {
          if (action === "project-settings") onOpenProjectSettings?.();
        });
      return;
    }
    openMenu({ x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
  };
  const handleRenameKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      renameCommittedRef.current = true;
      commitRename(event.currentTarget.value);
      closeRename();
    } else if (event.key === "Escape") {
      event.preventDefault();
      renameCommittedRef.current = true;
      closeRename();
    }
  };
  const codeWorkspace = useCodeWorkspace();
  const channelWorkspace = activeProject?.agentProfile?.group?.workspaceRoot;
  const showWorkspaceFiles = !activeProject?.agentProfile || !!channelWorkspace;
  const workspaceContent = (
    <div className="flex min-w-0 flex-col gap-1">
      {channelWorkspace ? (
        <div className="flex items-center gap-2.5 py-1.5 text-sm">
          <FolderClosedIcon className="size-4" />
          <span className="truncate">{channelWorkspace}</span>
        </div>
      ) : null}
      {activeProject ? (
        <button
          type="button"
          onClick={
            activeProject.agentProfile
              ? () =>
                  openAgentDialog(scopeProjectRef(activeProject.environmentId, activeProject.id))
              : onNewThreadInProject
          }
          className="-mx-2.5 mb-1 flex min-w-0 w-[calc(100%+1.25rem)] cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sidebar-section hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {activeProject.agentProfile ? (
            activeProject.agentProfile.group ? (
              <ChannelIcon aria-hidden className="size-4" />
            ) : (
              <AgentAvatar avatar={activeProject.agentProfile.avatar} className="size-4" />
            )
          ) : projectless ? (
            <MessageCircleIcon aria-hidden className="size-4" />
          ) : SINGLE_PROVIDER_UI ? (
            <FolderClosedIcon aria-hidden className="size-4" />
          ) : (
            <ProjectFavicon project={activeProject} className="size-4" />
          )}
          <span className="truncate">{activeProjectName}</span>
        </button>
      ) : null}
      {showOpenInPicker && showWorkspaceFiles ? (
        <OpenInPicker
          environmentId={activeThreadEnvironmentId}
          openFavoriteEditorShortcutLabel={
            shortcutLabelForCommand(keybindings, "editor.openFavorite") ?? null
          }
          availableEditors={availableEditors}
          openInCwd={channelWorkspace ?? openInCwd}
          enableShortcut={false}
        />
      ) : null}
      {codeWorkspace &&
      showWorkspaceFiles &&
      !activeProject?.agentProfile &&
      activeProjectScripts ? (
        <ProjectScriptsControl
          scripts={activeProjectScripts}
          fileScripts={fileScripts}
          environmentId={activeThreadEnvironmentId}
          preferredScriptId={preferredScriptId}
          onRunScript={onRunProjectScript}
          onAddScript={onAddProjectScript}
          onUpdateScript={onUpdateProjectScript}
          onDeleteScript={onDeleteProjectScript}
        />
      ) : null}
    </div>
  );
  const versionControlContent =
    codeWorkspace && showWorkspaceFiles && activeProject && gitCwd && !projectless ? (
      <div className="flex min-w-0 flex-col gap-1">
        {workspaceBranchControls}
        <GitActionsControl
          name={activeProject.title}
          gitCwd={gitCwd}
          activeThreadRef={activeThreadRef}
          {...(overview ? { onOpenChanges: overview.onToggleChanges } : {})}
          {...(draftId ? { draftId } : {})}
        />
      </div>
    ) : null;
  return (
    <div
      ref={headerRef}
      className={cn("relative flex h-full min-w-0 flex-1 items-center", "gap-1")}
      onContextMenu={handleHeaderContextMenu}
    >
      <div
        data-chat-header-main
        className={cn(
          "relative flex h-full min-w-0 items-center gap-2 overflow-hidden pr-3 pl-5",
          inlinePanel ? "shrink-0" : "flex-1",
          mainColumnHidden && "hidden",
        )}
        style={mainColumnWidth === null ? undefined : { width: mainColumnWidth }}
      >
        {SINGLE_PROVIDER_UI ? (
          <ConversationTabs />
        ) : (
          <WorkspaceBreadcrumb
            ariaLabel={gt`Thread breadcrumb`}
            className={cn(
              "flex-1 overflow-clip [overflow-clip-margin:2px]",
              mainColumnHidden && "hidden",
            )}
          >
            {parentTitle && openParent && !activeProject?.agentProfile ? (
              <>
                <WorkspaceBreadcrumbItem className="min-w-0 shrink">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          aria-label={
                            originDescription ?? gt`Open parent thread: ${{ title: parentTitle }}`
                          }
                          onClick={openParent}
                          onContextMenu={handleOriginContextMenu}
                          className="inline-flex min-w-0 max-w-full cursor-pointer items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        />
                      }
                    >
                      <WorkspaceBreadcrumbText
                        className="max-w-40"
                        dir={textDirection(parentTitle)}
                      >
                        {parentTitle}
                      </WorkspaceBreadcrumbText>
                    </TooltipTrigger>
                    <TooltipPopup side="top">{parentTitle}</TooltipPopup>
                  </Tooltip>
                </WorkspaceBreadcrumbItem>
                <WorkspaceBreadcrumbSeparator>
                  <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
                </WorkspaceBreadcrumbSeparator>
              </>
            ) : null}
            {activeProject?.agentProfile ? (
              <WorkspaceBreadcrumbItem current className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() =>
                    openAgentDialog(scopeProjectRef(activeProject.environmentId, activeProject.id))
                  }
                  className="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-sm text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {activeProject.agentProfile.group ? (
                    <ChannelIcon aria-hidden className="size-4" />
                  ) : (
                    <AgentAvatar avatar={activeProject.agentProfile.avatar} className="size-4" />
                  )}
                  <WorkspaceBreadcrumbText>{activeProjectName}</WorkspaceBreadcrumbText>
                </button>
              </WorkspaceBreadcrumbItem>
            ) : null}
            {!activeProject?.agentProfile && (
              <WorkspaceBreadcrumbItem current className="min-w-10 flex-1">
                {renamingTitle !== null ? (
                  <input
                    autoFocus
                    dir="auto"
                    aria-label={gt`Thread title`}
                    className="min-w-0 flex-1 rounded-sm bg-transparent text-sm font-medium text-foreground outline-none ring-1 ring-ring/50 focus:ring-ring"
                    defaultValue={renamingTitle}
                    onBlur={(event) => {
                      if (renameCommittedRef.current) return;
                      if (
                        event.relatedTarget instanceof HTMLElement &&
                        event.relatedTarget.closest("button")
                      ) {
                        setRenaming(null);
                        return;
                      }
                      commitRename(event.currentTarget.value);
                    }}
                    onFocus={(event) => event.currentTarget.select()}
                    onKeyDown={handleRenameKeyDown}
                  />
                ) : isServerThread ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <button
                          ref={titleButtonRef}
                          type="button"
                          aria-label={gt`Thread actions for ${{ activeThreadTitle: activeThreadTitle }}`}
                          aria-haspopup="menu"
                          onClick={openMenuFromTitle}
                          onDoubleClick={canOperateThread ? handleTitleDoubleClick : undefined}
                          onBlur={cancelPendingTitleMenu}
                          className="group/thread-title inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 rounded-sm text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        />
                      }
                    >
                      <h2 className="min-w-0" dir={textDirection(activeThreadTitle)}>
                        <WorkspaceBreadcrumbText>{activeThreadTitle}</WorkspaceBreadcrumbText>
                      </h2>
                      <ChevronDownIcon
                        aria-hidden
                        data-thread-title-chevron
                        className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/thread-title:opacity-100 group-focus-visible/thread-title:opacity-100"
                      />
                    </TooltipTrigger>
                    <TooltipPopup side="top">{activeThreadTitle}</TooltipPopup>
                  </Tooltip>
                ) : (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <h2
                          aria-label={activeThreadTitle}
                          className="min-w-0 flex-1"
                          dir={textDirection(activeThreadTitle)}
                        />
                      }
                    >
                      <WorkspaceBreadcrumbText>{activeThreadTitle}</WorkspaceBreadcrumbText>
                    </TooltipTrigger>
                    <TooltipPopup side="top">{activeThreadTitle}</TooltipPopup>
                  </Tooltip>
                )}
              </WorkspaceBreadcrumbItem>
            )}
          </WorkspaceBreadcrumb>
        )}
        {threadStatus}
        {!mainColumnHidden && (activeProject?.agentProfile || overview || mainLayoutControls) ? (
          <div
            data-chat-header-actions
            className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]"
          >
            {activeProject?.agentProfile ? (
              <AgentDetailsPopover
                key={`${activeProject.environmentId}:${activeProject.id}`}
                projectRef={scopeProjectRef(activeProject.environmentId, activeProject.id)}
                wide={widePanels}
                open={panels.detailsOpen}
                onOpenChange={panels.detailsChanged}
                {...(overview?.threadBoundaryRef
                  ? { threadBoundaryRef: overview.threadBoundaryRef }
                  : {})}
              />
            ) : null}
            {overview && (
              <ThreadOverviewPanel
                {...overview}
                onOpenChange={panels.overviewChanged}
                onDockedChange={panels.setOverviewDocked}
                hidden={panels.overviewHidden}
                workspaceContent={workspaceContent}
                versionControlContent={versionControlContent}
                transient={rightPanelOpen}
              />
            )}
            {mainLayoutControls}
          </div>
        ) : null}
      </div>
      {inlinePanel || layoutControls ? (
        <div
          data-chat-header-actions
          className={cn(
            "relative flex h-full min-w-0 items-center gap-1 overflow-hidden pr-2 pl-4 [-webkit-app-region:no-drag]",
            inlinePanel ? "flex-1" : "shrink-0",
          )}
        >
          {inlinePanel && !mainColumnHidden ? (
            <span
              aria-hidden="true"
              className="workspace-topbar-divider absolute top-1/2 left-0 -translate-y-1/2"
            />
          ) : null}
          {onTabBarHostChange ? (
            <div
              ref={onTabBarHostChange}
              className={cn("h-full min-w-0 flex-1", !inlinePanel && "hidden")}
              data-topbar-panel-tabs
            />
          ) : null}
          {layoutControls}
        </div>
      ) : null}
    </div>
  );
});
