import { act, render as renderUi, type Screen } from "../../../test/render";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { htmlRenderTheme, HTML_RENDER_DEFAULT_FONTS } from "@elysiatools/shared/htmlRender";
import { ELYSIA_DARK_THEME_COLORS } from "@elysiatools/shared/themePalettes";
import { EnvironmentId, ThreadId } from "@elysiatools/contracts/baseSchemas";
import "~/index.css";
import { HtmlRenderDialog } from "./HtmlRenderDialog";
import { HtmlRenderFrame } from "./HtmlRenderFrame";

const { cachedUrl, refresh, showError, openLink, openChangeRequestLink } = vi.hoisted(() => ({
  cachedUrl: { lifeMs: 60 * 60_000 },
  refresh: vi.fn(),
  showError: vi.fn(),
  openLink: vi.fn(),
  openChangeRequestLink: vi.fn(),
}));
vi.mock(import("~/browser/useOpenLink"), async (original) => ({
  ...(await original()),
  useOpenLink: () => openLink,
}));
vi.mock(import("~/lib/openPullRequestLink"), async (original) => ({
  ...(await original()),
  useOpenChangeRequestLink: () => openChangeRequestLink,
}));
vi.mock(import("~/assets/assetUrls"), async (original) => ({
  ...(await original()),
  useAssetUrlRefresh: () => refresh,
}));
vi.mock(import("~/assets/longLivedAssetUrls"), () => ({
  useLongLivedAssetUrl: () => ({
    _tag: "Success",
    url: "https://environment.test/original.html",
    expiresAt: Date.now() + cachedUrl.lifeMs,
  }),
}));
vi.mock(import("../ui/toast"), async (original) => {
  const actual = await original();
  return { ...actual, toastManager: { ...actual.toastManager, add: showError } };
});
vi.mock(import("~/hooks/useHtmlRenderTheme"), async (original) => ({
  ...(await original()),
  useHtmlRenderTheme: () =>
    htmlRenderTheme(ELYSIA_DARK_THEME_COLORS, "dark", HTML_RENDER_DEFAULT_FONTS),
}));

let root: Screen;
let container: HTMLElement;
const onClose = vi.fn();

async function setup() {
  const resources = new AsyncDisposableStack();
  resources.defer(async () => {});

  refresh.mockReset();
  cachedUrl.lifeMs = 60 * 60_000;
  openLink.mockReset().mockResolvedValue(undefined);
  openChangeRequestLink.mockReset().mockReturnValue(false);
  showError.mockClear();
  onClose.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = resources.use(await renderUi(null, { container: container, router: false }));
  await act(() =>
    root.rerender(
      <HtmlRenderDialog
        src="https://environment.test/page.html"
        htmlRender={{ attachmentId: "html", title: "Diagram", height: 400 }}
        onClose={onClose}
      />,
    ),
  );

  return resources;
}

function button(label: string) {
  return page.getByRole("button", { name: label, exact: true });
}

// A trusted click, so the page also gets the user activation the link handler requires.
async function click(label: string) {
  await button(label).click();
}

it("zooms the loaded page within bounds and resets without reloading it", async () => {
  await using _fixture = await setup();
  const frame = document.querySelector("iframe")!;
  const src = frame.src;
  for (let step = 0; step < 4; step += 1) await click("Zoom in");
  await expect.element(button("Zoom in")).toBeDisabled();
  expect(frame.parentElement!.style.getPropertyValue("zoom")).toBe("2");
  for (let step = 0; step < 6; step += 1) await click("Zoom out");
  await expect.element(button("Zoom out")).toBeDisabled();
  expect(frame.parentElement!.style.getPropertyValue("zoom")).toBe("0.5");
  await click("Reset zoom");
  expect(frame.parentElement!.style.getPropertyValue("zoom")).toBe("1");
  expect(document.querySelector("iframe")).toBe(frame);
  expect(frame.src).toBe(src);
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
});

