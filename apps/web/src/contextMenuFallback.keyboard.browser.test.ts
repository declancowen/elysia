import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { createElement } from "react";
import { createLocalApi } from "./localApi";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../test/render";
import "./index.css";
import {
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
