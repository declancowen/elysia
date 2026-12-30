import { useGT } from "gt-react";
import { HistoryIcon, SearchIcon, SquarePenIcon, XIcon } from "~/icons";
import type {
  ComponentProps,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode,
  RefObject,
} from "react";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { SidebarInput, SidebarMenuButton } from "../ui/sidebar";
import { SidebarCommandShortcut, SidebarNewChatButton } from "./SidebarChrome";
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuItemLabel, MenuSeparator } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";

import { useSearchQueryHistoryStore } from "../../searchQueryHistoryStore";
import { useStore } from "zustand";
import { textDirection } from "~/textDirection";
import {
  activeSearchResultIndex,
  searchResultElementId,
  type SearchHighlight,
} from "./SidebarSearchResults";

export interface SidebarThreadHeaderProps {
  searchFieldRef?: RefObject<HTMLDivElement | null>;
  hasProjects: boolean;
  projectScope: ReactNode;
  onNewThread: (event: ReactMouseEvent) => void;
  newThreadDisabled: boolean;
  newThreadShortcutLabel: string | null | undefined;
  newThreadInProjectShortcutLabel: string | null | undefined;
  showNewThreadInProjectHint: boolean;
}
export interface SidebarThreadSearchProps {
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  searchResultsId: string;
  searchFieldRef?: RefObject<HTMLDivElement | null>;
  shortcutLabel?: string | null;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSearchFocus: () => void;
  onSearchKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  searchResultKeys: ReadonlyArray<string>;
  searchHighlight: SearchHighlight;
  onClearSearch: () => void;
}
export function SidebarThreadSearch({
  open,
  onOpenChange,
  searchResultsId,
  searchFieldRef,
  shortcutLabel,
  searchInputRef,
  searchQuery,
  onSearchQueryChange,
  onSearchFocus,
  onSearchKeyDown,
  isSearching,
  searchResultKeys,
  searchHighlight,
  onClearSearch,
}: SidebarThreadSearchProps) {
  const gt = useGT();
  const history = useSearchQueryHistoryStore();
  return (
    <div ref={searchFieldRef} className="flex h-8 items-center gap-1">
      <SidebarCommandShortcut shortcutLabel={shortcutLabel} />
      <Popover
        open={open}
        onOpenChange={(nextOpen, details) => {
          if (
            !nextOpen &&
            details.reason === "outside-press" &&
            details.event.target instanceof Element &&
            details.event.target.closest("[data-sidebar-search-history]")
          ) {
            details.cancel();
            return;
          }
          onOpenChange?.(nextOpen);
        }}
      >
        <PopoverTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={gt`Search threads`} />}
        >
          <SearchIcon />
        </PopoverTrigger>
        <PopoverPopup align="start" initialFocus={searchInputRef}>
          <div className="flex w-64 items-center gap-2">
            <SidebarSearchInput
              inputRef={searchInputRef}
              query={searchQuery}
              onQueryChange={onSearchQueryChange}
              onFocus={onSearchFocus}
              onKeyDown={onSearchKeyDown}
              isSearching={isSearching}
              resultKeys={searchResultKeys}
              highlight={searchHighlight}
              resultsId={searchResultsId}
            />
            {history.queries.length > 0 ? (
              <Menu>
                <MenuTrigger
                  render={
                    <Button size="icon-xs" variant="ghost" aria-label={gt`Recent searches`} />
                  }
                >
                  <HistoryIcon />
                </MenuTrigger>
                <MenuPopup align="end" finalFocus={searchInputRef}>
                  {history.queries.map((query) => (
                    <MenuItem key={query} onClick={() => onSearchQueryChange(query)}>
                      <MenuItemLabel>{query}</MenuItemLabel>
                    </MenuItem>
                  ))}
                  <MenuSeparator />
                  <MenuItem
                    onClick={() => {
                      onSearchQueryChange("");
                      history.clear();
                    }}
                  >
                    <MenuItemLabel>{gt`Clear search history`}</MenuItemLabel>
                  </MenuItem>
                </MenuPopup>
              </Menu>
            ) : null}
            {isSearching ? (
              <Button
                type="button"
                size="icon-micro"
                variant="ghost"
                className="shrink-0"
                aria-label={gt`Clear thread search`}
                onClick={() => {
                  onClearSearch();
                  searchInputRef.current?.focus();
                }}
              >
                <XIcon className="size-3" />
              </Button>
            ) : null}
          </div>
        </PopoverPopup>
      </Popover>
    </div>
  );
}
export function SidebarThreadHeader({
  hasProjects,
  projectScope,
  onNewThread,
  newThreadDisabled,
  newThreadShortcutLabel,
  newThreadInProjectShortcutLabel,
  showNewThreadInProjectHint,
}: SidebarThreadHeaderProps) {
  const gt = useGT();
  const newThreadLabel = newThreadShortcutLabel
    ? gt`New thread (${{ shortcut: newThreadShortcutLabel }})`
    : gt`New thread`;

  return (
    <div className="isolate flex items-center gap-1">
      <div className="min-w-0 flex-1">
        <SidebarNewChatButton />
      </div>
      <div className="flex shrink-0 items-center">
        {hasProjects ? projectScope : null}
        <SidebarHeaderIconButton
          label={gt`New thread`}
          tooltip={
            showNewThreadInProjectHint ? (
              <span className="flex flex-col gap-0.5">
                <span>{newThreadLabel}</span>
                <span className="text-muted-foreground">
                  {newThreadInProjectShortcutLabel
                    ? gt`New thread in current project: Shift+click (${{ shortcut: newThreadInProjectShortcutLabel }})`
                    : gt`New thread in current project: Shift+click`}
                </span>
              </span>
            ) : (
              newThreadLabel
            )
          }
          disabled={newThreadDisabled}
          onClick={onNewThread}
        >
          <SquarePenIcon />
        </SidebarHeaderIconButton>
      </div>
    </div>
  );
}

