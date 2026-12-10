import { dismissContextMenu } from "../../contextMenuFallback";
import { showContextMenuFallback } from "../../contextMenuFallback";
import { AppRouteModal } from "../AppRouteModal";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { SettingsSidebarNav } from "./SettingsSidebarNav";
import { type ReactNode } from "react";
import "~/index.css";
import { type SettingsSearchItem } from "./settingsSearch";

const THEME_ITEM: SettingsSearchItem = { id: "theme", title: "Theme", to: "/settings/appearance" };
const settingsSearch = vi.hoisted((): { items: ReadonlyArray<SettingsSearchItem> } => ({
  items: [],
}));

function setup(items: ReadonlyArray<SettingsSearchItem> = [THEME_ITEM]) {
  settingsSearch.items = items;
}

vi.mock("./useAvailableSettingsSearchItems", () => ({
  useAvailableSettingsSearchItems: () => settingsSearch.items,
  useHasSecretProvidersEnvironment: () => false,
  useHasMcpGatewayEnvironment: () => false,
}));
vi.mock("../chat/GlobalVoiceInputIndicator", () => ({ GlobalVoiceInputIndicator: () => null }));
vi.mock(import("../sidebar/SidebarChrome"), async (original) => {
  const { memo } = await import("react");
  return {
    ...(await original()),
    SidebarChromeHeader: memo(({ search }: { search?: ReactNode }) => <div>{search}</div>),
    SidebarUtilityMenu: memo(() => <></>),
  };
});

it("ignores composing keys in the search", async () => {
  await page.viewport(1280, 800);
  setup();
  await using screen = await render(
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>,
    { router: "/settings/general" },
  );
  await userEvent.click(page.getByRole("button", { name: "Search settings", exact: true }));
  const search = page.getByRole("combobox", { name: "Search settings" });
  await search.fill("theme");
  await expect.element(page.getByRole("option", { name: /Theme/ })).toBeVisible();

  for (const composition of [
    { key: "Enter", isComposing: true, keyCode: 13 },
    { key: "Enter", isComposing: false, keyCode: 229 },
    { key: "Escape", isComposing: true, keyCode: 27 },
    { key: "Escape", isComposing: false, keyCode: 229 },
    { key: "ArrowDown", isComposing: true, keyCode: 40 },
    { key: "ArrowUp", isComposing: true, keyCode: 38 },
  ]) {
    const event = new KeyboardEvent("keydown", { ...composition, bubbles: true, cancelable: true });
    await act(() => search.element().dispatchEvent(event));
    expect(event.defaultPrevented, JSON.stringify(composition)).toBe(false);
    expect(screen.router?.state.location.pathname).toBe("/settings/general");
    await expect.element(search).toHaveValue("theme");
  }

  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe("/settings/appearance"),
  );
});

it("Esc clears a search of spaces and a held Esc keeps Settings open", async () => {
  await page.viewport(1280, 800);
  await using _screen = await render(
    <AppRouteModal label="Settings">
      <SidebarProvider defaultOpen>
        <SettingsSidebarNav pathname="/settings/general" />
      </SidebarProvider>
    </AppRouteModal>,
    { router: "/settings/general" },
  );
  const settings = page.getByRole("dialog", { name: "Settings" });
  const search = page.getByRole("combobox", { name: "Search settings" });
  await expect.element(settings).toHaveFocus();
  await userEvent.click(page.getByRole("button", { name: "Search settings", exact: true }));

  for (const text of ["theme", "   "]) {
    await search.fill(text);
    await userEvent.keyboard("{Escape}");
    await expect.element(search).toHaveValue("");
    await expect.element(search).toHaveFocus();
    await act(() =>
      search.element().dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          repeat: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await expect.element(settings).toHaveAttribute("data-open");
  }

  await userEvent.keyboard("{Escape}");
  await expect.element(settings).not.toBeInTheDocument();
});

async function renderNav() {
  await page.viewport(1280, 800);
  return render(
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>,
    { router: "/settings/general" },
  );
}

it("ignores / and Mod+F while a fallback context menu is open", async () => {
  await using _screen = await renderNav();
  using _menuCleanup = { [Symbol.dispose]: () => dismissContextMenu() };
  const contextMenu = page.getByRole("menu", { name: "Context menu" });
  const search = page.getByRole("combobox", { name: "Search settings" });

  void showContextMenuFallback([{ id: "unarchive", label: "Unarchive" }]);
  await expect.element(contextMenu).toHaveFocus();

  await userEvent.keyboard("/");
  const modF = new KeyboardEvent("keydown", {
    key: "f",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  await act(() => contextMenu.element().dispatchEvent(modF));

  expect(modF.defaultPrevented).toBe(false);
  await expect.element(contextMenu).toHaveFocus();
  await expect.element(search).not.toBeInTheDocument();
});

it("moves Tab through every settings section", async () => {
  await page.viewport(1280, 800);
  await using _screen = await renderNav();
  await userEvent.click(page.getByRole("button", { name: "Search settings", exact: true }));
  await userEvent.click(page.getByRole("combobox", { name: "Search settings" }));

  const sections = page
    .getByRole("button")
    .elements()
    .filter((button) => button.matches('[data-slot="sidebar-menu-button"]'))
    .map((button) => button.textContent ?? "");
  const tabbed: string[] = [];
  for (let step = 0; step < sections.length; step += 1) {
    await userEvent.tab();
    const section = document.activeElement?.closest('[data-slot="sidebar-menu-button"]');
    if (!section) break;
    tabbed.push(section.textContent ?? "");
  }
  expect(tabbed).toEqual(sections);
});

it.each([1280, 390])(
  "names the flat settings entries and hides disabled connections at %ipx wide",
  async (width) => {
    await page.viewport(width, 800);
    await using _screen = await render(
      <SidebarProvider defaultOpen>
        <SettingsSidebarNav pathname="/settings/general" />
      </SidebarProvider>,
      { router: "/settings/general" },
    );

    for (const name of ["General", "Appearance", "Providers", "MCP"]) {
      await expect.element(page.getByRole("button", { name, exact: true })).toBeVisible();
    }
    for (const name of ["Environments", "Sharing & access", "Scheduled tasks"]) {
      await expect.element(page.getByRole("button", { name, exact: true })).not.toBeInTheDocument();
    }
    expect(page.getByRole("tree").query()).toBeNull();
  },
);
