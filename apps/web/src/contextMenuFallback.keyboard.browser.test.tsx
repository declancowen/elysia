import {
  buildDraftActionMenuItems,
  buildThreadActionMenuItems,
} from "./components/threadActionMenu.logic";
import { buildMultiSelectThreadContextMenuItems } from "./components/Sidebar.logic";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { createElement } from "react";
import { createLocalApi } from "./localApi";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../test/render";
import "./index.css";
import {
  ContextMenuButton,
  dismissContextMenu,
  isContextMenuOpen,
  showContextMenuFallback,
} from "./contextMenuFallback";

const items = [
  { id: "heading", label: "Thread actions", header: true },
  { id: "disabled", label: "Unavailable", disabled: true },
  { id: "rename", label: "Rename" },
  { id: "pin", label: "Pinned", checked: true, separatorBefore: true },
  {
    id: "copy",
    label: "Copy",
    children: [
      { id: "copy-unavailable", label: "Unavailable copy", disabled: true },
      { id: "path", label: "Path" },
      { id: "branch", label: "Branch" },
    ],
  },
];

function setup() {
  const origin = document.createElement("button");
  origin.textContent = "Selected thread";
  document.body.append(origin);
  origin.focus();
  return {
    origin,
    [Symbol.dispose]() {
      dismissContextMenu();
      origin.remove();
    },
  };
}

async function press(key: string) {
  await userEvent.keyboard(key === " " ? " " : `{${key}}`);
}

async function openMenu(source?: Parameters<typeof showContextMenuFallback>[2]) {
  let result!: Promise<string | null>;
  await act(() => {
    result = showContextMenuFallback(items, undefined, source);
  });
  return { result };
}

it("starts a keyboard-opened menu on its first action and wraps through enabled actions", async () => {
  using _fixture = setup();
  await openMenu();
  await expect.element(page.getByRole("menuitem", { name: "Rename", exact: true })).toHaveFocus();
  await press("ArrowUp");
  await expect.element(page.getByRole("menuitem", { name: "Copy", exact: true })).toHaveFocus();
  await press("ArrowDown");
  await expect.element(page.getByRole("menuitem", { name: "Rename", exact: true })).toHaveFocus();
  await press("End");
  await expect.element(page.getByRole("menuitem", { name: "Copy", exact: true })).toHaveFocus();
  await press("Home");
  await expect.element(page.getByRole("menuitem", { name: "Rename", exact: true })).toHaveFocus();
});

it("opens and cancels one submenu level at a time, then returns to the thread", async () => {
  using fixture = setup();
  const { result } = await openMenu();
  await press("End");
  const parent = page.getByRole("menuitem", { name: "Copy", exact: true }).element();
  await expect.element(parent).toHaveFocus();
  await press("ArrowRight");
  await expect.element(page.getByRole("menuitem", { name: "Path", exact: true })).toHaveFocus();
  await press("ArrowLeft");
  await expect.element(parent).toHaveFocus();
  await press("Enter");
  await expect.element(page.getByRole("menuitem", { name: "Path", exact: true })).toHaveFocus();
  await press("Escape");
  await expect.element(parent).toHaveFocus();
  expect(isContextMenuOpen()).toBe(true);
  await press("Escape");
  await expect(result).resolves.toBeNull();
  await expect.element(fixture.origin).toHaveFocus();
});

it("activates the focused action with Space or Enter", async () => {
  using _fixture = setup();
  const { result: first } = await openMenu();
  await press(" ");
  await expect(first).resolves.toBe("rename");
  const { result: second } = await openMenu();
  await press("Enter");
  await expect(second).resolves.toBe("rename");
  // Chromium sends mouseenter without a mousemove when a menu opens under a still pointer.
  const third = showContextMenuFallback([...items, { id: "delete", label: "Delete" }]);
  await press("Home");
  page
    .getByRole("menuitem", { name: "Delete", exact: true })
    .element()
    .dispatchEvent(new MouseEvent("mouseenter"));
  await press("Enter");
  await expect(third).resolves.toBe("rename");
});

