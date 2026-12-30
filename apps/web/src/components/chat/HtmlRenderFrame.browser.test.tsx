import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import {
  htmlRenderTheme,
  HTML_RENDER_DEFAULT_FONTS,
  injectHtmlRenderBootstrap,
} from "@elysiatools/shared/htmlRender";
import { ELYSIA_DARK_THEME_COLORS } from "@elysiatools/shared/themePalettes";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render, type Screen } from "../../../test/render";
import { HtmlRenderFrame } from "./HtmlRenderFrame";

const assetUrl = vi.hoisted(() => ({ current: "about:blank" }));

const asset = vi.hoisted(() => ({ url: "about:blank" }));
vi.mock(import("~/assets/longLivedAssetUrls"), () => ({
  useLongLivedAssetUrl: () => ({
    _tag: "Success",
    url: assetUrl.current,
    expiresAt: Date.now() + 60 * 60_000,
  }),
}));
vi.mock(import("~/hooks/useHtmlRenderTheme"), async (original) => ({
  ...(await original()),
  useHtmlRenderTheme: () =>
    htmlRenderTheme(ELYSIA_DARK_THEME_COLORS, "dark", HTML_RENDER_DEFAULT_FONTS),
}));

vi.mock(import("~/assets/assetUrls"), async (original) => ({
  ...(await original()),
  useAssetUrlRefresh: () => async () => asset.url,
}));

function setup() {
  assetUrl.current = "about:blank";
}

const sizeChanged = (height: number) => ({
  jsonrpc: "2.0",
  method: "ui/notifications/size-changed",
  params: { height },
});

describe("HtmlRenderFrame", () => {
  it("reports leaving full screen when it unmounts while expanded", async () => {
    setup();
    const onFullscreenChange = vi.fn();
    await using screen = await render(
      <HtmlRenderFrame
        environmentId={EnvironmentId.make("environment")}
        htmlRender={{ attachmentId: "attachment", title: "Report", height: 200 }}
        threadRef={undefined}
        onFullscreenChange={onFullscreenChange}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Open full screen" }));
    await expect.element(page.getByRole("dialog")).toBeVisible();
    expect(onFullscreenChange).toHaveBeenLastCalledWith(true);

    await screen.unmount();
    expect(onFullscreenChange).toHaveBeenLastCalledWith(false);
  });
  it("grows past the agent's height to fit the page the client lays out", async () => {
    setup();
    await using screen = await render(
      <HtmlRenderFrame
        environmentId={EnvironmentId.make("environment-1")}
        htmlRender={{ attachmentId: "html", title: "Tall page", height: 400 }}
        threadRef={undefined}
      />,
    );
    const box = screen.container.firstElementChild as HTMLElement;
    screen
      .getByTitle("Tall page")
      .element()
      .setAttribute("srcdoc", injectHtmlRenderBootstrap('<div style="height:2345px"></div>'));
    // The bootstrap adds 8px of padding above and below the page.
    await expect.poll(() => box.style.height).toBe("2361px");
    expect(box.querySelector("iframe")?.clientHeight).toBe(2361);
  });

  it("reopens at the page height it last measured", async () => {
    setup();
    const html = `<script>parent.postMessage(${JSON.stringify(sizeChanged(1500))}, "*");</script>`;
    const frame = () => (
      <HtmlRenderFrame
        environmentId={EnvironmentId.make("environment")}
        htmlRender={{ attachmentId: "measured", title: "Mockup", height: 200 }}
        threadRef={undefined}
      />
    );
    const frameHeight = (screen: Screen) =>
      screen.getByTitle("Mockup").element().parentElement?.style.height;

    {
      await using first = await render(frame());
      first.getByTitle("Mockup").element().setAttribute("srcdoc", html);
      await vi.waitFor(() => expect(frameHeight(first)).toBe("1500px"));
    }

    // A page that never reports its height, so only the remembered measurement can size the frame.
    assetUrl.current = "about:blank";
    await using second = await render(frame());
    expect(frameHeight(second)).toBe("1500px");
  });
});
