// @vitest-environment jsdom
import { buildThreadActionMenuItems } from "./components/threadActionMenu.logic";
import { act, render } from "../test/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  ContextMenuButton,
  contextMenuAgentIcon,
  dismissContextMenu,
  isContextMenuOpen,
  showContextMenuFallback,
} from "./contextMenuFallback";

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
});

afterEach(async () => {
  try {
    await act(async () => dismissContextMenu());
    expect(document.querySelector('[data-slot="menu-popup"]')).toBeNull();
  } finally {
    document.body.removeAttribute("tabindex");
    vi.unstubAllGlobals();
  }
});

function item(label: string) {
  const result = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find(
    (element) => element.textContent?.trim() === label,
  );
  expect(result, `Missing menu action: ${label}`).toBeDefined();
  return result!;
}

async function open(
  items: Parameters<typeof showContextMenuFallback>[0],
  source?: Parameters<typeof showContextMenuFallback>[2],
) {
  if (document.activeElement === document.body) {
    document.body.tabIndex = -1;
    document.body.focus();
  }
  let selection!: Promise<string | null>;
  await act(async () => {
    selection = showContextMenuFallback(items, { x: 90, y: 100 }, source);
  });
  return { selection };
}

describe("shared row menus", () => {
  it("uses standard menu rows, icons, dividers and destructive treatment", async () => {
    const { selection } = await open([
      { id: "copy", label: "Copy ID", icon: "copy" },
      { id: "move", label: "Move", icon: "workspace-folder", separatorBefore: true },
      {
        id: "delete",
        label: "Delete",
        icon: "workspace-delete",
        destructive: true,
        separatorBefore: true,
      },
    ]);
    expect(document.querySelector('[data-slot="menu-popup"]')).not.toBeNull();
    expect(document.querySelectorAll('[role="separator"]')).toHaveLength(2);
    for (const label of ["Copy ID", "Move", "Delete"])
      expect(item(label).querySelector("svg")).not.toBeNull();
    expect(item("Delete").dataset.variant).toBe("destructive");
    await act(async () => item("Move").click());
    await expect(selection).resolves.toBe("move");
    expect(document.querySelector('[data-slot="menu-popup"]')).toBeNull();
  });

  it("renders the full thread action menu with icons and section dividers", async () => {
    const actions = buildThreadActionMenuItems({
      canOperate: true,
      openInNewTab: true,
      branch: "feature/menu",
      projectFilter: { label: "Research", isActive: false },
      isPinned: false,
      isSettled: false,
      autoSettleEnabled: true,
      isSnoozed: false,
      canSnoozeNow: true,
      isRegeneratingTitle: false,
      isRunning: false,
      hasCompletedRun: false,
      canShareWithGuest: true,
      supports: {
        settlement: true,
        autoSettleOptOut: true,
        snooze: true,
        pinning: true,
        titleRegeneration: true,
      },
      snoozePresets: [
        {
          id: "hour",
          label: "In an hour",
          whenLabel: "3 PM",
          snoozedUntil: "2099-01-01T15:00:00Z",
        },
      ],
    });
    await open(actions);
    for (const action of actions) {
      expect(item(action.label).querySelector("svg"), action.label).not.toBeNull();
    }
    expect(document.querySelectorAll('[role="separator"]')).toHaveLength(
      actions.filter((action) => action.separatorBefore).length,
    );
  });

  it("keeps choice icons on the left and ticks on the right", async () => {
    await open([
      { id: "done", label: "Done", icon: "task-done", checked: true },
      { id: "todo", label: "To do", icon: "task-todo", checked: false },
    ]);
    expect(item("Done").getAttribute("aria-checked")).toBe("true");
    expect(item("To do").getAttribute("aria-checked")).toBe("false");
    expect(item("Done").firstElementChild?.firstElementChild?.tagName.toLowerCase()).toBe("svg");
    expect(item("Done").lastElementChild?.querySelector("svg")).not.toBeNull();
  });

  it("supports independent checked actions and non-actionable section labels", async () => {
    const { selection } = await open([
      { id: "section", label: "Options", header: true },
      { id: "first", label: "First", checked: true, icon: "check" },
      { id: "second", label: "Second", checked: true, icon: "check" },
    ]);
    expect(document.querySelector('[data-slot="menu-label"]')?.textContent).toBe("Options");
    expect(item("First").getAttribute("aria-checked")).toBe("true");
    expect(item("Second").getAttribute("aria-checked")).toBe("true");
    await act(async () => item("Second").click());
    await expect(selection).resolves.toBe("second");
  });

  it("ignores the opening pointer gesture but accepts keyboard actions and dismissal without a frame", async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    const { selection } = await open(
      [{ id: "open", label: "Open", icon: "workspace-page" }],
      "mouse",
    );
    for (const button of [3, 4]) {
      const event = new MouseEvent("mouseup", { button, bubbles: true, cancelable: true });
      item("Open").dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    await act(async () => item("Open").click());
    expect(isContextMenuOpen()).toBe(true);
    await act(async () => frames.splice(0).forEach((frame) => frame(0)));
    await act(async () => item("Open").click());
    await expect(selection).resolves.toBe("open");
    const keyboard = await open(
      [
        { id: "heading", label: "Options", header: true },
        { id: "disabled", label: "Unavailable", disabled: true },
        { id: "save", label: "Save" },
      ],
      "keyboard",
    );
    expect(document.activeElement).toBe(item("Save"));
    await act(async () => {
      item("Save").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      item("Save").dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    });
    await expect(keyboard.selection).resolves.toBe("save");
    const destination = document.createElement("button");
    document.body.append(destination);
    try {
      for (const reason of ["escape", "focus-out"]) {
        const cancellation = await open([{ id: "open", label: "Open" }], "mouse");
        await act(async () => item("Open").focus());
        await act(async () => {
          if (reason === "escape") {
            item("Open").dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
            );
          } else {
            destination.focus();
          }
        });
        if (reason === "focus-out") expect(document.activeElement).toBe(destination);
        expect(isContextMenuOpen(), reason).toBe(false);
        await expect(cancellation.selection).resolves.toBeNull();
      }
    } finally {
      destination.remove();
    }
  });

  it("cannot activate disabled actions and handles Escape before the layer beneath it", async () => {
    const underlying = vi.fn();
    document.addEventListener("keydown", underlying);
    try {
      const { selection } = await open(
        [
          { id: "keep", label: "Keep" },
          { id: "delete", label: "Delete", disabled: true },
          { id: "copy", label: "Copy" },
        ],
        "keyboard",
      );
      await act(async () =>
        item("Keep").dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
        ),
      );
      expect(document.activeElement).toBe(item("Copy"));
      await act(async () => item("Delete").click());
      expect(isContextMenuOpen()).toBe(true);
      await act(async () => {
        document
          .querySelector('[role="menu"]')!
          .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      await expect(selection).resolves.toBeNull();
      expect(underlying).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", underlying);
    }
  });

  it("restores the invoker inside a shadow root when dismissed", async () => {
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    const invoker = document.createElement("button");
    shadow.append(invoker);
    document.body.append(host);
    try {
      invoker.focus();
      const { selection } = await open([{ id: "rename", label: "Rename" }]);
      await act(async () => item("Rename").focus());
      await act(async () => dismissContextMenu());
      await expect(selection).resolves.toBeNull();
      expect(shadow.activeElement).toBe(invoker);
    } finally {
      host.remove();
    }
  });

  it("keeps workspace navigation focus when dismissed without restoration", async () => {
    const invoker = document.createElement("button");
    const destination = document.createElement("button");
    document.body.append(invoker, destination);
    try {
      invoker.focus();
      const { selection } = await open([{ id: "rename", label: "Rename" }]);
      await act(async () => item("Rename").focus());
      await act(async () => {
        dismissContextMenu(false);
        destination.focus();
      });
      await expect(selection).resolves.toBeNull();
      expect(document.activeElement).toBe(destination);
    } finally {
      invoker.remove();
      destination.remove();
    }
  });

  it("dismisses on outside interaction without stealing the new control's focus", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    try {
      const { selection } = await open([{ id: "open", label: "Open" }]);
      await act(async () => {
        outside.focus();
        outside.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      });
      await expect(selection).resolves.toBeNull();
      expect(document.activeElement).toBe(outside);
    } finally {
      outside.remove();
    }
  });

  it("shows assigned agent avatars and can select a nested checked choice by keyboard", async () => {
    const invoker = document.createElement("button");
    document.body.append(invoker);
    invoker.focus();
    const { selection } = await open([
      {
        id: "assigned",
        label: "Change assigned",
        icon: "workspace-assigned",
        children: [
          {
            id: "friday",
            label: "Friday",
            checked: true,
            icon: contextMenuAgentIcon({ preset: "brain", color: "#28B4FF" }),
          },
          { id: "none", label: "No agent", checked: false, icon: "workspace-assigned" },
        ],
      },
    ]);
    await act(async () => {
      item("Change assigned").focus();
      item("Change assigned").dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    expect(item("Friday").querySelector("[data-animated=false]")).not.toBeNull();
    expect(item("Friday").getAttribute("aria-checked")).toBe("true");
    await act(async () => {
      item("No agent").focus();
      item("No agent").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      item("No agent").dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    });
    await expect(selection).resolves.toBe("none");
    expect(document.activeElement).toBe(invoker);
    invoker.remove();
  });

  it.each([false, true])(
    "marks the button closed before an async action finishes (delayed open: %s)",
    async (delayed) => {
      let finish!: () => void;
      const work = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const host = document.createElement("div");
      document.body.append(host);
      // Menu fixtures do not navigate.
      await using root = await render(null, { container: host, router: false });
      try {
        await act(async () =>
          root.rerender(
            <ContextMenuButton
              onOpen={async (position) => {
                if (delayed) await Promise.resolve();
                await showContextMenuFallback(
                  [{ id: "save", label: "Save", icon: "check" }],
                  position,
                );
                await work;
              }}
            >
              Options
            </ContextMenuButton>,
          ),
        );
        const button = host.querySelector("button")!;
        await act(async () => button.click());
        expect(button.getAttribute("aria-expanded")).toBe("true");
        await act(async () => item("Save").click());
        expect(button.getAttribute("aria-expanded")).toBe("false");
        await open([{ id: "other", label: "Other menu" }]);
        expect(button.getAttribute("aria-expanded")).toBe("false");
        await act(async () => dismissContextMenu());
        await act(async () => finish());
      } finally {
        finish();
        await act(async () => root.unmount());
        host.remove();
      }
    },
  );
});

// Unit fixtures use DOM queries; browser locator interactions are covered separately.
vi.mock("vite-plus/test/browser", () => ({
  page: { elementLocator: () => ({}) },
  utils: { getElementLocatorSelectors: () => ({}) },
}));
