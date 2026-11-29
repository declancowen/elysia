import { getEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { type HistoryDirection } from "../../navigationHistory";
import { useCanNavigateHistory } from "../../navigationHistory";
import { ArrowRightIcon } from "~/icons";
import { navigateHistory } from "../../navigationHistory";
import { useAtomValue } from "@effect/atom-react";
import { SINGLE_PROVIDER_UI } from "@elysiatools/contracts";
import { Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactNode, memo } from "react";
import { T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  BriefcaseIcon,
  BubblesIcon,
  ChartNoAxesColumnIncreasingIcon,
  ClockIcon,
  Code2,
  Columns2Icon,
  Files01Icon,
  FolderIcon,
  Home,
  PanelLeftIcon,
  Plug2Icon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
  TaskEdit02Icon,
} from "~/icons";
import { useConversationTabsStore, type ConversationTabTarget } from "../../conversationTabsStore";
import { useConversationRowClick } from "../../hooks/useConversationRowClick";
import {
  useConversationSectionNavigation,
  useConversationTabNavigation,
} from "../../hooks/useConversationTabNavigation";
import { shortcutLabelForCommand } from "../../keybindings";
import { readLocalApi } from "../../localApi";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { toastManager } from "../ui/toast";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";
import { useScratchProject } from "../../hooks/useScratchProject";
import { updateClientSettings, useClientSettings, useCodeWorkspace } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import {
  useEnvironments,
  usePrimaryEnvironmentId,
  useIssuesSupported,
} from "../../state/environments";
import {
  agentSidebarActiveForPath,
  setAgentSidebarActive,
  useAgentSidebarStore,
} from "../agents/agentSidebarStore";
import { ElysiaWordmark } from "../Icons";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";

import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { CommandDialogTrigger } from "../ui/command";
import { Kbd } from "../ui/kbd";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { readIssueListPreferences } from "../issue/issueListPreferences";

import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { useRecentThreadsExpansion } from "./RecentThreadsHeader";
import { useSidebarHoverPreview, type SidebarHoverSection } from "./SidebarHoverPreview";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
  search,
  title,
}: {
  isElectron: boolean;
  search?: ReactNode;
  title?: string;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = getEnvironmentIdentificationMode();
  const gt = useGT();
  const backdropVariant = resolveSidebarStageBackdropVariant(
    stageLabel,
    SINGLE_PROVIDER_UI ? "none" : environmentIdentificationMode,
  );
  const pillLabel =
    !SINGLE_PROVIDER_UI && environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
    <div
      className={cn(
        "@container/sidebar-header relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 px-3",
        SINGLE_PROVIDER_UI ? "md:h-11" : "md:px-0",
        isElectron && !SINGLE_PROVIDER_UI && "drag-region",
      )}
    >
      {backdropVariant ? <SidebarStageBackdrop variant={backdropVariant} /> : null}
      <SidebarTrigger
        // Over the stage artwork: the media viewer's control-on-imagery treatment.
        variant={backdropVariant ? "media-navigation" : "ghost"}
        className="relative top-auto z-10 translate-y-0 md:hidden"
      />
      <div
        className={cn(
          "@container/sidebar-brand relative z-10 flex min-w-0 flex-1 items-center gap-2",
          !SINGLE_PROVIDER_UI && "md:ml-[var(--workspace-titlebar-content-left)]",
        )}
      >
        {SINGLE_PROVIDER_UI ? (
          <h2 className="min-w-0 flex-1 truncate pl-1.5 text-base font-medium">
            {title ?? "Workspace"}
          </h2>
        ) : (
          <SidebarBrand onBackdrop={backdropVariant !== null} />
        )}
        <div
          className={cn(
            "[-webkit-app-region:no-drag] flex items-center justify-end gap-1",
            SINGLE_PROVIDER_UI ? "shrink-0" : "min-w-0 flex-1",
          )}
        >
          {search}
          {SINGLE_PROVIDER_UI && !title ? <SidebarThreadViewSwitcher /> : null}
        </div>
      </div>
      {pillLabel ? (
        <Badge
          className="relative z-10 ml-1 hidden @[15rem]/sidebar-header:inline-flex"
          data-environment-identification="pill"
          size="sm"
          variant="secondary"
        >
          {pillLabel}
        </Badge>
      ) : null}
    </div>
  );
});

