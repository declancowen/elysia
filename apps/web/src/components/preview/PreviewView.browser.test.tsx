import { act, render, fakeTimers, stubGlobal } from "../../../test/render";
import { commitBrowserViewportChange } from "~/browser/browserViewportActions";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useBrowserPointerStore } from "~/browser/browserPointerStore";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { usePreviewMiniPlayerStore } from "~/previewMiniPlayerStore";
import { PreviewView } from "./PreviewView";
import { ToastProvider } from "~/components/ui/toast";
vi.mock("../ui/toast", async (original) => {
  const actual = await original<typeof import("../ui/toast")>();
  return {
    ...actual,
    toastManager: {
      ...actual.toastManager,
      add: (...args: Parameters<typeof actual.toastManager.add>) => {
        mocks.toast(...args);
        return actual.toastManager.add(...args);
      },
    },
  };
});
import { EnvironmentId, ThreadId } from "@elysiatools/contracts/baseSchemas";

import {
  BUILT_IN_BROWSER_PROFILES,
  DEFAULT_BROWSER_PROFILE_ID,
} from "@elysiatools/contracts/browserProfile";
import {
  DEFAULT_PREVIEW_APPEARANCE,
  DEFAULT_PREVIEW_ZOOM_FACTOR,
  FILL_PREVIEW_VIEWPORT,
} from "@elysiatools/contracts/preview";
import { Profiler, type ComponentProps } from "react";

import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";

import type { PreviewableServer } from "./useDiscoveredLocalServers";

import { useBrowserSurfaceStore } from "~/browser/browserSurfaceStore";

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  navigate: vi.fn(async (_tabId: string, _url: string): Promise<void> => undefined),
  rememberPreviewUrl: vi.fn(),
  readPreparedConnection: vi.fn(() => ({ httpBaseUrl: "http://172.25.85.75:3773" })),
  readEnvironmentScope: vi.fn((_environmentId?: unknown, _scope?: unknown) => true),
  setAnnotationSendEnabled: vi.fn(async (_tabId: string, _enabled: boolean): Promise<void> => {}),
  cancelPickElement: vi.fn(async (_tabId: string) => undefined),
  openPictureInPicture: vi.fn(async (_tabId: string): Promise<void> => undefined),
  closePictureInPicture: vi.fn(async (_tabId: string): Promise<void> => undefined),
  pickElement: vi.fn(),
  addPreviewAnnotation: vi.fn(),
  addImage: vi.fn(),
  pictureInPicture: false,
  showEmptyState: false,
  idleServerTab: false,
  idleDesktopTab: false,
  idleDesktopOverlay: false,
  loading: false,
  nativeServerTab: false,
  streamedServerTab: false,
  serverEpoch: null as string | null,
  servers: [] as PreviewableServer[],
  recordingTabIds: new Set<string>(),
  recordingRuntimeTabId: null as string | null,
  recordVisitForThread: vi.fn(),
  captureScreenshot: vi.fn(),
  stopBrowserRecording: vi.fn(),
  readArtifact: vi.fn(async (_path: string) => new Uint8Array([1, 2, 3])),
}));

const STUB_BROWSER_DEFAULTS = {
  viewport: FILL_PREVIEW_VIEWPORT,
  zoomFactor: DEFAULT_PREVIEW_ZOOM_FACTOR,
  appearance: DEFAULT_PREVIEW_APPEARANCE,
  autoShowFloatingPreview: true,
  profiles: BUILT_IN_BROWSER_PROFILES,
  profileId: DEFAULT_BROWSER_PROFILE_ID,
};

