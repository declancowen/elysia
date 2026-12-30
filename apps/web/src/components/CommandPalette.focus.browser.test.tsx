import { act, render as renderUi } from "../../test/render";
import { useImperativeHandle, useRef } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@elysiatools/contracts/settings";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@elysiatools/shared/keybindings";
import { CommandPalette } from "./CommandPaletteHost";
import { useComposerHandleContext } from "../composerHandleContext";
import { openCommandPalette } from "../commandPaletteBus";
import { dispatchCommandPalette } from "../commandPaletteStore";
import { primaryServerKeybindingsAtom } from "../state/server";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
  useParams: () => null,
  useLocation: () => "/settings",
}));
vi.mock("@effect/atom-react", async (importOriginal) => {
  const original = await importOriginal<typeof import("@effect/atom-react")>();
  return {
    ...original,
    useAtomValue: (atom: unknown) =>
      atom === primaryServerKeybindingsAtom ? DEFAULT_RESOLVED_KEYBINDINGS : [],
  };
});
vi.mock("../hooks/useTheme", () => ({
  useRenderedAppearance: () => "light",
  useTheme: () => ({ theme: "default", resolvedTheme: "light", appearanceMode: "light" }),
}));
vi.mock("../hooks/useCustomThemes", () => ({ useCustomThemes: () => [] }));
vi.mock("../hooks/useEnvironmentTheme", () => ({ useEnvironmentThemeDefinitions: () => [] }));
vi.mock("../hooks/useSettings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../hooks/useSettings")>()),
  useClientSettings: (select?: (settings: ClientSettings) => unknown) =>
    select ? select(DEFAULT_CLIENT_SETTINGS) : DEFAULT_CLIENT_SETTINGS,
}));
vi.mock("../hooks/useScratchProject", () => ({
  useScratchProject: () => ({ scratchEnvironmentId: () => null }),
}));
vi.mock("../hooks/useNewProject", () => ({ useNewProject: () => vi.fn() }));
vi.mock("../hooks/useHandleNewThread", () => ({
  useHandleNewThread: () => ({
    activeDraftThread: null,
    activeThread: null,
    defaultProjectRef: null,
    handleNewThread: vi.fn(),
  }),
  useNewThreadHandler: () => vi.fn(),
}));
vi.mock("../hooks/useOpenPanelPullRequestUrl", () => ({ useOpenPanelPullRequestUrl: () => null }));
vi.mock("../connection/useDesktopLocalBootstraps", () => ({ useDesktopLocalBootstraps: () => [] }));
vi.mock("../state/use-atom-command", () => ({ useAtomCommand: () => vi.fn() }));
vi.mock("../state/use-atom-query-runner", () => ({ useAtomQueryRunner: () => vi.fn() }));
vi.mock("../state/environments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/environments")>()),
  useEnvironments: () => ({ environments: [] }),
  usePrimaryEnvironmentId: () => null,
}));
vi.mock("../state/entities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/entities")>()),
  useProjects: () => [],
  useThreadShells: () => [],
  useServerConfigs: () => new Map(),
}));
vi.mock("../state/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/queries")>()),
  useThreadSearch: () => ({ query: "", matches: [] }),
}));
vi.mock("../state/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/session")>()),
  useEnvironmentScope: () => false,
}));
vi.mock("../state/query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/query")>()),
  useEnvironmentQuery: () => ({}),
}));
vi.mock("./settings/useAvailableSettingsSearchItems", () => ({
  useAvailableSettingsSearchItems: () => [],
}));

async function dismissPalette() {
  await act(() =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    ),
  );
  await expect.element(page.getByTestId("command-palette")).not.toBeInTheDocument();
}

function Composer() {
  const handle = useComposerHandleContext();
  const input = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(
    handle,
    () =>
      ({
        focusAtEnd: () => {
          input.current?.focus();
          input.current?.setSelectionRange(input.current.value.length, input.current.value.length);
        },
      }) as NonNullable<NonNullable<typeof handle>["current"]>,
  );
  return <textarea ref={input} aria-label="Composer" defaultValue="Draft prompt" />;
}

describe("command palette focus restoration", () => {
  it("returns to the previously focused Settings field when no composer is mounted", async () => {
    await using root = await renderUi(
      <CommandPalette>
        <input aria-label="Settings field" />
      </CommandPalette>,
    );
    const field = root.container.querySelector("input")!;
    await act(() => field.focus());
    await act(() => openCommandPalette());
    await expect
      .element(page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox"))
      .toHaveFocus();
    await dismissPalette();
    await expect.element(root.getByRole("textbox", { name: "Settings field" })).toHaveFocus();
  });

  it("focuses the replacement command input after leaving the file picker", async () => {
    await using root = await renderUi(
      <CommandPalette>
        <input aria-label="Settings field" />
      </CommandPalette>,
    );
    const field = root.container.querySelector("input")!;
    await act(() => field.focus());
    await act(() => dispatchCommandPalette({ _tag: "ToggleMode", mode: "files" }));
    await expect.element(page.getByRole("dialog", { name: "File picker" })).toHaveFocus();
    await act(() =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await expect
      .element(page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox"))
      .toHaveFocus();
    await dismissPalette();
    await expect.element(root.getByRole("textbox", { name: "Settings field" })).toHaveFocus();
  });

  it("focuses the mounted composer at the end instead of the previous field", async () => {
    await using root = await renderUi(
      <CommandPalette>
        <input aria-label="Previous field" />
        <Composer />
      </CommandPalette>,
    );
    await act(() => root.container.querySelector("input")!.focus());
    await act(() => openCommandPalette());
    await expect
      .element(page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox"))
      .toHaveFocus();
    await dismissPalette();
    const composer = root.container.querySelector("textarea")!;
    await expect.element(root.getByRole("textbox", { name: "Composer" })).toHaveFocus();
    expect(composer.selectionStart).toBe(composer.value.length);
  });
});