function SidebarThreadViewSwitcher() {
  const projectSidebar = useClientSettings((settings) => settings.legacySidebarEnabled);
  const label = projectSidebar ? "Switch to Thread view" : "Switch to Project view";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            onClick={() => void updateClientSettings({ legacySidebarEnabled: !projectSidebar })}
          >
            {projectSidebar ? <Columns2Icon /> : <PanelLeftIcon />}
          </Button>
        }
      />
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}

// Measures the brand at its titlebar inset, plus the header's right padding and the
// sidebar border, so the sidebar minimum follows font size, zoom and macOS window controls.
export function SidebarBrandWidthProbe({
  onWidthChange,
}: {
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex">
        <ElysiaWordmark aria-label="Elysia" className="h-5 w-auto shrink-0" />
      </div>
    </div>
  );
}

function HistoryNavigationButton({
  direction,
  onBackdrop,
}: {
  direction: HistoryDirection;
  onBackdrop: boolean;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt("Go back") : gt("Go forward");
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          aria-label={label}
          className={cn(
            "[-webkit-app-region:no-drag]",
            onBackdrop && "relative top-auto translate-y-0",
          )}
          disabled={!enabled}
          onClick={() => navigateHistory(direction)}
          size="icon-sm"
          variant={onBackdrop ? "media-navigation" : "ghost"}
        />
      }
      label={
        <>
          {label}
          {shortcutLabel ? ` (${shortcutLabel})` : ""}
        </>
      }
      side="bottom"
    >
      <Icon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}

function SidebarBrand({ onBackdrop }: { onBackdrop: boolean }) {
  const gt = useGT();
  return (
    <Link
      aria-label="Go to threads"
      className={cn(
        "relative z-10 h-7 w-fit shrink-0 items-center rounded-md outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset",
        SINGLE_PROVIDER_UI ? "flex" : "hidden md:@[10rem]/sidebar-brand:flex",
        onBackdrop ? "text-white" : "text-foreground",
      )}
      to="/"
      onClick={() => setAgentSidebarActive(false)}
    >
      <ElysiaWordmark aria-label="Elysia" className="h-5 w-auto shrink-0" />
    </Link>
  );
}

export function SidebarCommandShortcut({
  shortcutLabel,
}: {
  shortcutLabel?: string | null | undefined;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const label = shortcutLabel ?? shortcutLabelForCommand(keybindings, "commandPalette.toggle");
  return label ? (
    <CommandDialogTrigger
      render={<Button variant="ghost" size="xs" aria-label="Open command palette" />}
    >
      <Kbd>{label}</Kbd>
    </CommandDialogTrigger>
  ) : null;
}

export function SidebarHeaderSearch({ shortcutLabel }: { shortcutLabel?: string | null }) {
  return (
    <div className="flex items-center gap-1">
      <SidebarCommandShortcut shortcutLabel={shortcutLabel} />
      <CommandDialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Search"
            data-testid="command-palette-trigger"
          />
        }
      >
        <SearchIcon />
      </CommandDialogTrigger>
    </div>
  );
}

export function SidebarNewChatButton({ iconOnly = false }: { iconOnly?: boolean }) {
  const environmentId = usePrimaryEnvironmentId();
  const { scratchEnvironmentId, startScratchThread } = useScratchProject();
  const { setExpanded } = useRecentThreadsExpansion();
  const { isMobile, setOpenMobile } = useSidebar();
  const target = scratchEnvironmentId(environmentId);
  const createChat = () => {
    if (target === null) return;
    setExpanded(true);
    if (isMobile) setOpenMobile(false);
    void startScratchThread(target);
  };
  if (iconOnly)
    return (
      <Button
        variant="ghost-muted"
        size="icon-sm"
        aria-label="New chat"
        disabled={target === null}
        onClick={createChat}
      >
        <SquarePenIcon />
      </Button>
    );
  return (
    <SidebarMenuButton aria-label="New chat" disabled={target === null} onClick={createChat}>
      <SquarePenIcon />
      <span>New chat</span>
    </SidebarMenuButton>
  );
}

function SidebarUtilityItem({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton aria-label={label} onClick={onClick} size="icon">
            {icon}
          </SidebarMenuButton>
        }
        label={label}
      />
    </SidebarMenuItem>
  );
}