// The desktop bridge only exists inside Electron; the view reads it once at import.
vi.mock(import("./previewBridge"), async (original) => ({
  ...(await original()),
  previewBridge: {
    navigate: mocks.navigate,
    pickElement: mocks.pickElement,
    captureScreenshot: mocks.captureScreenshot,
    readArtifact: mocks.readArtifact,
    revealArtifact: vi.fn(async () => undefined),
    annotationVoice: { onEvent: () => () => {}, update: async () => {} },
    setAnnotationSendEnabled: mocks.setAnnotationSendEnabled,
    cancelPickElement: mocks.cancelPickElement,
    refresh: vi.fn(async () => undefined),
    goBack: vi.fn(async () => undefined),
    goForward: vi.fn(async () => undefined),
    hardReload: vi.fn(async () => undefined),
    openDevTools: vi.fn(async () => undefined),
    setColorScheme: vi.fn(async () => undefined),
    zoomIn: vi.fn(async () => undefined),
    zoomOut: vi.fn(async () => undefined),
    resetZoom: vi.fn(async () => undefined),
    clearCookies: vi.fn(async () => undefined),
    clearCache: vi.fn(async () => undefined),
    pictureInPicture: {
      open: mocks.openPictureInPicture,
      close: mocks.closePictureInPicture,
    },
    findInPage: vi.fn(async () => undefined),
    stopFindInPage: vi.fn(async () => undefined),
    onFindResult: vi.fn(() => () => undefined),
  } as never,
}));
vi.mock(import("~/browserHistoryStore"), async (original) => ({
  ...(await original()),
  recordVisitForThread: mocks.recordVisitForThread,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readPreparedConnection: mocks.readPreparedConnection as never,
  readEnvironmentScope: mocks.readEnvironmentScope,
  useEnvironmentScope: mocks.readEnvironmentScope,
}));
vi.mock(import("~/browser/browserDefaults"), async (original) => ({
  ...(await original()),
  useBrowserDefaults: () => STUB_BROWSER_DEFAULTS,
  getBrowserDefaults: () => STUB_BROWSER_DEFAULTS,
}));
vi.mock(import("~/previewStateStore"), async (original) => ({
  ...(await original()),
  rememberPreviewUrl: mocks.rememberPreviewUrl,
  useThreadPreviewState: (() => ({
    activeTabId: "tab-1",
    serverEpoch: mocks.serverEpoch,
    desktopByTabId: {
      "tab-1": {
        hasWebContents: true,
        navStatus: mocks.idleDesktopOverlay
          ? { _tag: "Idle" }
          : { _tag: "Success", url: "http://example.com/", title: "Example" },
        canGoBack: false,
        canGoForward: false,
        loading: mocks.loading,
        zoomFactor: 1,
        pictureInPicture: mocks.pictureInPicture,
        colorScheme: "system",
        audioMuted: false,
        audible: false,
        controller: "none",
      },
    },
    recentlySeenUrls: [],
    sessions: mocks.showEmptyState
      ? {}
      : mocks.idleServerTab || mocks.idleDesktopTab
        ? {
            "tab-1": {
              threadId: "thread-1",
              tabId: "tab-1",
              runtime: mocks.idleDesktopTab ? "desktop" : "server",
              navStatus: { _tag: "Idle" },
              canGoBack: false,
              canGoForward: false,
              updatedAt: "2026-07-13T00:00:00.000Z",
            },
          }
        : {
            "tab-1": {
              threadId: "thread-1",
              tabId: "tab-1",
              runtime: mocks.nativeServerTab || mocks.streamedServerTab ? "server" : "desktop",
              navStatus: { _tag: "Success", url: "http://example.com/", title: "Example" },
              canGoBack: false,
              canGoForward: false,
              updatedAt: "2026-07-13T00:00:00.000Z",
            },
          },
  })) as never,
}));
vi.mock(import("~/connection/catalog"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const { EnvironmentId } = await import("@elysiatools/contracts/baseSchemas");
  const actual = await original();
  const catalogValueAtom = Atom.make({
    isReady: true,
    entries: new Map([[EnvironmentId.make("environment-1"), { target: { label: "WSL" } }]]),
  });
  return {
    ...actual,
    environmentCatalog: {
      ...actual.environmentCatalog,
      catalogValueAtom: catalogValueAtom as never,
    },
  };
});
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentHttpBaseUrl: () => "http://172.25.85.75:3773",
  usePrimaryEnvironmentId: () => null,
}));
vi.mock(import("~/browser/browserRecording"), async (original) => ({
  ...(await original()),
  findActiveBrowserRecordingRuntimeTabId: () => mocks.recordingRuntimeTabId,
  useActiveBrowserRecordingTabIds: () => mocks.recordingTabIds,
  stopBrowserRecording: mocks.stopBrowserRecording,
}));
vi.mock(import("./useDiscoveredLocalServers"), async (original) => ({
  ...(await original()),
  useDiscoveredLocalServers: () => mocks.servers,
}));
vi.mock(import("./usePreviewSession"), async (original) => ({
  ...(await original()),
  usePreviewSession: () => {},
}));