it("closes with the close button or Escape", async () => {
  await using _fixture = await setup();
  await click("Close");
  expect(onClose).toHaveBeenCalledOnce();
  onClose.mockClear();
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
});

async function renderInline() {
  // Async so a URL minted at mount lands inside act.
  await act(async () =>
    root.rerender(
      <HtmlRenderFrame
        environmentId={EnvironmentId.make("environment")}
        htmlRender={{ attachmentId: "html", title: "Diagram", height: 400 }}
        threadRef={{
          environmentId: EnvironmentId.make("environment"),
          threadId: ThreadId.make("thread"),
        }}
      />,
    ),
  );
}

it("offers only full screen and opens with the inline URL while keeping the inline page loaded", async () => {
  await using _fixture = await setup();
  await renderInline();
  expect(document.querySelector('[aria-label="Open in panel"]')).toBeNull();
  const inlineFrame = document.querySelector("iframe")!;
  const originalSrc = inlineFrame.src;
  const expandButton = document.querySelector<HTMLButtonElement>(
    '[aria-label="Open full screen"]',
  )!;
  expandButton.focus();
  await click("Open full screen");
  expect(refresh).not.toHaveBeenCalled();
  const expandedUrl = new URL(
    document.querySelector('[role="dialog"] iframe')!.getAttribute("src")!,
  );
  expect(expandedUrl.origin + expandedUrl.pathname).toBe("https://environment.test/original.html");
  expect([...expandedUrl.searchParams]).toEqual([
    ["t3-selection", ""],
    ["t3-fullscreen", ""],
  ]);
  expect(expandedUrl.hash).toMatch(/^#elysia-theme=/);
  expect(inlineFrame.src).toBe(originalSrc);
  await click("Close");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.querySelector("iframe")).toBe(inlineFrame);
  expect(document.activeElement).toBe(expandButton);
});

async function renderInlineNearExpiry() {
  cachedUrl.lifeMs = 60_000;
  await renderInline();
  expect(refresh).not.toHaveBeenCalled();
}

it("opens full screen with a fresh URL when the inline one is near expiry", async () => {
  await using _fixture = await setup();
  await renderInlineNearExpiry();
  refresh.mockResolvedValue("https://environment.test/renewed.html");
  await click("Open full screen");
  expect(refresh).toHaveBeenCalledOnce();
  const expandedUrl = new URL(
    document.querySelector('[role="dialog"] iframe')!.getAttribute("src")!,
  );
  expect(expandedUrl.origin + expandedUrl.pathname).toBe("https://environment.test/renewed.html");
  expect([...expandedUrl.searchParams]).toEqual([
    ["t3-selection", ""],
    ["t3-fullscreen", ""],
  ]);
  expect(expandedUrl.hash).toMatch(/^#elysia-theme=/);
});

it("routes links from the expanded page through its thread", async () => {
  await using _fixture = await setup();
  await renderInline();
  openChangeRequestLink.mockReturnValue(true);
  await click("Open full screen");
  const frame = document.querySelector<HTMLIFrameElement>('[role="dialog"] iframe')!;
  frame.focus();
  const url = "https://github.com/pingdotgg/t3code/pull/17561";
  await act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame.contentWindow,
        data: { jsonrpc: "2.0", id: "link", method: "ui/open-link", params: { url } },
      }),
    );
  });
  expect(openChangeRequestLink).toHaveBeenCalledWith(
    expect.objectContaining({ metaKey: false, ctrlKey: false }),
    url,
    undefined,
    EnvironmentId.make("environment"),
  );
  expect(openLink).not.toHaveBeenCalled();
});

it.each([null, new Error("Disconnected")])(
  "reports an unavailable URL instead of opening a blank page: %s",
  async (failure) => {
    await using _fixture = await setup();
    await renderInlineNearExpiry();
    if (failure === null) refresh.mockResolvedValue(null);
    else refresh.mockRejectedValue(failure);
    await click("Open full screen");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(showError).toHaveBeenCalledWith(
      expect.objectContaining({ type: "error", title: "Page unavailable" }),
    );
  },
);
