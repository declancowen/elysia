import { useGT, T, useMessages, part, plural } from "gt-react";
import { CONNECTIONS_ENABLED, SINGLE_PROVIDER_UI } from "@elysiatools/contracts/forkPolicy";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { isElectron } from "~/env";
import { useCodeWorkspace } from "~/hooks/useSettings";
import {
  CircleAlertIcon,
  ArchiveIcon,
  ActivityIcon,
  FileDiffIcon,
  FolderIcon,
  GlobeIcon,
  InfoIcon,
  KeyRoundIcon,
  ShieldIcon,
  MicIcon,
  PaletteIcon,
  SearchIcon,
  Settings2Icon,
  SmartphoneIcon,
  CpuIcon,
  MessagesSquareIcon,
  ListTreeIcon,
  FolderGit2Icon,
  WrenchIcon,
  ClockIcon,
  FlaskConicalIcon,
  GitBranchIcon,
  HardDriveIcon,
  KeyboardIcon,
  Link2Icon,
  Plug2Icon,
  ScanIcon,
  XIcon,
} from "~/icons";
import { useConversationTabsStore } from "../../conversationTabsStore";
import { useConversationRowClick } from "../../hooks/useConversationRowClick";
import { useConversationTabNavigation } from "../../hooks/useConversationTabNavigation";
import { readLocalApi } from "../../localApi";
import { toastManager } from "../ui/toast";
import { resolveEventKeys } from "@elysiatools/shared/keybindings";

import { SidebarChromeHeader, SidebarUtilityMenu } from "../sidebar/SidebarChrome";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { PickerRowContent } from "../ui/picker-row-content";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarInput,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebarVisibility,
} from "../ui/sidebar";
import { scrollToSettingsTarget } from "./settingsLayout";
import { validateSettingsScopeSearch, type SettingsScopeSearch } from "./settingsScope";
import { useSettingsSectionPrefetch } from "./useSettingsSectionPrefetch";
import {
  isSettingsOverviewVisible,
  revealSettingsSearchTarget,
  searchSettings,
  SETTINGS_SECTION_LABELS,
  type SettingsPath,
  type SettingsSearchItem,
} from "./settingsSearch";
import {
  useAvailableSettingsSearchItems,
  useHasSecretProvidersEnvironment,
} from "./useAvailableSettingsSearchItems";
import { isSettingsPathVisibleInWorkspace } from "./settingsWorkspace";
import { useAtomValue } from "@effect/atom-react";
import { mcpFailuresByEnvironmentAtom } from "../../state/presentation";
import { workspaceAreaProps } from "../../lib/workspaceFocus";

const SnapShotIcon = ScanIcon;

const ElysiaConnectSidebarSignIn = lazy(() =>
  import("../clerk/ElysiaConnectSidebarSignIn").then((module) => ({
    default: module.ElysiaConnectSidebarSignIn,
  })),
);
const ElysiaConnectSidebarAvatar = lazy(() =>
  import("../clerk/ElysiaConnectSidebarSignIn").then((module) => ({
    default: module.ElysiaConnectSidebarAvatar,
  })),
);

const SETTINGS_SECTION_ICONS: Readonly<
  Record<SettingsPath, ComponentType<{ className?: string }>>
> = {
  "/settings/general": Settings2Icon,
  "/settings/diagnostics": ActivityIcon,
  "/settings/voice": MicIcon,
  "/settings/appearance": PaletteIcon,
  "/settings/projects": FolderIcon,
  "/settings/keybindings": KeyboardIcon,
  "/settings/snap-shot": SnapShotIcon,
  "/settings/providers": CpuIcon,
  "/settings/mcp": Plug2Icon,
  "/settings/tools": WrenchIcon,
  "/settings/browser": GlobeIcon,
  "/settings/devices": SmartphoneIcon,
  "/settings/scheduled-tasks": ClockIcon,
  "/settings/source-control": GitBranchIcon,
  "/settings/worktrees": FolderGit2Icon,
  "/settings/maintenance": HardDriveIcon,
  "/settings/connections": Link2Icon,
  "/settings/labs": FlaskConicalIcon,
  "/settings/about": InfoIcon,
  "/settings/chat": MessagesSquareIcon,
  "/settings/threads": ListTreeIcon,
  "/settings/diffs": FileDiffIcon,
  "/settings/access": ShieldIcon,
  "/settings/secrets": KeyRoundIcon,
  "/settings/archived": ArchiveIcon,
};

