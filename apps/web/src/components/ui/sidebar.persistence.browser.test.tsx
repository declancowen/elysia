import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { SidebarProvider, useSidebar } from "./sidebar";

vi.mock("~/hooks/useMediaQuery", () => ({ useMediaQuery: () => false }));
const STORAGE_KEY = "chat_thread_sidebar_open";

function cleanPreference() {
  return {
    [Symbol.dispose]() {
      localStorage.removeItem(STORAGE_KEY);
      document.cookie = "sidebar_state=; Path=/; Max-Age=0";
    },
  };
}

function SidebarProbe() {
  const { open, openMobile, setOpen } = useSidebar();
  return (
    <button
      type="button"
      data-open={open}
      data-mobile-open={openMobile}
      onClick={() => setOpen(true)}
    />
  );
}

it.each([
  { saved: null, legacy: "false", expected: false },
  { saved: "true", legacy: "false", expected: true },
  { saved: "false", legacy: "true", expected: false },
])(
  "transfers the sidebar preference without reviving a cleared value: $saved / $legacy",
  async ({ saved, legacy, expected }) => {
    using _preference = cleanPreference();
    localStorage.removeItem(STORAGE_KEY);
    if (saved !== null) localStorage.setItem(STORAGE_KEY, saved);
    document.cookie = `sidebar_state=${legacy}; Path=/`;
    const content = (key: string) => (
      <SidebarProvider key={key} storageKey={STORAGE_KEY}>
        <SidebarProbe />
      </SidebarProvider>
    );
    // The persistence boundary has no routing dependency.
    await using screen = await render(content("first"), { router: false });
    await expect.element(screen.getByRole("button")).toHaveAttribute("data-open", String(expected));
    expect(localStorage.getItem(STORAGE_KEY)).toBe(String(expected));
    expect(document.cookie).not.toContain("sidebar_state=");
    await screen.rerender(content("restarted"));
    await expect.element(screen.getByRole("button")).toHaveAttribute("data-open", String(expected));
    await screen.getByRole("button").click();
    expect(localStorage.getItem(STORAGE_KEY)).toBe("true");
    await screen.rerender(content("reset"));
    await expect.element(screen.getByRole("button")).toHaveAttribute("data-open", "true");
  },
);

it("keeps unavailable collection sidebars closed and restores the chat preference", async () => {
  using _preference = cleanPreference();
  localStorage.removeItem(STORAGE_KEY);
  const content = (available: boolean) => (
    <SidebarProvider available={available}>
      <SidebarProbe />
    </SidebarProvider>
  );
  // The availability boundary has no routing dependency.
  await using screen = await render(content(false), { router: false });
  await expect.element(screen.getByRole("button")).toHaveAttribute("data-open", "false");
  await expect.element(screen.getByRole("button")).toHaveAttribute("data-mobile-open", "false");
  await screen.rerender(content(true));
  await expect.element(screen.getByRole("button")).toHaveAttribute("data-open", "true");
});