export const SidebarUtilityMenu = memo(function SidebarUtilityMenu() {
  const codeWorkspace = useCodeWorkspace();
  const navigate = useNavigate();
  const projectSidebar = useClientSettings((settings) => settings.legacySidebarEnabled);
  const navigateToMainApp = useNavigateToMainApp();
  const navigateToTabSection = useConversationSectionNavigation();
  const { isMobile, setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const isOnUtilityPage = isSidebarUtilityPage(pathname);
  const isOnSettingsPage =
    pathname === "/settings" ||
    pathname.startsWith("/settings/") ||
    pathname.startsWith("/projects/");
  const hideWorkspaceControls = isOnSettingsPage || pathname === "/usage";
  const { environments } = useEnvironments();
  // The page reads every connected server, so one of them offering pull requests is enough for
  // the link to lead somewhere.
  const pullRequestsSupported = environments.some(
    (environment) => environment.serverConfig?.environment.capabilities.pullRequests === true,
  );
  const gt = useGT();
  const issuesSupported = useIssuesSupported();
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    if (SINGLE_PROVIDER_UI && navigateToTabSection("pull-requests")) return;
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    if (SINGLE_PROVIDER_UI && navigateToTabSection("workspace")) return;
    void navigateToMainApp();
  };

  return (
    <SidebarMenu
      className={cn("flex-row items-center justify-between", SINGLE_PROVIDER_UI && "md:hidden")}
    >
      {isOnUtilityPage ? (
        <SidebarMenuItem className="min-w-0 flex-1">
          <SidebarMenuButton onClick={handleBackClick}>
            <ArrowLeftIcon />
            <span>
              <T>Back</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ) : null}
      {!isOnSettingsPage ? (
        <SidebarUtilityItem
          icon={<SettingsIcon />}
          label="Settings"
          onClick={handleSettingsClick}
        />
      ) : null}
      {!hideWorkspaceControls ? (
        <SidebarUtilityItem
          icon={codeWorkspace ? <Code2 /> : <BriefcaseIcon />}
          label={
            codeWorkspace ? "Code workspace · Switch to Work" : "Work workspace · Switch to Code"
          }
          onClick={() => {
            void updateClientSettings({ workspaceMode: codeWorkspace ? "work" : "code" });
          }}
        />
      ) : null}
      {!isOnUtilityPage ? (
        <>
          <SidebarUtilityItem
            icon={<ChartNoAxesColumnIncreasingIcon />}
            label="Stats"
            onClick={handleUsageClick}
          />
        </>
      ) : null}
      {!hideWorkspaceControls ? (
        <SidebarUtilityItem
          icon={projectSidebar ? <Columns2Icon /> : <PanelLeftIcon />}
          label={projectSidebar ? "Switch to Thread view" : "Switch to Project view"}
          onClick={() => {
            void updateClientSettings({ legacySidebarEnabled: !projectSidebar });
          }}
        />
      ) : null}
      {!isOnUtilityPage && codeWorkspace && pullRequestsSupported ? (
        <SidebarUtilityItem
          icon={<PullRequestGlyph.pullRequest />}
          label="Pull Requests"
          onClick={handlePullRequestsClick}
        />
      ) : null}
      <SidebarUpdatePill />
    </SidebarMenu>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  showUndoNotice = true,
}: {
  showUndoNotice?: boolean;
}) {
  const { isMobile } = useSidebar();
  return (
    <SidebarFooter>
      {showUndoNotice ? <SidebarThreadUndoNotice /> : null}
      {!SINGLE_PROVIDER_UI ? <SidebarProviderUpdatePill /> : null}
      <SidebarUpdateArchitectureWarning />
      {!SINGLE_PROVIDER_UI || isMobile ? <SidebarUtilityMenu /> : null}
    </SidebarFooter>
  );
});