// Capture toasts belong to the capture's thread and only render while it is open.
vi.mock(import("~/hooks/useThreadRouteTarget"), async (original) => ({
  ...(await original()),
  useThreadRouteTarget: () => ({
    kind: "server" as const,
    threadRef: { environmentId: "environment-1", threadId: "thread-1" } as never,
  }),
}));

vi.mock(import("~/browser/previewRuntime"), async (original) => ({
  ...(await original()),
  useRendersServerTabNatively: () => mocks.nativeServerTab,
}));

vi.mock(import("~/browser/browserViewportActions"), { spy: true });
// The real surface opens a preview stream to the server; only its box matters here.
vi.mock(import("~/browser/ServerBrowserSurface"), async (original) => ({
  ...(await original()),
  ServerBrowserSurface: ((props: { className?: string }) => (
    <div data-testid="server-browser-surface" className={props.className} />
  )) as never,
}));

import { ComposerHandleContext } from "~/composerHandleContext";
import type { ChatComposerHandle } from "../chat/ChatComposer";
function annotation(id: string, screenshot: unknown = null) {
  return {
    id,
    pageUrl: "https://example.com/dashboard",
    pageTitle: "Dashboard",
    comment: "Tighten this spacing",
    elements: [],
    regions: [],
    strokes: [],
    styleChanges: [],
    screenshot,
    createdAt: "2026-07-27T00:00:00.000Z",
  };
}

const TEST_THREAD_REF = {
  environmentId: EnvironmentId.make("environment-1"),
  threadId: ThreadId.make("thread-1"),
} as const;
const TEST_RUNTIME_TAB_ID = previewRuntimeTabId(TEST_THREAD_REF, null, "tab-1");

function view(onSendAnnotation?: ComponentProps<typeof PreviewView>["onSendAnnotation"]) {
  return (
    <PreviewView
      threadRef={TEST_THREAD_REF}
      tabId="tab-1"
      visible
      {...(onSendAnnotation ? { onSendAnnotation } : {})}
    />
  );
}

// The mocked modules and stores are shared by the whole file, so every test starts by
// resetting them.
function setup() {
  vi.clearAllMocks();
  mocks.readEnvironmentScope.mockReset().mockReturnValue(true);
  mocks.setAnnotationSendEnabled.mockReset().mockResolvedValue(undefined);
  mocks.pickElement.mockReset();
  mocks.pictureInPicture = false;
  mocks.showEmptyState = false;
  mocks.idleServerTab = false;
  mocks.idleDesktopTab = false;
  mocks.idleDesktopOverlay = false;
  mocks.loading = false;
  mocks.nativeServerTab = false;
  mocks.streamedServerTab = false;
  mocks.serverEpoch = null;
  mocks.servers = [];
  mocks.recordingTabIds = new Set();
  mocks.recordingRuntimeTabId = null;
  useComposerDraftStore.setState({
    addPreviewAnnotation: mocks.addPreviewAnnotation,
    addImage: mocks.addImage,
  });
  usePreviewMiniPlayerStore.setState({ byThreadKey: {} });
  useBrowserPointerStore.setState({ byTabId: {} });
}

async function submitAddress(text: string) {
  const input = page.getByPlaceholder("Search or enter URL");
  await userEvent.click(input);
  await userEvent.fill(input, text);
  await userEvent.keyboard("{Enter}");
}

function hasCursor() {
  return document.querySelector("[data-agent-browser-cursor]") !== null;
}