it("closes on Tab and returns focus to the opener so Tab continues from there", async () => {
  using fixture = setup();
  const { result } = await openMenu();
  await press("Tab");
  await expect(result).resolves.toBeNull();
  await expect.element(fixture.origin).toHaveFocus();
});

it("closes without taking focus back when focus moves elsewhere", async () => {
  using _fixture = setup();
  const { result } = await openMenu();
  const destination = document.createElement("button");
  document.body.append(destination);
  using _destination = { [Symbol.dispose]: () => destination.remove() };
  destination.focus();
  await expect(result).resolves.toBeNull();
  await expect.element(destination).toHaveFocus();
});

it("takes thumb Back and Forward presses so the app router stays put", async () => {
  using _fixture = setup();
  await openMenu("keyboard");
  for (const button of [3, 4]) {
    const event = new MouseEvent("mouseup", { button, bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(event);
    // Chromium runs history back/forward on a thumb-button mouseup nobody cancelled.
    expect(event.defaultPrevented).toBe(true);
  }
  expect(isContextMenuOpen()).toBe(true);
});

// NVDA browse mode sends Shift+F10 without keyboard focus on the opener, so the opener does
// not match :focus-visible; the caller's keyboard source must still start on the first action.
it("starts a keyboard-sourced menu on its first action when the opener was focused by pointer", async () => {
  using fixture = setup();
  fixture.origin.blur();
  await userEvent.click(fixture.origin);
  expect(fixture.origin.matches(":focus-visible")).toBe(false);
  await act(() => {
    void createLocalApi().contextMenu.show(items, { x: 0, y: 0 }, "keyboard");
  });
  await expect.element(page.getByRole("menuitem", { name: "Rename", exact: true })).toHaveFocus();
});

it("keeps focus on the parent menu when leaving a submenu onto a non-action area", async () => {
  using fixture = setup();
  const { result } = await openMenu();
  const parentMenu = page.getByRole("menu", { name: "Context menu" }).element();
  const copyTrigger = page.getByRole("menuitem", { name: "Copy", exact: true }).element();
  await userEvent.hover(copyTrigger);
  const submenu = page.getByRole("menu", { name: "Copy", exact: true });
  await expect.element(submenu).toBeVisible();
  const path = page.getByRole("menuitem", { name: "Path", exact: true });
  await userEvent.hover(path);
  await expect.element(page.getByRole("menuitem", { name: "Path", exact: true })).toHaveFocus();
  const separator = parentMenu.querySelector<HTMLElement>('[role="separator"]')!;
  await userEvent.hover(separator);
  await expect.element(submenu).not.toBeInTheDocument();
  expect(isContextMenuOpen()).toBe(true);
  expect(parentMenu.contains(document.activeElement)).toBe(true);

  await press("ArrowDown");
  await expect.element(page.getByRole("menuitem", { name: "Rename", exact: true })).toHaveFocus();
  await press("Escape");
  await expect(result).resolves.toBeNull();
  await expect.element(fixture.origin).toHaveFocus();
});

it("closes an open menu and submenu on Escape before a Base UI dialog beneath it", async () => {
  await using _screen = await render(
    createElement(
      DialogPrimitive.Root,
      { defaultOpen: true },
      createElement(
        DialogPrimitive.Portal,
        null,
        createElement(
          DialogPrimitive.Popup,
          null,
          createElement("button", { type: "button" }, "Dialog action"),
        ),
      ),
    ),
  );
  using _menuCleanup = { [Symbol.dispose]: () => dismissContextMenu() };

  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  // The dialog moves focus to its first action a frame after it opens. Opening the menu
  // before that frame lets that late focus close the menu.
  const openerLocator = page.getByRole("button", { name: "Dialog action" });
  await expect.element(openerLocator).toHaveFocus();
  const opener = openerLocator.element() as HTMLButtonElement;

  const { result } = await openMenu("keyboard");
  await press("End");
  const parent = page.getByRole("menuitem", { name: "Copy", exact: true }).element();
  await expect.element(parent).toHaveFocus();
  await press("ArrowRight");
  await expect.element(page.getByRole("menuitem", { name: "Path", exact: true })).toHaveFocus();

  await userEvent.keyboard("{Escape}");
  await expect.element(parent).toHaveFocus();
  expect(isContextMenuOpen()).toBe(true);
  await expect.element(dialog).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect(result).resolves.toBeNull();
  expect(isContextMenuOpen()).toBe(false);
  await expect.element(opener).toHaveFocus();
  await expect.element(dialog).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
});

describe("shared row menu lifecycle", () => {
  function setupRowMenu() {
    return {
      async [Symbol.asyncDispose]() {
        await act(async () => dismissContextMenu());
        expect(document.querySelector('[data-slot="menu-popup"]')).toBeNull();
      },
    };
  }
  function item(label: string) {
    const result = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find(
      (element) => element.textContent?.trim() === label,
    );
    expect(result, `Missing menu action: ${label}`).toBeDefined();
    return result!;
  }
  async function open(
    actions: Parameters<typeof showContextMenuFallback>[0],
    source?: Parameters<typeof showContextMenuFallback>[2],
  ) {
    let selection!: Promise<string | null>;
    await act(async () => {
      selection = showContextMenuFallback(actions, { x: 90, y: 100 }, source);
    });
    return { selection };
  }
  it("renders icons for nested thread actions, reverse actions, drafts and bulk actions", async () => {
    await using _menu = setupRowMenu();
    const threadActions = buildThreadActionMenuItems({
      canOperate: true,
      branch: "main",
      projectFilter: null,
      isPinned: true,
      isSettled: true,
      autoSettleEnabled: false,
      isSnoozed: true,
      canSnoozeNow: true,
      isRegeneratingTitle: false,
      isRunning: false,
      hasCompletedRun: false,
      supports: {
        settlement: true,
        autoSettleOptOut: true,
        snooze: true,
        pinning: true,
        titleRegeneration: true,
      },
      snoozePresets: [],
    });
    const nestedActions = threadActions.flatMap((action) => action.children ?? [action]);
    const menus = [
      nestedActions,
      buildDraftActionMenuItems({ hasPath: true, hasBranch: true, hasProject: true }),
      buildMultiSelectThreadContextMenuItems({ count: 2, hasRunningThread: false }),
    ];
    for (const menu of menus) {
      await open(menu);
      for (const action of menu)
        expect(item(action.label).querySelector("svg"), action.id).not.toBeNull();
    }
  });

  it("supports nested actions and restores focus when they close", async () => {
    await using _menu = setupRowMenu();
    const invoker = document.createElement("button");
    document.body.append(invoker);
    invoker.focus();
    try {
      const items = [
        {
          id: "project",
          label: "Change project",
          icon: "workspace-project",
          children: [
            { id: "project:none", label: "No Project", icon: "workspace-project" },
            { id: "project:research", label: "Research", icon: "workspace-project" },
          ],
        },
        { id: "other", label: "Other", separatorBefore: true },
      ];
      const { selection } = await open(items);
      await userEvent.click(item("Change project"));
      await expect
        .element(page.getByRole("menuitem", { name: "Research", exact: true }))
        .toBeVisible();
      expect(item("Change project").hasAttribute("data-popup-open")).toBe(true);
      await userEvent.click(item("Research"));
      await expect(selection).resolves.toBe("project:research");
      expect(document.activeElement).toBe(invoker);
      const next = await open(items, "keyboard");
      await press("ArrowRight");
      await expect
        .element(page.getByRole("menuitem", { name: "Research", exact: true }))
        .toBeVisible();
      await act(async () => {
        item("Research").focus();
        item("Research").dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
      });
      await expect
        .element(page.getByRole("menuitem", { name: "Change project", exact: true }))
        .toHaveFocus();
      expect(isContextMenuOpen()).toBe(true);
      await act(async () => {
        item("Change project").dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
      });
      await expect(next.selection).resolves.toBeNull();
      expect(document.activeElement).toBe(invoker);
      const hover = await open(items, "keyboard");
      const parentMenu = document.querySelector<HTMLElement>('[role="menu"]')!;
      await press("ArrowRight");
      await expect
        .element(page.getByRole("menuitem", { name: "Research", exact: true }))
        .toBeVisible();
      await act(async () => item("Research").focus());
      await act(async () =>
        document.querySelector('[data-slot="menu-sub-content"]')!.dispatchEvent(
          new MouseEvent("pointerout", {
            bubbles: true,
            relatedTarget: parentMenu.querySelector('[role="separator"]'),
          }),
        ),
      );
      await vi.waitFor(() =>
        expect(document.querySelector('[data-slot="menu-sub-content"]')).toBeNull(),
      );
      await vi.waitFor(() => expect(parentMenu.contains(document.activeElement)).toBe(true));
      expect(isContextMenuOpen()).toBe(true);
      await act(async () => dismissContextMenu());
      await expect(hover.selection).resolves.toBeNull();
      const tab = await open(items, "keyboard");
      await act(async () =>
        item("Change project").dispatchEvent(
          new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
        ),
      );
      expect(isContextMenuOpen()).toBe(false);
      await expect(tab.selection).resolves.toBeNull();
      expect(document.activeElement).toBe(invoker);
    } finally {
      invoker.remove();
    }
  });

  it("dismisses a prior menu when a new one opens", async () => {
    await using _menu = setupRowMenu();
    const first = await open([{ id: "first", label: "First" }]);
    const second = await open([{ id: "second", label: "Second" }]);
    await expect(first.selection).resolves.toBeNull();
    expect(document.querySelectorAll('[data-slot="menu-popup"]')).toHaveLength(1);
    await act(async () => dismissContextMenu());
    await expect(second.selection).resolves.toBeNull();
    expect(isContextMenuOpen()).toBe(false);
  });

  it("returns focus to the original invoker after replacing a menu", async () => {
    await using _menu = setupRowMenu();
    const invoker = document.createElement("button");
    document.body.append(invoker);
    invoker.focus();
    try {
      const first = await open([{ id: "first", label: "First" }]);
      await act(async () => item("First").focus());
      const second = await open([{ id: "second", label: "Second" }]);
      await expect(first.selection).resolves.toBeNull();
      expect(document.activeElement).not.toBe(invoker);
      await userEvent.click(item("Second"));
      await expect(second.selection).resolves.toBe("second");
      expect(document.activeElement).toBe(invoker);
    } finally {
      invoker.remove();
    }
  });

  it("shows identical actions from right-click and the overflow button, including keyboard activation", async () => {
    await using _menu = setupRowMenu();
    const actions = [
      { id: "open", label: "Open task", icon: "workspace-task" },
      { id: "copy", label: "Copy ID", icon: "copy", separatorBefore: true },
    ];
    const chosen = vi.fn();
    const show = async (position: { x: number; y: number }) => {
      chosen(await showContextMenuFallback(actions, position));
    };
    const host = document.createElement("div");
    document.body.append(host);
    // Menu fixtures do not navigate.
    await using root = await render(null, { container: host, router: false });
    try {
      await act(async () =>
        root.rerender(
          <div
            onContextMenu={(event) => {
              event.preventDefault();
              void show({ x: event.clientX, y: event.clientY });
            }}
          >
            <span>Task row</span>
            <ContextMenuButton aria-label="Task options" onOpen={show}>
              Options
            </ContextMenuButton>
          </div>,
        ),
      );
      await act(async () =>
        host.firstElementChild!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })),
      );
      const describe = () =>
        [...document.querySelectorAll('[role="menuitem"]')].map((element) => ({
          label: element.textContent,
          content: element.innerHTML,
          classes: element.className,
        }));
      const contextActions = describe();
      await userEvent.click(item("Copy ID"));
      expect(chosen).toHaveBeenLastCalledWith("copy");
      const button = host.querySelector("button")!;
      button.focus();
      await act(async () =>
        button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
      );
      expect(describe()).toEqual(contextActions);
      expect(button.getAttribute("aria-expanded")).toBe("true");
      await userEvent.click(item("Copy ID"));
      expect(chosen).toHaveBeenLastCalledWith("copy");
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(button);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
