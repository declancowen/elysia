import {
  Fragment,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { MenuRootActions } from "@base-ui/react/menu";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { type M, mSource, msg } from "gt-react";
import { focusedThreadPopout } from "./threadPopoutStore";
import { PortalContainerContext } from "./components/ui/portal-container";
import { Button } from "./components/ui/button";
import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuDisabledItem,
  MenuSeparator,
  MenuGroupLabel,
  MenuGroup,
  MenuItemDetail,
  MenuCheckboxItem,
  MenuSub,
  MenuSubTrigger,
  MenuSubPopup,
} from "./components/ui/menu";
import type { ContextMenuItem, ContextMenuSource } from "@elysiatools/contracts/ipc";
import type { AgentProfile } from "@elysiatools/contracts/agents";
import {
  AGENT_AVATAR_COLORS,
  AGENT_AVATAR_SHAPES,
  resolveAgentAvatar,
} from "@elysiatools/shared/agentAvatar";
import { AgentAvatar } from "./components/agents/AgentAvatar";
import {
  ArrowUpIcon,
  ArrowDownIcon,
  ArchiveIcon,
  BubblesIcon,
  ChannelIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleIcon,
  CircleXIcon,
  ClockIcon,
  ClipboardIcon,
  CopyIcon,
  DownloadIcon,
  Edit03Icon,
  Files01Icon,
  FolderClosedIcon,
  FolderFileStorageIcon,
  FolderIcon,
  FolderPlusIcon,
  FolderTreeIcon,
  GitBranchIcon,
  Link2Icon,
  ListTreeIcon,
  UngroupIcon,
  MailIcon,
  MessageSquareIcon,
  MonitorUpIcon,
  TextSearchIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  RefreshCwIcon,
  SettingsIcon,
  SquareArrowOutUpRightIcon,
  TaskEdit02Icon,
  Trash2Icon,
  XIcon,
  Volume2,
  VolumeOff,
  UserPlusIcon,
  type LucideIcon,
} from "./icons";

const MENU_ICONS: Record<string, LucideIcon> = {
  "open-new-tab": SquareArrowOutUpRightIcon,
  "square-arrow-out-up-right": SquareArrowOutUpRightIcon,
  "square-arrow-down-left": SquareArrowOutUpRightIcon,
  "list-tree": ListTreeIcon,
  ungroup: UngroupIcon,
  "edit-03": Edit03Icon,
  archive: ArchiveIcon,
  "arrow-up": ArrowUpIcon,
  "arrow-down": ArrowDownIcon,
  check: CheckIcon,
  timer: ClockIcon,
  "chevron-right": ChevronRightIcon,
  "circle-check": CircleCheckIcon,
  clock: ClockIcon,
  pencil: Edit03Icon,
  copy: CopyIcon,
  clipboard: ClipboardIcon,
  folder: FolderIcon,
  "folder-plus": FolderPlusIcon,
  "git-branch": GitBranchIcon,
  hash: ChannelIcon,
  "mail-open": MailIcon,
  "message-square-plus": MessageSquareIcon,
  "message-square": MessageSquareIcon,
  "monitor-up": MonitorUpIcon,
  "text-search": TextSearchIcon,
  pin: PinIcon,
  "pin-off": PinOffIcon,
  "refresh-cw": RefreshCwIcon,
  settings: SettingsIcon,
  "folder-tree": FolderTreeIcon,
  "user-plus": UserPlusIcon,
  trash: Trash2Icon,
  plus: PlusIcon,
  link: Link2Icon,
  download: DownloadIcon,
  close: XIcon,
  volume: Volume2,
  "volume-off": VolumeOff,
  "workspace-task": TaskEdit02Icon,
  "workspace-project": FolderClosedIcon,
  "workspace-folder": FolderFileStorageIcon,
  "workspace-page": Files01Icon,
  "workspace-assigned": BubblesIcon,
  "workspace-channel": ChannelIcon,
  "workspace-delete": Trash2Icon,
  "task-backlog": CircleDashedIcon,
  "task-todo": CircleIcon,
  "task-in_progress": CircleDotIcon,
  "task-done": CircleCheckIcon,
  "task-canceled": CircleXIcon,
};