describe("PreviewView", () => {
  const savedCapture = (kind: "screenshot" | "recording", sizeBytes = 3) => {
    const artifact =
      kind === "screenshot"
        ? { id: "shot", path: "/artifacts/shot.png", mimeType: "image/png", sizeBytes }
        : { id: "clip", path: "/artifacts/clip.webm", mimeType: "video/webm", sizeBytes };
    if (kind === "recording") {
      mocks.recordingRuntimeTabId = TEST_RUNTIME_TAB_ID;
      mocks.stopBrowserRecording.mockResolvedValue(artifact);
    } else {
      mocks.captureScreenshot.mockResolvedValue(artifact);
    }
    return artifact;
  };

  const renderWithComposer = (handle: Partial<ChatComposerHandle>) =>
    render(
      <ComposerHandleContext value={{ current: handle as ChatComposerHandle }}>
        <ToastProvider timeout={0}>{view()}</ToastProvider>
      </ComposerHandleContext>,
    );

  it.each([
    { kind: "screenshot", capture: "Capture screenshot", saved: "Screenshot saved" },
  ] as const)("stages a saved $kind in its chat from Attach to chat", async (capture) => {
    setup();
    const artifact = savedCapture(capture.kind);
    const attachFilesToThread = vi.fn(async (_threadRef: unknown, _files: File[]) => true);
    const attachmentLimitFor = vi.fn(() => ({ maxBytes: 1024, indirectRoute: null }));
    await using _screen = await renderWithComposer({ attachFilesToThread, attachmentLimitFor });
    await userEvent.click(page.getByRole("button", { name: capture.capture }));
    await expect.element(page.getByText(capture.saved)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Copy path" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Copy image" })).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("button", { name: "Attach to chat" }));

    await vi.waitFor(() => expect(attachFilesToThread).toHaveBeenCalledOnce());
    expect(attachmentLimitFor).toHaveBeenCalledWith(TEST_THREAD_REF, {
      name: artifact.path.slice(11),
      type: artifact.mimeType,
    });
    expect(mocks.readArtifact).toHaveBeenCalledWith(artifact.id, 1024);
    const [threadRef, [file]] = attachFilesToThread.mock.calls[0]!;
    expect(threadRef).toBe(TEST_THREAD_REF);
    expect(file).toMatchObject({ name: artifact.path.slice(11), type: artifact.mimeType, size: 3 });

    attachmentLimitFor.mockReturnValue(null as never);
    await userEvent.click(page.getByRole("button", { name: "Attach to chat" }));
    await expect
      .element(page.getByText("Open the chat this capture came from and try again."))
      .toBeVisible();
    expect(mocks.readArtifact).toHaveBeenCalledOnce();
  });

  it("shows the cursor in a replacement browser while the old instance still records", async () => {
    setup();
    mocks.recordingTabIds.add(TEST_RUNTIME_TAB_ID);
    mocks.recordingRuntimeTabId = TEST_RUNTIME_TAB_ID;
    const replacementTabId = previewRuntimeTabId(TEST_THREAD_REF, "replacement-server", "tab-1");
    useBrowserPointerStore.setState({
      byTabId: Object.fromEntries(
        [TEST_RUNTIME_TAB_ID, replacementTabId].map((tabId) => [
          tabId,
          { tabId, phase: "move", x: 10, y: 10, sequence: 1, createdAt: "2026-07-27T00:00:00Z" },
        ]),
      ),
    });
    await using screen = await render(view());
    expect(hasCursor()).toBe(false);
    mocks.serverEpoch = "replacement-server";
    await screen.rerender(view());
    expect(hasCursor()).toBe(true);
    expect(mocks.recordingTabIds.has(TEST_RUNTIME_TAB_ID)).toBe(true);
  });

  it.each([false, true])(
    "aligns the cursor and responsive viewport after host zoom changes (native server tab: %s)",
    async (nativeServerTab) => {
      setup();
      mocks.nativeServerTab = nativeServerTab;
      let windowZoom = 1;
      using _global = stubGlobal("desktopBridge", {
        getWindowZoomFactor: () => windowZoom,
        getLocalEnvironmentBootstraps: () => [],
        onMenuAction: () => () => {},
      });
      const commit = vi.mocked(commitBrowserViewportChange).mockResolvedValueOnce(undefined);
      try {
        await using _screen = await render(view());
        await act(() => {
          const surfaces = useBrowserSurfaceStore.getState();
          const slot = document.querySelector<HTMLElement>("[data-browser-surface-slot]")!;
          slot.style.width = "1020px";
          slot.style.height = "798px";
          surfaces.presentContent(TEST_RUNTIME_TAB_ID, {
            x: 20,
            y: 40,
            width: 500,
            height: 375,
            scale: 0.5,
            scrollLeft: 7,
            scrollTop: 11,
          });
          useBrowserPointerStore.setState({
            byTabId: {
              [TEST_RUNTIME_TAB_ID]: {
                tabId: TEST_RUNTIME_TAB_ID,
                phase: "move",
                x: 100,
                y: 200,
                sequence: 1,
                createdAt: "2026-07-27T00:00:00Z",
              },
            },
          });
          windowZoom = 1.25;
          window.dispatchEvent(new Event("resize"));
        });
        const cursor = document.querySelector("[data-agent-browser-cursor]");
        expect(cursor).not.toBeNull();
        const position = new DOMMatrixReadOnly(getComputedStyle(cursor!).transform);
        expect(position.e).toBe(53);
        expect(position.f).toBe(109);

        await userEvent.click(page.getByRole("button", { name: "Preview menu" }));
        await userEvent.click(page.getByRole("menuitem", { name: "Show device toolbar" }));
        expect(commit).toHaveBeenCalledExactlyOnceWith(
          { threadRef: TEST_THREAD_REF, tabId: "tab-1", runtimeTabId: TEST_RUNTIME_TAB_ID },
          { _tag: "freeform", width: 1250, height: 938 },
        );
      } finally {
        commit.mockReset();
        await act(() => useBrowserSurfaceStore.setState({ activityByTabId: {}, byTabId: {} }));
      }
    },
  );

  it("does not rerender while loading time passes", async () => {
    setup();
    using _timers = fakeTimers();
    mocks.loading = true;
    const onRender = vi.fn();
    await using _screen = await render(
      <Profiler id="preview" onRender={onRender}>
        {view()}
      </Profiler>,
    );
    const initialRenderCount = onRender.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(onRender).toHaveBeenCalledTimes(initialRenderCount);
  });

  it.each([
    [
      "https://localhost:8000/dashboard?mode=test#top",
      "https://localhost:8000/dashboard?mode=test#top",
    ],
    ["localhost:5173/app", "http://localhost:5173/app"],
  ])(
    "preserves a direct localhost URL %s in a WSL environment and records it",
    async (submitted, expected) => {
      setup();
      await using _screen = await render(view());
      await submitAddress(submitted);
      await vi.waitFor(() =>
        expect(mocks.navigate).toHaveBeenCalledWith(TEST_RUNTIME_TAB_ID, expected),
      );
      expect(mocks.rememberPreviewUrl).toHaveBeenCalledWith(TEST_THREAD_REF, expected);
      expect(mocks.recordVisitForThread).toHaveBeenCalledWith(TEST_THREAD_REF, expected);
    },
  );

  it("maps an empty-state localhost server onto the WSL host", async () => {
    setup();
    mocks.showEmptyState = true;
    mocks.idleDesktopOverlay = true;
    mocks.servers = [
      {
        host: "localhost",
        port: 5173,
        url: "http://localhost:5173/app?mode=test#top",
        requestedUrl: "http://localhost:5173/app?mode=test#top",
        processName: "vite",
        pid: 1,
        terminal: null,
        source: "scanner",
      } as unknown as PreviewableServer,
    ];
    await using _screen = await render(view());
    await userEvent.click(page.getByRole("button", { name: /vite/ }));

    await vi.waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith(
        TEST_RUNTIME_TAB_ID,
        "http://172.25.85.75:5173/app?mode=test#top",
      ),
    );
    expect(mocks.rememberPreviewUrl).toHaveBeenCalledWith(
      TEST_THREAD_REF,
      "http://172.25.85.75:5173/app?mode=test#top",
    );
    // History keys off the requested loopback URL, which stays stable across hosts.
    await vi.waitFor(() =>
      expect(mocks.recordVisitForThread).toHaveBeenCalledWith(
        TEST_THREAD_REF,
        "http://localhost:5173/app?mode=test#top",
      ),
    );
  });

  it("opens a thread-scoped floating preview for the active tab", async () => {
    setup();
    await using _screen = await render(view());
    await userEvent.click(page.getByRole("button", { name: "Float preview over chat" }));
    expect(usePreviewMiniPlayerStore.getState().byThreadKey).toMatchObject({
      "environment-1:thread-1": { source: { kind: "browser", tabId: "tab-1" } },
    });
  });

  it("keeps the native preview window as a secondary menu action", async () => {
    setup();
    await using screen = await render(view());
    await userEvent.click(page.getByRole("button", { name: "Preview menu" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Open separate preview window" }));
    await vi.waitFor(() =>
      expect(mocks.openPictureInPicture).toHaveBeenCalledWith(TEST_RUNTIME_TAB_ID),
    );
    await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());

    mocks.pictureInPicture = true;
    await screen.rerender(view());
    await userEvent.click(page.getByRole("button", { name: "Preview menu" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Close separate preview window" }));
    await vi.waitFor(() =>
      expect(mocks.closePictureInPicture).toHaveBeenCalledWith(TEST_RUNTIME_TAB_ID),
    );
  });

  it("forwards Cmd/Ctrl+Enter annotations to the composer send path", async () => {
    setup();
    const picked = annotation("annotation-1");
    const onSendAnnotation = vi.fn();
    mocks.pickElement.mockResolvedValue({ annotation: picked, submission: "send" });
    await using _screen = await render(view(onSendAnnotation));
    await userEvent.click(page.getByRole("button", { name: "Annotate preview" }));

    await vi.waitFor(() => expect(onSendAnnotation).toHaveBeenCalledWith(picked, null));
    expect(mocks.addPreviewAnnotation).toHaveBeenCalledWith(TEST_THREAD_REF, picked);
  });

  it("does not reopen a cancelled picker after the permission update finishes", async () => {
    setup();
    let finishUpdate: (() => void) | undefined;
    mocks.setAnnotationSendEnabled.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishUpdate = resolve;
        }),
    );
    await using _screen = await render(view());
    await userEvent.click(page.getByRole("button", { name: "Annotate preview" }));
    await vi.waitFor(() => expect(finishUpdate).toBeDefined());
    expect(mocks.pickElement).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Cancel annotation" }));
    expect(mocks.cancelPickElement).toHaveBeenCalledWith(TEST_RUNTIME_TAB_ID);
    await act(async () => finishUpdate!());
    expect(mocks.pickElement).not.toHaveBeenCalled();
    expect(mocks.addPreviewAnnotation).not.toHaveBeenCalled();
  });

  it("warns when main dropped the crop before handing over the pick", async () => {
    setup();
    const picked = annotation("annotation-3");
    const onSendAnnotation = vi.fn();
    mocks.pickElement.mockResolvedValue({
      annotation: picked,
      submission: "send",
      screenshotFailed: true,
    });
    await using _screen = await render(view(onSendAnnotation));
    await userEvent.click(page.getByRole("button", { name: "Annotate preview" }));

    await vi.waitFor(() => expect(onSendAnnotation).toHaveBeenCalledWith(picked, null));
    expect(mocks.toast).toHaveBeenCalledOnce();
  });
});

it("disables Float preview over chat on an idle server tab until a page loads", async () => {
  setup();
  mocks.idleServerTab = true;
  await using screen = await render(view());
  await expect
    .element(page.getByRole("button", { name: "Float preview over chat" }))
    .toBeDisabled();

  mocks.idleServerTab = false;
  mocks.streamedServerTab = true;
  await screen.rerender(view());
  await expect.element(page.getByRole("button", { name: "Float preview over chat" })).toBeEnabled();
});