function AppRailButton({
  label,
  icon,
  active = false,
  onClick,
  onIntent,
  tabTarget,
  hoverSection,
}: {
  label: string;
  icon: ReactNode;
  active?: boolean;
  onClick: () => void;
  onIntent?: () => void;
  tabTarget?: ConversationTabTarget | undefined;
  hoverSection?: SidebarHoverSection;
}) {
  const navigateTab = useConversationTabNavigation();
  const hover = useSidebarHoverPreview();
  const openInTab = () => {
    if (!tabTarget) return onClick();
    useConversationTabsStore.getState().open(tabTarget, true);
    void navigateTab(tabTarget);
  };
  const click = useConversationRowClick(onClick, openInTab);
  return (
    <Tooltip open={hoverSection && hover?.section === hoverSection ? false : undefined}>
      <TooltipTrigger
        render={
          <Button
            aria-label={label}
            aria-current={active ? "page" : undefined}
            size="icon-xl"
            variant={active ? "secondary" : "ghost-muted"}
            {...(tabTarget ? click : { onClick })}
            onContextMenu={
              tabTarget
                ? (event) => {
                    event.preventDefault();
                    void readLocalApi()
                      ?.contextMenu.show(
                        [{ id: "open-tab", label: "Open in new tab", icon: "open-new-tab" }],
                        {
                          x: event.clientX,
                          y: event.clientY,
                        },
                      )
                      .then((action) => {
                        if (action === "open-tab") openInTab();
                      })
                      .catch(() =>
                        toastManager.add({ type: "error", title: "Could not open the tab menu" }),
                      );
                  }
                : undefined
            }
            onPointerEnter={() => {
              onIntent?.();
              if (hoverSection) hover?.enter(hoverSection);
            }}
            onPointerLeave={hoverSection ? hover?.leave : undefined}
            onPointerDown={hoverSection ? hover?.close : undefined}
            onFocus={onIntent}
          >
            {icon}
          </Button>
        }
      />
      <TooltipPopup side="right">{label}</TooltipPopup>
    </Tooltip>
  );
}