const SETTINGS_NAV_ITEMS: ReadonlyArray<{
  label: (typeof SETTINGS_SECTION_LABELS)[SettingsPath];
  to: SettingsPath;
  icon: ComponentType<{ className?: string }>;
}> = (Object.keys(SETTINGS_SECTION_LABELS) as SettingsPath[])
  .filter((to) => to !== "/settings/diagnostics")
  .map((to) => ({
    to,
    label: SETTINGS_SECTION_LABELS[to],
    icon: SETTINGS_SECTION_ICONS[to],
  }));

function scrollResultIntoView(row: HTMLElement | null) {
  row?.scrollIntoView({ block: "nearest" });
}

function SettingsSectionIcon({ to }: { to: SettingsPath }) {
  const Icon = SETTINGS_SECTION_ICONS[to];
  return <Icon className="mt-0.5 size-3.5 shrink-0 text-sidebar-foreground" />;
}

function SettingsTabButton({
  to,
  label,
  isActive,
  onClick,
  scopeSearch,
  children,
}: {
  to: SettingsPath;
  label: string;
  isActive: boolean;
  onClick: () => void;
  scopeSearch: SettingsScopeSearch;
  children: ReactNode;
}) {
  const gt = useGT();
  const navigateTab = useConversationTabNavigation();
  const openInTab = () => {
    const target =
      to === "/settings/scheduled-tasks"
        ? { kind: "scheduled" as const, selection: { kind: "empty" as const } }
        : { kind: "surface" as const, path: to, title: label, search: scopeSearch };
    useConversationTabsStore.getState().open(target, true);
    void navigateTab(target);
  };
  const click = useConversationRowClick(onClick, openInTab);
  return (
    <SidebarMenuButton
      isActive={isActive}
      {...click}
      onContextMenu={(event) => {
        event.preventDefault();
        void readLocalApi()
          ?.contextMenu.show(
            [{ id: "open-tab", label: gt`Open in new tab`, icon: "open-new-tab" }],
            {
              x: event.clientX,
              y: event.clientY,
            },
          )
          .then((action) => {
            if (action === "open-tab") openInTab();
          })
          .catch(() => toastManager.add({ type: "error", title: gt`Could not open the tab menu` }));
      }}
    >
      {children}
    </SidebarMenuButton>
  );
}

