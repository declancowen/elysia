// @vitest-environment jsdom
import { create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vite-plus/test";
import { act } from "../../../test/act";
import { SidebarProvider, useSidebar } from "./sidebar";

vi.mock("~/hooks/useMediaQuery", () => ({ useMediaQuery: () => false }));

const STORAGE_KEY = "chat_thread_sidebar_open";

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
    localStorage.removeItem(STORAGE_KEY);
    if (saved !== null) localStorage.setItem(STORAGE_KEY, saved);
    document.cookie = `sidebar_state=${legacy}; Path=/`;
    let root!: ReactTestRenderer;
    const screen = (key: string) => (
      <SidebarProvider key={key} storageKey={STORAGE_KEY}>
        <SidebarProbe />
      </SidebarProvider>
    );
    try {
      await act(() => {
        root = create(screen("first"));
      });
      expect(root.root.findByType("button").props["data-open"]).toBe(expected);
      expect(localStorage.getItem(STORAGE_KEY)).toBe(String(expected));
      expect(document.cookie).not.toContain("sidebar_state=");
      await act(() => {
        root.update(screen("restarted"));
      });
      expect(root.root.findByType("button").props["data-open"]).toBe(expected);
      await act(() => root.root.findByType("button").props.onClick());
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      await act(() => {
        root.update(screen("reset"));
      });
      expect(root.root.findByType("button").props["data-open"]).toBe(true);
    } finally {
      if (root) await act(() => root.unmount());
      localStorage.removeItem(STORAGE_KEY);
      document.cookie = "sidebar_state=; Path=/; Max-Age=0";
    }
  },
);

it("keeps unavailable collection sidebars closed and restores the chat preference", async () => {
  let root!: ReactTestRenderer;
  const screen = (available: boolean) => (
    <SidebarProvider available={available}>
      <SidebarProbe />
    </SidebarProvider>
  );
  try {
    await act(() => {
      root = create(screen(false));
    });
    expect(root.root.findByType("button").props["data-open"]).toBe(false);
    expect(root.root.findByType("button").props["data-mobile-open"]).toBe(false);
    await act(() => {
      root.update(screen(true));
    });
    expect(root.root.findByType("button").props["data-open"]).toBe(true);
  } finally {
    if (root) await act(() => root.unmount());
  }
});
