import { act, render as renderUi } from "../../test/render";
import { EnvironmentId, ProjectId, ThreadId } from "@elysiatools/contracts/baseSchemas";
import { type ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { BranchToolbar } from "./BranchToolbar";
import { ComposerSurface } from "./chat/ComposerSurface";
import { type ServerUpdateTarget } from "./ServerUpdateAction";

const state = vi.hoisted(() => ({
  worktreePath: "/tmp/worktree" as string | null,
  showContextMenu: vi.fn(),
  writeTextToClipboard: vi.fn(),
  openLink: vi.fn(),
}));

vi.mock(import("../browser/useOpenLink"), async (original) => ({
  ...(await original()),
  useOpenLink: () => state.openLink,
}));

vi.mock(import("../localApi"), async (original) => ({
  ...(await original()),
  readLocalApi: (() => ({ contextMenu: { show: state.showContextMenu } })) as never,
}));
vi.mock(import("../hooks/useCopyToClipboard"), async (original) => ({
  ...(await original()),
  writeTextToClipboard: state.writeTextToClipboard,
  useCopyToClipboard: ((options: { target: string }) => ({
    copyToClipboard: (command: string) => state.writeTextToClipboard(command, options.target),
    isCopied: false,
  })) as never,
}));
vi.mock(import("./BranchToolbarBranchSelector"), async (original) => ({
  ...(await original()),
  BranchToolbarBranchSelector: (() => null) as never,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProject: (() => ({ workspaceRoot: "/tmp/project" })) as never,
  useThreadShellsForProjectRefs: () => [],
}));

async function setup() {
  state.worktreePath = "/tmp/worktree";
  state.showContextMenu.mockReset().mockResolvedValue("copy-path");
  state.writeTextToClipboard.mockReset().mockResolvedValue(true);
  state.openLink.mockReset().mockResolvedValue(undefined);
  const screen = await renderUi(null);
  function render(props: Partial<ComponentProps<typeof BranchToolbar>>) {
    return screen.rerender(
      <ComposerSurface.Shell>
        <BranchToolbar
          layout="panel"
          panelSection="workspace"
          environmentId={EnvironmentId.make("local")}
          threadId={ThreadId.make("thread")}
          projectId={ProjectId.make("project")}
          worktreePath={state.worktreePath}
          isServerThread
          showGitControls
          envMode="local"
          envLocked={false}
          startFromOrigin={false}
          onStartFromOriginChange={vi.fn()}
          onEnvModeChange={vi.fn()}
          {...props}
        />
      </ComposerSurface.Shell>,
    );
  }
  return Object.assign(screen, { render });
}

it("keeps machine choices usable when the separate workspace row is locked", async () => {
  await using fixture = await setup();
  const { container, render } = fixture;

  const onEnvironmentChange = vi.fn();
  await render({
    panelSection: "all",
    onEnvironmentChange,
    availableEnvironments: ["local", "remote"].map((id) => ({
      environmentId: EnvironmentId.make(id),
      projectId: ProjectId.make("project"),
      label: id,
      isPrimary: id === "local",
      machine: "server",
    })),
  });
  const trigger = container.querySelector("button")!;
  expect(trigger.textContent).toBe("local");
  expect(container.querySelectorAll("button")).toHaveLength(1);
  const workspace = container.querySelector('[aria-label="Run context: worktree"]')!;
  expect(workspace.tagName).toBe("SPAN");
  expect(workspace.textContent).toBe("worktree");

  // A ctrl-click is a macOS secondary click; it must not open the menu.
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, ctrlKey: true }));
  });
  expect(document.querySelector('[role="menu"]')).toBeNull();

  await userEvent.click(trigger);
  expect(document.querySelector('[role="menu"]')!.textContent).not.toContain("New worktree");
  await userEvent.click(page.getByRole("menuitemradio", { name: "remote" }));
  expect(onEnvironmentChange).toHaveBeenCalledWith("remote");
});

it("shows a started thread's primary machine as a static label in the composer", async () => {
  await using fixture = await setup();
  const { container, render } = fixture;

  await render({
    layout: "composer",
    showGitControls: false,
    availableEnvironments: ["local", "remote"].map((id) => ({
      environmentId: EnvironmentId.make(id),
      projectId: ProjectId.make("project"),
      label: id,
      isPrimary: id === "local",
      machine: "server",
    })),
  });
  expect(container.textContent).toBe("local");
  expect(container.querySelector("button")).toBeNull();
});

it.each([
  ["local", null, "/tmp/project"],
  ["worktree", null, null],
  ["worktree", "/tmp/worktree", "/tmp/worktree"],
  ["worktree", "C:/repo/worktree", String.raw`C:\repo\worktree`],
] as const)(
  "copies only an existing workspace path with mode %s and worktree %s",
  async (envMode, worktreePath, copiedPath) => {
    await using fixture = await setup();
    const { container, render } = fixture;

    state.worktreePath = worktreePath;
    await render({ envMode });
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    await act(async () => {
      container.querySelector("[data-composer-context-control]")!.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(copiedPath !== null);
    if (copiedPath === null) {
      expect(state.showContextMenu).not.toHaveBeenCalled();
      expect(state.writeTextToClipboard).not.toHaveBeenCalled();
    } else {
      await vi.waitFor(() =>
        expect(state.writeTextToClipboard).toHaveBeenCalledWith(copiedPath, {
          target: "workspace path",
          failureMessage: "Failed to copy workspace path to the clipboard.",
          unavailableMessage: "Clipboard API is unavailable while copying workspace path.",
        }),
      );
    }
  },
);

it.each([
  { layout: "wide Git", width: 900, showGitControls: true },
  { layout: "narrow Git", width: 360, showGitControls: true },
  { layout: "sole primary non-Git", width: 360, showGitControls: false },
])(
  "opens the pending Elysia release from the $layout composer chip",
  async ({ width, showGitControls }) => {
    await using fixture = await setup();
    const { container, render } = fixture;

    await page.viewport(1000, 700);
    container.style.width = `${width}px`;
    container.style.setProperty("--chat-content-max-width", `${width}px`);
    const serverUpdate = {
      environmentId: EnvironmentId.make("local"),
      serverLabel: "Build box",
      serverVersion: "0.0.30",
      targetVersion: "0.0.31",
      selfUpdate: null,
      installation: { kind: "npm-global", prefix: "/opt/node" },
    } satisfies ServerUpdateTarget & { serverVersion: string };
    await render({
      layout: "composer",
      envLocked: showGitControls,
      showGitControls,
      availableEnvironments: [
        {
          environmentId: serverUpdate.environmentId,
          projectId: ProjectId.make("project"),
          label: serverUpdate.serverLabel,
          isPrimary: true,
          machine: "server",
        },
      ],
      serverUpdate,
    });

    expect(
      container.querySelector('[data-slot="composer-shell"]')!.getBoundingClientRect().width,
    ).toBe(width);
    const chip = page.getByRole("button", { name: "Download Elysia update Build box" });
    await expect.element(chip).toBeVisible();
    await userEvent.hover(chip);
    await expect
      .element(chip)
      .toHaveAccessibleDescription("Build box 0.0.30 → 0.0.31. Download Elysia update");
    await userEvent.click(chip);
    await vi.waitFor(() =>
      expect(state.openLink).toHaveBeenCalledWith(
        "https://github.com/declancowen/elysia/releases/tag/v0.0.31",
      ),
    );
    expect(state.writeTextToClipboard).not.toHaveBeenCalled();
  },
);
