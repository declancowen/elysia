import { m } from "~/i18n/messages";
import { msg, T, useGT } from "gt-react";

import {
  useDelegatedUnderParent,
  useAllEnvironmentProjectSnapshotsReady,
  useServerConfigs,
  useThreadShells,
} from "../state/entities";
import { showContextMenuFallback, ContextMenuButton } from "../contextMenuFallback";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@elysiatools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@elysiatools/client-runtime/state/runtime";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { AuthOrchestrationOperateScope } from "@elysiatools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useThreadActionMenu } from "../hooks/useThreadActionMenu";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { readEnvironmentScope } from "../state/session";
import { canShareWithGuestAtom } from "./chat/guestShareAvailability";
import { Input } from "./ui/input";
import { useUiStateStore } from "../uiStateStore";
import {
  SidebarOrderedList,
  SidebarOrderedRow,
  useSidebarRowDrag,
} from "./sidebar/SidebarOrderedList";
import { useConversationTabsStore } from "../conversationTabsStore";
import { useConversationTabNavigation } from "../hooks/useConversationTabNavigation";
import { openCommandPalette } from "../commandPaletteBus";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useEscapeToGoBack } from "../hooks/useNavigateBack";
import { useScratchProject } from "../hooks/useScratchProject";
import { useThreadActions } from "../hooks/useThreadActions";
import {
  ArrowDownIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderClosedIcon,
  FolderOpenIcon,
  MessageCircle,
  MoreHorizontalIcon,
  Edit03Icon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  SearchIcon,
} from "../icons";
import { cn } from "../lib/utils";
import { type SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import { useConversationRowClick } from "../hooks/useConversationRowClick";
import { buildThreadRouteParams } from "../threadRoutes";
import { formatRelativeTimeLabel } from "../timestampFormat";
import { type ThreadShell } from "../types";
import { buildProjectsPageRows, projectThreadUpdatedAt } from "./ProjectsPage.logic";
import { useSettingsProjectGroups } from "./settings/useSettingsProjectGroups";
import { Button } from "./ui/button";
import { Empty, EmptyMedia, EmptyHeader, EmptyTitle, EmptyDescription } from "./ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { SidebarInset } from "./ui/sidebar";
import { Spinner } from "./ui/spinner";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { WorkspaceSurfaceHeader } from "./WorkspaceSurfaceHeader";
import { WorkspacePageContainer } from "./WorkspacePageContainer";

function reportProjectActionFailure(title: string, error: unknown) {
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description: error instanceof Error ? error.message : m(msg("An error occurred.")),
    }),
  );
}