export function contextMenuAgentIcon(avatar: AgentProfile["avatar"]) {
  const { preset, color } = resolveAgentAvatar(avatar);
  return `agent-avatar:${preset}:${color}`;
}

function ContextMenuIcon({ name }: { name: string }) {
  const [, presetName, colorName] = name.startsWith("agent-avatar:") ? name.split(":") : [];
  const preset = AGENT_AVATAR_SHAPES.find((entry) => entry.value === presetName)?.value;
  const color = AGENT_AVATAR_COLORS.find((entry) => entry === colorName);
  if (preset && color) return <AgentAvatar avatar={{ preset, color }} animated={false} />;
  const Icon = MENU_ICONS[name];
  return Icon ? (
    <Icon className={name === "square-arrow-down-left" ? "rotate-180" : undefined} />
  ) : null;
}

function ContextMenuSubmenu<T extends string>({
  children,
  items,
  select,
  registerPopup,
}: {
  children: ReactNode;
  items: readonly ContextMenuItem<T>[];
  select: (id: T) => void;
  registerPopup: (element: HTMLDivElement | null) => void;
}) {
  const actionsRef = useRef<MenuRootActions | null>(null);
  const triggerRef = useRef<HTMLDivElement | null>(null);
  return (
    <MenuSub actionsRef={actionsRef}>
      <MenuSubTrigger ref={triggerRef}>{children}</MenuSubTrigger>
      <MenuSubPopup
        ref={registerPopup}
        onPointerLeave={(event) => {
          const target = event.relatedTarget;
          const parentMenu = triggerRef.current?.closest<HTMLElement>('[role="menu"]');
          if (
            target instanceof Element &&
            parentMenu?.contains(target) &&
            !target.closest('[role^="menuitem"]:not([aria-disabled="true"])')
          ) {
            if (event.currentTarget.contains(deepestFocusedElement()))
              parentMenu.focus({ preventScroll: true });
            actionsRef.current?.close();
          }
        }}
      >
        <ContextMenuItems items={items} select={select} registerPopup={registerPopup} />
      </MenuSubPopup>
    </MenuSub>
  );
}

function ContextMenuItems<T extends string>({
  items,
  select,
  registerPopup,
}: {
  items: readonly ContextMenuItem<T>[];
  select: (id: T) => void;
  registerPopup: (element: HTMLDivElement | null) => void;
}) {
  return (
    <MenuGroup>
      {items.map((item, index) => {
        const content = (
          <>
            {item.iconImage ? (
              <img src={item.iconImage} alt="" className="size-4 shrink-0" />
            ) : item.icon ? (
              <ContextMenuIcon name={item.icon} />
            ) : null}
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.detail ? <MenuItemDetail>{item.detail}</MenuItemDetail> : null}
          </>
        );
        return (
          <Fragment key={item.id}>
            {index > 0 && item.separatorBefore ? <MenuSeparator /> : null}
            {item.header ? (
              <MenuGroupLabel>{item.label}</MenuGroupLabel>
            ) : item.disabled ? (
              <MenuDisabledItem
                checked={item.checked}
                submenu={Boolean(item.children?.length)}
                variant={item.destructive || item.id === "delete" ? "destructive" : "default"}
              >
                {content}
              </MenuDisabledItem>
            ) : item.children?.length ? (
              <ContextMenuSubmenu
                items={item.children}
                select={select}
                registerPopup={registerPopup}
              >
                {content}
              </ContextMenuSubmenu>
            ) : typeof item.checked === "boolean" ? (
              <MenuCheckboxItem
                checked={item.checked}
                closeOnClick={false}
                onClick={() => select(item.id)}
              >
                {content}
              </MenuCheckboxItem>
            ) : (
              <MenuItem
                closeOnClick={false}
                variant={item.destructive || item.id === "delete" ? "destructive" : "default"}
                onClick={() => select(item.id)}
              >
                {content}
              </MenuItem>
            )}
          </Fragment>
        );
      })}
    </MenuGroup>
  );
}