export const AppNavigationRail = memo(function AppNavigationRail() {
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const router = useRouter();
  const navigateToMainApp = useNavigateToMainApp();
  const navigateToTabSection = useConversationSectionNavigation();
  const pathname = useLocation({ select: (location) => location.pathname });
  const codeWorkspace = useCodeWorkspace();
  const editingAgent = useLocation({
    select: (location) =>
      location.pathname === "/agents" &&
      (location.search.create === true || Boolean(location.search.projectId)),
  });
  const agentSidebarSelected = useAgentSidebarStore((state) => state.active);
  const agentsActive = agentSidebarActiveForPath(pathname, agentSidebarSelected, editingAgent);
  const { environments } = useEnvironments();
  const pullRequestsSupported = environments.some(
    (environment) => environment.serverConfig?.environment.capabilities.pullRequests === true,
  );

  return (
    <aside
      aria-label="App navigation"
      className="relative z-20 hidden w-[var(--app-navigation-rail-width)] shrink-0 flex-col items-center justify-between gap-2 bg-sidebar pt-2 md:flex"
    >
      <nav aria-label="Workspace pages" className="flex flex-col items-center gap-2">
        <AppRailButton
          label="Workspace"
          hoverSection="workspace"
          icon={<Home className="size-5" />}
          active={
            !agentsActive &&
            !isSidebarUtilityPage(pathname) &&
            pathname !== "/agents" &&
            !pathname.startsWith("/agents/")
          }
          onClick={() => {
            setAgentSidebarActive(false);
            if (navigateToTabSection("workspace")) return;
            void navigateToMainApp();
          }}
        />
        <AppRailButton
          label="Agents"
          hoverSection="agents"
          tabTarget={{ kind: "surface", path: "/agents", title: "Agents" }}
          onIntent={() => void router.preloadRoute({ to: "/agents", search: {} })}
          icon={<BubblesIcon className="size-5" />}
          active={agentsActive}
          onClick={() => {
            setAgentSidebarActive(true);
            if (navigateToTabSection("agents")) return;
            void navigate({ to: "/agents", search: {} });
          }}
        />
        <AppRailButton
          label="Pages"
          hoverSection="pages"
          tabTarget={
            environmentId ? { kind: "page", environmentId, id: null, title: "Pages" } : undefined
          }
          icon={<Files01Icon className="size-5" />}
          active={pathname === "/pages" || pathname.startsWith("/pages/")}
          onIntent={() => void router.preloadRoute({ to: "/pages" })}
          onClick={() => {
            setAgentSidebarActive(false);
            if (navigateToTabSection("pages")) return;
            void navigate({ to: "/pages" });
          }}
        />
        <AppRailButton
          label="Tasks"
          hoverSection="tasks"
          tabTarget={
            environmentId ? { kind: "task", environmentId, id: null, title: "Tasks" } : undefined
          }
          icon={<TaskEdit02Icon className="size-5" />}
          active={pathname === "/tasks"}
          onIntent={() => void router.preloadRoute({ to: "/tasks", search: {} })}
          onClick={() => {
            setAgentSidebarActive(false);
            if (navigateToTabSection("tasks")) return;
            void navigate({ to: "/tasks", search: {} });
          }}
        />
        <AppRailButton
          label="Scheduled"
          hoverSection="scheduled"
          tabTarget={{ kind: "scheduled", selection: { kind: "empty" } }}
          onIntent={() => void router.preloadRoute({ to: "/settings/scheduled-tasks" })}
          icon={<ClockIcon className="size-5" />}
          active={pathname === "/settings/scheduled-tasks"}
          onClick={() => {
            setAgentSidebarActive(false);
            if (navigateToTabSection("scheduled")) return;
            void navigate({ to: "/settings/scheduled-tasks" });
          }}
        />
        <AppRailButton
          label="Projects"
          hoverSection="projects"
          tabTarget={{ kind: "surface", path: "/projects", title: "Projects" }}
          onIntent={() => void router.preloadRoute({ to: "/projects" })}
          icon={<FolderIcon className="size-5" />}
          active={pathname === "/projects" || pathname.startsWith("/projects/")}
          onClick={() => {
            setAgentSidebarActive(false);
            if (navigateToTabSection("projects")) return;
            void navigate({ to: "/projects" });
          }}
        />
        {codeWorkspace && pullRequestsSupported ? (
          <AppRailButton
            label="Pull requests"
            hoverSection="pull-requests"
            onIntent={() =>
              void router.preloadRoute({
                to: "/pull-requests",
                search: readPullRequestListPreferences(),
              })
            }
            icon={<PullRequestGlyph.pullRequest className="size-5" />}
            active={pathname === "/pull-requests"}
            onClick={() => {
              setAgentSidebarActive(false);
              if (navigateToTabSection("pull-requests")) return;
              void navigate({ to: "/pull-requests", search: readPullRequestListPreferences() });
            }}
          />
        ) : null}
      </nav>
      <div aria-label="Workspace controls" className="flex flex-col items-center gap-2">
        <AppRailButton
          label="Settings"
          hoverSection="settings"
          tabTarget={{ kind: "surface", path: "/settings/general", title: "Settings" }}
          onIntent={() => void router.preloadRoute({ to: "/settings" })}
          icon={<SettingsIcon className="size-5" />}
          active={pathname.startsWith("/settings") && pathname !== "/settings/scheduled-tasks"}
          onClick={() => {
            setAgentSidebarActive(false);
            if (navigateToTabSection("settings")) return;
            void navigate({ to: "/settings" });
          }}
        />
        <AppRailButton
          label="MCP"
          tabTarget={{ kind: "surface", path: "/mcp", title: "MCP" }}
          onIntent={() => void router.preloadRoute({ to: "/mcp" })}
          icon={<Plug2Icon className="size-5" />}
          active={pathname === "/mcp"}
          onClick={() => {
            if (navigateToTabSection("mcp")) return;
            void navigate({ to: "/mcp" });
          }}
        />
        <AppRailButton
          label={
            codeWorkspace ? "Code workspace · Switch to Work" : "Work workspace · Switch to Code"
          }
          icon={codeWorkspace ? <Code2 className="size-5" /> : <BriefcaseIcon className="size-5" />}
          onClick={() =>
            void updateClientSettings({ workspaceMode: codeWorkspace ? "work" : "code" })
          }
        />
        <AppRailButton
          label="Stats"
          tabTarget={{ kind: "surface", path: "/usage", title: "Stats" }}
          onIntent={() => void router.preloadRoute({ to: "/usage" })}
          icon={<ChartNoAxesColumnIncreasingIcon className="size-5" />}
          active={pathname === "/usage"}
          onClick={() => {
            setAgentSidebarActive(false);
            if (navigateToTabSection("stats")) return;
            void navigate({ to: "/usage" });
          }}
        />
        <ul className="flex size-10 items-center justify-center">
          <SidebarUpdatePill />
        </ul>
      </div>
    </aside>
  );
});