export function ProjectsPage() {
  const gt = useGT();
  useEscapeToGoBack();
  const groups = useSettingsProjectGroups();
  const threads = useThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const manualThreadOrder = useUiStateStore((state) => state.sidebarThreadOrder);
  const projectsReady = useAllEnvironmentProjectSnapshotsReady();
  const serverConfigs = useServerConfigs();
  const { scratchWorkspaceRootFor } = useScratchProject();
  const handleNewThread = useNewThreadHandler();
  const { pinThread, unpinThread } = useThreadActions();
  const navigateTab = useConversationTabNavigation();
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pendingPin, setPendingPin] = useState<string | null>(null);
  const rows = buildProjectsPageRows(
    groups,
    threads,
    search,
    scratchWorkspaceRootFor,
    manualThreadOrder,
    delegatedUnderParent,
  );

  const newChat = (project: SidebarProjectSnapshot) => {
    void handleNewThread(scopeProjectRef(project.environmentId, project.id)).catch(
      (error: unknown) => reportProjectActionFailure(gt("Could not create chat"), error),
    );
  };
  const openProject = (project: SidebarProjectSnapshot, newTab = false) => {
    const target = {
      kind: "surface" as const,
      path: "/settings/projects" as const,
      title: project.displayName,
      search: { project: project.projectKey },
    };
    useConversationTabsStore.getState().open(target, newTab);
    void navigateTab(target);
  };
  const togglePin = async (thread: ThreadShell) => {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    setPendingPin(scopedThreadKey(ref));
    await settlePromise(async () => {
      const result = await (thread.pinnedAt == null ? pinThread(ref) : unpinThread(ref));
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        reportProjectActionFailure(
          gt("Could not update chat pin"),
          squashAtomCommandFailure(result),
        );
      }
    })
      .then((result) => {
        if (result._tag === "Failure")
          reportProjectActionFailure(
            gt("Could not update chat pin"),
            squashAtomCommandFailure(result),
          );
      })
      .finally(() => setPendingPin(null));
  };

  const projectContextMenu = async (
    project: SidebarProjectSnapshot,
    position: { x: number; y: number },
  ) => {
    try {
      const action = await showContextMenuFallback(
        [
          { id: "open-tab", label: gt("Open in new tab"), icon: "open-new-tab" },
          {
            id: "new-chat",
            label: gt("New chat"),
            icon: "message-square-plus",
            separatorBefore: true,
          },
          { id: "settings", label: gt("Project settings"), icon: "settings" },
        ],
        position,
      );
      if (action === "open-tab") openProject(project, true);
      if (action === "new-chat") newChat(project);
      if (action === "settings") openProject(project);
    } catch (error) {
      reportProjectActionFailure(gt("Could not open project actions"), error);
    }
  };

  return (
    <SidebarInset variant="standalone" className="min-h-0 overflow-hidden">
      <WorkspaceSurfaceHeader
        title={gt("Projects")}
        actions={
          <Button
            variant="outline"
            aria-label={gt("Create project")}
            onClick={() => openCommandPalette({ open: "add-project" })}
          >
            <PlusIcon />
            <T>Create project</T>
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer width="surface">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="w-60 max-w-full">
                <InputGroup>
                  <InputGroupAddon>
                    <SearchIcon className="size-4" />
                  </InputGroupAddon>
                  <InputGroupInput
                    type="search"
                    placeholder={gt("Search projects")}
                    aria-label={gt("Search projects")}
                    value={search}
                    onValueChange={setSearch}
                  />
                </InputGroup>
              </div>
            </div>
          </div>
          <div>
            <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-3 px-3 pb-3 text-xs text-muted-foreground sm:grid-cols-[minmax(0,1fr)_6rem_5.5rem]">
              <span>
                <T>Name</T>
              </span>
              <span className="inline-flex items-center gap-1">
                <T>Updated </T>
                <ArrowDownIcon className="size-3" />
              </span>
            </div>
            {!projectsReady && rows.length === 0 ? (
              <div
                role="status"
                className="flex items-center gap-2 px-3 py-5 text-sm text-muted-foreground"
              >
                <Spinner size="sm" />
                <T>Loading projects…</T>
              </div>
            ) : rows.length === 0 ? (
              <Empty>
                <EmptyMedia variant="illustration">
                  <FolderClosedIcon aria-hidden />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>
                    {search.trim() ? gt("No matching projects") : gt("No projects")}
                  </EmptyTitle>
                  <EmptyDescription>
                    {search.trim()
                      ? gt("Try a different search to find your projects.")
                      : gt("Add a project to organize your conversations.")}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              rows.map(({ project, threads: projectThreads, updatedAt }, index) => {
                const isExpanded = expanded[project.projectKey] ?? index === 0;
                const updatedDate = Number.isFinite(updatedAt)
                  ? new Date(updatedAt).toISOString()
                  : project.updatedAt;
                return (
                  <section key={project.projectKey} className="border-b border-border/60 py-2">
                    <div
                      className={cn(
                        "grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-3 rounded-xl px-3 py-3 sm:grid-cols-[minmax(0,1fr)_6rem_5.5rem]",
                        isExpanded && "bg-secondary",
                      )}
                      onDoubleClick={() => openProject(project, true)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        void projectContextMenu(project, { x: event.clientX, y: event.clientY });
                      }}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? "Collapse" : "Expand"} ${project.displayName}`}
                        onClick={() =>
                          setExpanded((previous) => ({
                            ...previous,
                            [project.projectKey]: !isExpanded,
                          }))
                        }
                        className="flex min-w-0 cursor-pointer items-center gap-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        {isExpanded ? (
                          <FolderOpenIcon className="size-4 shrink-0" />
                        ) : (
                          <FolderClosedIcon className="size-4 shrink-0" />
                        )}
                        <span className="truncate">{project.displayName}</span>
                        {isExpanded ? (
                          <ChevronDownIcon className="size-3 shrink-0" />
                        ) : (
                          <ChevronRightIcon className="size-3 shrink-0" />
                        )}
                      </button>
                      <time className="text-xs text-muted-foreground" dateTime={updatedDate}>
                        {formatRelativeTimeLabel(updatedDate)}
                      </time>
                      <div className="flex items-center justify-end gap-1">
                        <ContextMenuButton
                          variant="ghost"
                          size="icon-sm"
                          aria-label={gt("Actions for {displayName}", {
                            displayName: project.displayName,
                          })}
                          onOpen={(position) => projectContextMenu(project, position)}
                        >
                          <MoreHorizontalIcon />
                        </ContextMenuButton>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={gt("New chat in {displayName}", {
                            displayName: project.displayName,
                          })}
                          onClick={() => newChat(project)}
                        >
                          <Edit03Icon />
                        </Button>
                      </div>
                    </div>
                    {isExpanded ? (
                      <div className="pt-1 pb-2">
                        {projectThreads.length === 0 ? (
                          <p className="px-10 py-2 text-sm text-muted-foreground">
                            <T>No threads yet.</T>
                          </p>
                        ) : (
                          <SidebarOrderedList
                            ids={projectThreads.map((thread) =>
                              scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
                            )}
                            onReorder={(keys) =>
                              useUiStateStore.setState((state) => ({
                                sidebarThreadOrder: [
                                  ...keys,
                                  ...(state.sidebarThreadOrder ?? []).filter(
                                    (key) => !keys.includes(key),
                                  ),
                                ],
                              }))
                            }
                          >
                            {projectThreads.map((thread) => {
                              const threadRef = scopeThreadRef(thread.environmentId, thread.id);
                              const threadUpdatedAt = projectThreadUpdatedAt(thread);
                              return (
                                <SidebarOrderedRow
                                  key={scopedThreadKey(threadRef)}
                                  id={scopedThreadKey(threadRef)}
                                  className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-3 rounded-lg px-3 py-1 sm:grid-cols-[minmax(0,1fr)_6rem_5.5rem] hover:bg-secondary/50"
                                >
                                  <ProjectThreadLink
                                    thread={thread}
                                    projectCwd={project.workspaceRoot}
                                  />
                                  <time
                                    className="text-xs text-muted-foreground"
                                    dateTime={threadUpdatedAt}
                                  >
                                    {formatRelativeTimeLabel(threadUpdatedAt)}
                                  </time>
                                  <div className="flex justify-end">
                                    {serverConfigs.get(thread.environmentId)?.environment
                                      .capabilities.threadPinning ? (
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={`${thread.pinnedAt == null ? "Pin" : "Unpin"} ${thread.title}`}
                                        disabled={pendingPin !== null}
                                        onClick={() => void togglePin(thread)}
                                      >
                                        {thread.pinnedAt == null ? <PinIcon /> : <PinOffIcon />}
                                      </Button>
                                    ) : null}
                                  </div>
                                </SidebarOrderedRow>
                              );
                            })}
                          </SidebarOrderedList>
                        )}
                      </div>
                    ) : null}
                  </section>
                );
              })
            )}
          </div>
        </WorkspacePageContainer>
      </div>
    </SidebarInset>
  );
}

function ProjectThreadLink({ thread, projectCwd }: { thread: ThreadShell; projectCwd: string }) {
  const gt = useGT();
  const drag = useSidebarRowDrag();
  const [renamingTitle, setRenamingTitle] = useState<string | null>(null);
  const renameCommitted = useRef(false);
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const canShareWithGuest = useAtomValue(canShareWithGuestAtom(thread.environmentId));
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const target = { kind: "server" as const, threadRef };
  const navigateTab = useConversationTabNavigation();
  const open = (newTab: boolean) => {
    useConversationTabsStore.getState().open(target, newTab);
    void navigateTab(target);
  };
  const click = useConversationRowClick(
    () => open(false),
    () => open(true),
  );
  const commitRename = () => {
    if (renameCommitted.current || renamingTitle === null) return;
    renameCommitted.current = true;
    setRenamingTitle(null);
    if (!readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope)) return;
    const title = renamingTitle.trim();
    if (!title) {
      toastManager.add({ type: "warning", title: gt("Thread title cannot be empty") });
      return;
    }
    if (title === thread.title) return;
    void updateThreadMetadata({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, title },
    }).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result))
        reportProjectActionFailure(gt("Could not rename chat"), squashAtomCommandFailure(result));
    });
  };
  const { openMenu } = useThreadActionMenu({
    threadRef,
    projectCwd,
    canShareWithGuest,
    onStartRename: () => {
      renameCommitted.current = false;
      setRenamingTitle(thread.title);
    },
  });
  return (
    <div
      className="flex min-w-0 items-center gap-2"
      onContextMenu={(event) => {
        event.preventDefault();
        void openMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      {renamingTitle !== null ? (
        <Input
          autoFocus
          value={renamingTitle}
          aria-label={gt("Chat title")}
          onChange={(event) => setRenamingTitle(event.target.value)}
          onBlur={commitRename}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitRename();
            } else if (event.key === "Escape") {
              renameCommitted.current = true;
              setRenamingTitle(null);
            }
          }}
        />
      ) : (
        <Link
          to="/$environmentId/$threadId"
          params={buildThreadRouteParams(threadRef)}
          ref={drag?.setActivatorNodeRef}
          {...drag?.attributes}
          {...drag?.listeners}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            click.onClick(event);
          }}
          onDoubleClick={click.onDoubleClick}
          className="flex min-w-0 flex-1 cursor-pointer touch-none items-center gap-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <MessageCircle className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{thread.title}</span>
        </Link>
      )}
      <ContextMenuButton
        variant="ghost"
        size="icon-sm"
        aria-label={gt("Actions for {title}", { title: thread.title })}
        onOpen={openMenu}
      >
        <MoreHorizontalIcon />
      </ContextMenuButton>
    </div>
  );
}