/** The part of the header that follows the highlighted result. */
function SidebarSearchInput({
  inputRef,
  resultsId,
  ...props
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  resultsId: string;
  query: string;
  onQueryChange: (value: string) => void;
  onFocus: () => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  resultKeys: ReadonlyArray<string>;
  highlight: SearchHighlight;
}) {
  const gt = useGT();
  const activeIndex = useStore(props.highlight, ({ key }) =>
    activeSearchResultIndex(props.resultKeys, key, !props.isSearching),
  );
  const resultsVisible = props.resultKeys.length > 0;
  return (
    <SidebarInput
      ref={inputRef}
      nativeInput
      type="search"
      dir={textDirection(props.query) ?? "auto"}
      value={props.query}
      onChange={(event) => props.onQueryChange(event.currentTarget.value)}
      onFocus={props.onFocus}
      onKeyDown={props.onKeyDown}
      placeholder={gt({ context: "search field placeholder" })`Search`}
      aria-label={gt`Search threads`}
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={resultsVisible}
      aria-controls={resultsVisible ? resultsId : undefined}
      aria-activedescendant={
        resultsVisible && activeIndex >= 0 ? searchResultElementId(activeIndex) : undefined
      }
      className="min-w-0 flex-1"
    />
  );
}

export function SidebarHeaderIconButton({
  label,
  tooltip = label,
  className,
  children,
  ...rest
}: {
  label: string;
  tooltip?: ReactNode;
  className?: string | undefined;
  children?: ReactNode;
} & Omit<
  ComponentProps<typeof SidebarMenuButton>,
  "children" | "className" | "tooltip" | "isActive" | "aria-label"
>) {
  return (
    <SharedTooltipTrigger
      render={
        <SidebarMenuButton
          size="icon"
          type="button"
          aria-label={label}
          {...rest}
          className={cn("relative size-7 shrink-0 not-pointer-fine:overflow-visible", className)}
        />
      }
      label={tooltip}
    >
      {children}
      <span
        aria-hidden
        className="absolute left-1/2 top-1/2 -z-10 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
      />
    </SharedTooltipTrigger>
  );
}