let activeContextMenu: {
  dismiss: (restoreFocus?: boolean) => void;
  previousFocus: HTMLElement | null;
  contains: (element: Element | null) => boolean;
} | null = null;

const contextMenuListeners = new Set<() => void>();
function getActiveContextMenu() {
  return activeContextMenu;
}
function subscribeContextMenu(listener: () => void) {
  contextMenuListeners.add(listener);
  return () => {
    contextMenuListeners.delete(listener);
  };
}
function notifyContextMenuChange() {
  for (const listener of contextMenuListeners) listener();
}

export function isContextMenuOpen(): boolean {
  return activeContextMenu !== null;
}

export function dismissContextMenu(restoreFocus = true): void {
  activeContextMenu?.dismiss(restoreFocus);
}

function deepestFocusedElement(ownerDocument = document): Element | null {
  let element = ownerDocument.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element;
}

function preventHistoryNavigation(event: MouseEvent) {
  if (event.button === 3 || event.button === 4) event.preventDefault();
}

/** Imperative entry point using the same menu primitives as button menus. */
export function showContextMenuFallback<T extends string>(
  items: readonly ContextMenuItem<T>[],
  position = { x: 0, y: 0 },
  source?: ContextMenuSource,
  m: M = mSource,
  minWidth?: number,
): Promise<T | null> {
  const popout = focusedThreadPopout();
  const ownerDocument = popout?.window.document ?? document;
  const view = ownerDocument.defaultView ?? window;
  const focusedElement = deepestFocusedElement(ownerDocument);
  const previousFocus = activeContextMenu?.contains(focusedElement)
    ? activeContextMenu.previousFocus
    : focusedElement !== null && "focus" in focusedElement
      ? (focusedElement as HTMLElement)
      : null;
  const openedFromKeyboard =
    source === "keyboard" ||
    (source === undefined &&
      previousFocus?.matches(":focus-visible") &&
      !previousFocus.matches('input, textarea, select, [contenteditable="true"]'));
  dismissContextMenu();
  return new Promise((resolve) => {
    const host = ownerDocument.createElement("div");
    ownerDocument.body.appendChild(host);
    const root = createRoot(host);
    const popups = new Set<HTMLDivElement>();
    const registerPopup = (element: HTMLDivElement | null) => {
      if (element) popups.add(element);
    };
    let disposed = false;
    let canSelect = Boolean(openedFromKeyboard);
    const cleanup = (result: T | null, restoreFocusRequested = true) => {
      if (disposed) return;
      disposed = true;
      view.removeEventListener("blur", onWindowBlur);
      if (activeContextMenu?.dismiss === dismiss) {
        activeContextMenu = null;
        notifyContextMenuChange();
      }
      const focusedElement = deepestFocusedElement(ownerDocument);
      const restoreFocus =
        restoreFocusRequested &&
        (focusedElement === ownerDocument.body ||
          [...popups].some((popup) => popup.contains(focusedElement)));
      // Closing can be requested by a menu effect; unmount outside React's commit.
      queueMicrotask(() => {
        root.unmount();
        host.remove();
        if (restoreFocus && !activeContextMenu && previousFocus?.isConnected)
          previousFocus.focus({ preventScroll: true });
        resolve(result);
      });
    };
    const dismiss = (restoreFocus = true) => cleanup(null, restoreFocus);
    const onWindowBlur = () => cleanup(null, false);
    view.addEventListener("blur", onWindowBlur);
    activeContextMenu = {
      dismiss,
      previousFocus,
      contains: (element) => [...popups].some((popup) => popup.contains(element)),
    };
    notifyContextMenuChange();
    flushSync(() =>
      root.render(
        <PortalContainerContext value={popout?.popups}>
          <Menu
            open
            onOpenChange={(open, details) => {
              if (
                !open &&
                (canSelect || details.reason === "escape-key" || details.reason === "focus-out")
              )
                cleanup(null);
            }}
          >
            {/* The trigger registers the root for submenu navigation; the anchor below positions it. */}
            <MenuTrigger hidden tabIndex={-1} aria-hidden />
            <MenuPopup
              aria-label={previousFocus?.getAttribute("aria-label") ?? m(msg("Context menu"))}
              minWidth={minWidth}
              align="start"
              sideOffset={0}
              finalFocus={false}
              ref={registerPopup}
              onBlurCapture={(event) => {
                const target = event.relatedTarget;
                if (
                  target !== null &&
                  "nodeType" in target &&
                  target.nodeType === 1 &&
                  !(target as Element).hasAttribute("data-base-ui-focus-guard") &&
                  ![...popups].some((popup) => popup.contains(target as Element))
                )
                  cleanup(null, false);
              }}
              onMouseDownCapture={preventHistoryNavigation}
              onMouseUpCapture={preventHistoryNavigation}
              onKeyDownCapture={(event) => {
                if (!event.nativeEvent.isComposing && event.key === "Tab") {
                  event.preventDefault();
                  cleanup(null);
                  return;
                }
                if (!event.nativeEvent.isComposing && (event.key === "Enter" || event.key === " "))
                  canSelect = true;
              }}
              anchor={{
                contextElement: host,
                getBoundingClientRect: () => new DOMRect(position.x, position.y, 1, 1),
              }}
            >
              <ContextMenuItems
                items={items}
                registerPopup={registerPopup}
                select={(id) => {
                  if (canSelect) cleanup(id);
                }}
              />
            </MenuPopup>
          </Menu>
        </PortalContainerContext>,
      ),
    );
    if (openedFromKeyboard)
      popups
        .values()
        .next()
        .value?.querySelector<HTMLElement>(
          '[role^="menuitem"]:not([data-disabled]):not([aria-disabled="true"])',
        )
        ?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      canSelect = true;
    });
  });
}