export function SettingsSidebarNav({
  pathname,
  preview = false,
}: {
  pathname: string;
  preview?: boolean;
}) {
  const codeWorkspace = useCodeWorkspace();
  const gt = useGT();
  const m = useMessages();
  const navArea = workspaceAreaProps("settings-nav", 0, gt`Settings sections`);
  const navigate = useNavigate();
  const preloadSection = useSettingsSectionPrefetch();
  const currentHash = useLocation({ select: (location) => location.hash });
  const scopeSearch = useLocation({
    select: (location) => validateSettingsScopeSearch(location.search),
  });
  const hasSecretProvidersEnvironment = useHasSecretProvidersEnvironment();
  const mcpIssues = useAtomValue(mcpFailuresByEnvironmentAtom);
  const navItems = SETTINGS_NAV_ITEMS.filter(
    (item) =>
      (CONNECTIONS_ENABLED || !["/settings/connections", "/settings/access"].includes(item.to)) &&
      (!SINGLE_PROVIDER_UI || item.to !== "/settings/scheduled-tasks") &&
      (item.to !== "/settings/secrets" || hasSecretProvidersEnvironment) &&
      isSettingsPathVisibleInWorkspace(item.to, codeWorkspace) &&
      (item.to !== "/settings/projects" || isSettingsOverviewVisible(scopeSearch)),
  );
  const sidebarVisible = useSidebarVisibility();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [searchVisible, setSearchVisible] = useState(false);
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const [scrollActiveResult, setScrollActiveResult] = useState(true);
  const searchableItems = useAvailableSettingsSearchItems();
  const results = searchSettings(query, searchableItems, m);
  const isSearching = query.trim().length > 0;
  const hasResults = results.length > 0;
  const maxResultIndex = Math.max(results.length - 1, 0);
  // Persist the clamp so a shrink-then-recover of results keeps the clamped highlight.
  if (activeResultIndex > maxResultIndex) {
    setScrollActiveResult(true);
    setActiveResultIndex(maxResultIndex);
  }

  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Keeps the keyboard-selected settings search row visible in the DOM scroll container.
  useEffect(() => {
    const result = results[activeResultIndex];
    if (!result) return;
    document
      .getElementById(`${searchId}-result-${result.id}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeResultIndex, results, searchId]);

  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Owns the document keyboard listener that opens and focuses the sidebar search.
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || (!preview && !sidebarVisible)) return;
      const eventKeys = resolveEventKeys(event);
      const isFindShortcut =
        eventKeys.has("f") && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
      // Shift is allowed only when the layout types "/" with it (German Shift+7); Shift on
      // the physical Slash key types "?" or "," instead.
      const isSlashShortcut =
        eventKeys.has("/") &&
        (event.key === "/" || !event.shiftKey) &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey;
      if (!isFindShortcut && !isSlashShortcut) return;

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ((isSlashShortcut &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)) ||
          target.closest(
            '[role="dialog"]:not([data-app-modal]), [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal]), [data-context-menu="true"], [data-keybinding-capture]',
          ) !== null)
      ) {
        return;
      }

      event.preventDefault();
      setSearchVisible(true);
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [preview, sidebarVisible]);

  const handleSectionClick = (to: SettingsPath) => {
    void navigate({
      to,
      hash: "",
      replace: true,
      hashScrollIntoView: false,
    });
  };

  const clearSearch = () => {
    setQuery("");
    setScrollActiveResult(true);
    setActiveResultIndex(0);
  };
  const handleSearchResultClick = (item: SettingsSearchItem) => {
    clearSearch();
    setSearchVisible(false);
    const targetId = item.targetId ?? item.id;
    revealSettingsSearchTarget(targetId);
    if (pathname === item.to && currentHash.replace(/^#/, "") === targetId) {
      scrollToSettingsTarget(targetId);
      return;
    }
    void navigate({
      to: item.to,
      hash: targetId,
      replace: true,
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true },
    });
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && (query || event.repeat)) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      searchInputRef.current?.focus();
      return;
    }
    if (results.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (activeResultIndex + 1) % results.length;
      setScrollActiveResult(true);
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadSection(result.to);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = (activeResultIndex - 1 + results.length) % results.length;
      setScrollActiveResult(true);
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadSection(result.to);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const result = results[activeResultIndex];
      if (result) handleSearchResultClick(result);
    }
  };

  return (
    <>
      <SidebarChromeHeader
        isElectron={isElectron}
        title={gt`Settings`}
        search={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={gt`Search settings`}
            aria-expanded={searchVisible}
            onClick={() => {
              setSearchVisible(!searchVisible);
              clearSearch();
            }}
          >
            <SearchIcon />
          </Button>
        }
      />
      <SidebarContent {...navArea} className="overflow-x-hidden">
        <SidebarGroup>
          <div className="flex flex-col gap-2">
            {searchVisible ? (
              <div
                className="flex h-8 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                onKeyDown={(event) => {
                  if (event.target !== searchInputRef.current && event.key === "Escape")
                    handleSearchKeyDown(event);
                }}
              >
                <SearchIcon className="size-4 shrink-0 text-sidebar-foreground" />
                <SidebarInput
                  ref={searchInputRef}
                  autoFocus
                  nativeInput
                  type="text"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.currentTarget.value);
                    setScrollActiveResult(true);
                    setActiveResultIndex(0);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={gt`Search`}
                  aria-label={gt`Search settings`}
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={isSearching && hasResults}
                  aria-controls={isSearching && hasResults ? `${searchId}-results` : undefined}
                  aria-activedescendant={
                    isSearching && results[activeResultIndex]
                      ? `${searchId}-result-${results[activeResultIndex].id}`
                      : undefined
                  }
                  className="min-w-0 flex-1"
                />
                {isSearching ? (
                  <Button
                    type="button"
                    size="icon-micro"
                    variant="ghost"
                    className="shrink-0"
                    aria-label={gt`Clear settings search`}
                    onClick={() => {
                      clearSearch();
                      searchInputRef.current?.focus();
                    }}
                  >
                    <XIcon className="size-3" />
                  </Button>
                ) : (
                  <Kbd>/</Kbd>
                )}
              </div>
            ) : null}
            {!isSearching
              ? mcpIssues.map(({ environmentId, label, failures }) => {
                  const count = new Set(
                    failures.map(({ definedBy, projectId, name }) =>
                      JSON.stringify([definedBy, projectId, name]),
                    ),
                  ).size;
                  const message = gt`${plural(
                    { count },
                    {
                      one: part`${{ count }} MCP server needs attention`,
                      other: part`${{ count }} MCP servers need attention`,
                    },
                  )}`;
                  return (
                    <SidebarMenu key={environmentId}>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          size="lg"
                          aria-label={mcpIssues.length > 1 ? `${message} (${label})` : message}
                          onClick={() => {
                            void navigate({
                              to: "/settings/tools",
                              search: { machine: environmentId },
                              replace: true,
                            });
                          }}
                        >
                          <span className="shrink-0 text-warning">
                            <CircleAlertIcon className="size-4" />
                          </span>
                          <span className="min-w-0 text-xs">
                            <span className="block whitespace-normal leading-tight">{message}</span>
                            {mcpIssues.length > 1 ? (
                              <span className="block truncate text-muted-foreground">{label}</span>
                            ) : null}
                          </span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    </SidebarMenu>
                  );
                })
              : null}
            {isSearching && results.length === 0 ? (
              <p
                role="status"
                className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground"
              >
                <T>No settings found</T>
              </p>
            ) : null}
            {isSearching ? (
              <SidebarMenu
                id={hasResults ? `${searchId}-results` : undefined}
                role={hasResults ? "listbox" : undefined}
                aria-label={hasResults ? gt`Settings search results` : undefined}
              >
                {results.map((item, index) => (
                  <SidebarMenuItem
                    key={item.id}
                    role="presentation"
                    ref={
                      scrollActiveResult && index === activeResultIndex
                        ? scrollResultIntoView
                        : undefined
                    }
                  >
                    <SidebarMenuButton
                      id={`${searchId}-result-${item.id}`}
                      role="option"
                      aria-selected={index === activeResultIndex}
                      tabIndex={-1}
                      size="sm"
                      isActive={index === activeResultIndex}
                      className="h-auto min-h-10"
                      onMouseMove={() => {
                        setScrollActiveResult(false);
                        setActiveResultIndex(index);
                      }}
                      onPointerEnter={() => preloadSection(item.to)}
                      onClick={() => handleSearchResultClick(item)}
                    >
                      <PickerRowContent
                        icon={<SettingsSectionIcon to={item.to} />}
                        title={
                          <span className="truncate text-sm font-medium text-sidebar-foreground">
                            {m(item.title)}
                          </span>
                        }
                        description={
                          <span className="truncate text-2xs text-sidebar-muted-foreground/75">
                            {m(SETTINGS_SECTION_LABELS[item.to])}
                          </span>
                        }
                      />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            ) : (
              <SidebarMenu>
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const detailParent =
                    pathname === "/settings/diagnostics"
                      ? "/settings/maintenance"
                      : pathname === "/settings/open-source-licenses"
                        ? "/settings/about"
                        : null;
                  const isActive =
                    detailParent === item.to ||
                    pathname === item.to ||
                    pathname.startsWith(`${item.to}/`);
                  return (
                    <SidebarMenuItem key={item.to}>
                      <SettingsTabButton
                        to={item.to}
                        label={m(item.label)}
                        scopeSearch={scopeSearch}
                        isActive={isActive}
                        onClick={() => handleSectionClick(item.to)}
                      >
                        <Icon />
                        <span className="truncate">{m(item.label)}</span>
                      </SettingsTabButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            )}
          </div>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        {CONNECTIONS_ENABLED ? (
          <Suspense fallback={null}>
            <ElysiaConnectSidebarSignIn />
          </Suspense>
        ) : null}
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <SidebarUtilityMenu />
          </div>
          {CONNECTIONS_ENABLED ? (
            <Suspense fallback={null}>
              <ElysiaConnectSidebarAvatar />
            </Suspense>
          ) : null}
        </div>
      </SidebarFooter>
    </>
  );
}