/** Both mouse and keyboard button activation use the row's context action list. */
export function ContextMenuButton({
  onOpen,
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick" | "onKeyDown"> & {
  onOpen: (position: { x: number; y: number }) => unknown;
}) {
  const [invokedMenu, setInvokedMenu] = useState<typeof activeContextMenu>(null);
  const open = useSyncExternalStore(
    subscribeContextMenu,
    () => invokedMenu !== null && getActiveContextMenu() === invokedMenu,
    () => false,
  );
  return (
    <Button
      {...props}
      aria-haspopup="menu"
      aria-expanded={open}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          event.currentTarget.click();
        }
      }}
      onClick={(event) => {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        const button = event.currentTarget;
        button.focus({ preventScroll: true });
        const previousMenu = getActiveContextMenu();
        let invoked: typeof activeContextMenu = null;
        const captureMenu = () => {
          const menu = getActiveContextMenu();
          if (
            invoked !== null ||
            menu === null ||
            menu === previousMenu ||
            menu.previousFocus !== button
          )
            return;
          invoked = menu;
          setInvokedMenu(menu);
          unsubscribe();
        };
        const unsubscribe = subscribeContextMenu(captureMenu);
        let action: unknown;
        try {
          action = onOpen({ x: rect.left, y: rect.bottom + 4 });
          captureMenu();
        } catch (error) {
          unsubscribe();
          throw error;
        }
        void Promise.resolve(action).finally(() => {
          unsubscribe();
          setInvokedMenu((current) => (current === invoked ? null : current));
        });
      }}
    />
  );
}
