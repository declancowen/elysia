import { type AuthSessionState, AuthFilesystemReadScope } from "@elysiatools/contracts/auth";
import { EnvironmentId, ThreadId } from "@elysiatools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { mediaFileReference } from "@elysiatools/client-runtime/media-reference";
import { createElement, isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { MediaActions, useMediaActions, type MediaActionSource } from "./MediaActions";
import { createElementTreeRenderer } from "../../test/reactElementTree";
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return {
    promise,
    resolve,
  };
}
const granted: Pick<AuthSessionState, "authenticated" | "scopes"> = {
  authenticated: true,
  scopes: [AuthFilesystemReadScope],
};

const state = vi.hoisted(() => ({
  sessions: new Map<string, Pick<AuthSessionState, "authenticated" | "scopes">>(),
  mint: vi.fn(),
  download: vi.fn(),
  png: vi.fn(),
  showMenu: vi.fn(),
  openFile: vi.fn(),
  clipboard: vi.fn(),
  copyText: vi.fn(),
  menuFinished: null as (() => void) | null,
}));

vi.mock("gt-react", async (importOriginal) => {
  const gt = await importOriginal<typeof import("gt-react")>();
  return { ...gt, useMessages: () => gt.mSource };
});
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useCallback: <A,>(callback: A) => callback,
  useRef: <A,>(current: A) => ({ current }),
  useState: <A,>(initial: A) => [initial, () => {}],
}));
vi.mock("../../hooks/useCopyToClipboard", () => ({ writeTextToClipboard: state.copyText }));
vi.mock("../../localApi", () => ({
  readLocalApi: () => ({ contextMenu: { show: state.showMenu } }),
}));
vi.mock("../../state/assets", () => ({ assetEnvironment: { createUrl: {} } }));
vi.mock("../../state/use-atom-query-runner", () => ({ useAtomQueryRunner: () => state.mint }));
vi.mock("../../state/session", () => ({
  environmentSession: { sessionStateAtom: (environmentId: string) => environmentId },
  readPreparedConnection: () => ({ httpBaseUrl: "https://host.test" }),
}));
vi.mock("../../state/query", () => ({
  useEnvironmentQuery: (environmentId: string) => ({
    data: state.sessions.get(environmentId) ?? null,
    error: null,
  }),
}));
vi.mock("../../rpc/atomRegistry", () => ({
  appAtomRegistry: {
    get: (environmentId: string) => {
      const session = state.sessions.get(environmentId);
      return session === undefined ? AsyncResult.initial() : AsyncResult.success(session);
    },
  },
}));
vi.mock("./mediaContent", () => ({ downloadMedia: state.download, readMediaPng: state.png }));
vi.mock("../ui/tooltip", () => ({
  Tooltip: "Tooltip",
  TooltipTrigger: "TooltipTrigger",
  TooltipPopup: "TooltipPopup",
}));
vi.mock("../ui/toast", () => ({
  stackedThreadToast: <A,>(toast: A) => toast,
  toastManager: {
    add: (toast: { type: string }) => {
      if (toast.type !== "loading") state.menuFinished?.();
      return "toast";
    },
    update: () => state.menuFinished?.(),
    close: () => state.menuFinished?.(),
  },
}));

const environmentId = EnvironmentId.make("media-environment");
const threadId = ThreadId.make("media-thread");
const denied: Pick<AuthSessionState, "authenticated" | "scopes"> = {
  authenticated: true,
  scopes: [],
};

function hostSource(_tag: "workspace-file" | "media-file" = "media-file"): MediaActionSource {
  return {
    kind: "image",
    name: "image.png",
    src: null,
    asset: { environmentId, resource: { _tag, threadId, path: "/repo/image.png" } },
    reference: { kind: "file", path: "/repo/image.png", relativePath: "image.png" },
    onOpenFile: state.openFile,
  };
}

const mediaRenderer = createElementTreeRenderer(({ source }: { source: MediaActionSource }) =>
  MediaActions({ source, children: createElement("img") }),
);
const actionsRenderer = createElementTreeRenderer(
  ({
    source,
    capture,
  }: {
    source: MediaActionSource;
    capture: (actions: ReturnType<typeof useMediaActions>) => void;
  }) => {
    capture(useMediaActions(source));
    return null;
  },
);
function mediaActions(source: MediaActionSource) {
  const result: { current: ReturnType<typeof useMediaActions> | null } = { current: null };
  actionsRenderer.render({
    source,
    capture: (actions) => {
      result.current = actions;
    },
  });
  if (result.current === null) throw new Error("Media actions did not render.");
  return result.current;
}

function openMenu(source: MediaActionSource) {
  const find = (node: ReactNode): ((event: unknown) => void) | undefined => {
    if (Array.isArray(node)) return node.map(find).find((handler) => handler !== undefined);
    if (!isValidElement<{ children?: ReactNode; onContextMenu?: (event: unknown) => void }>(node))
      return undefined;
    return node.props.onContextMenu ?? find(node.props.children);
  };
  mediaRenderer.dispose();
  const handler = find(mediaRenderer.render({ source }));
  if (!handler) throw new Error("Media menu handler missing");
  const event = {
    defaultPrevented: false,
    preventDefault() {},
    stopPropagation() {},
    currentTarget: { getBoundingClientRect: () => ({ left: 0, bottom: 0 }) },
    type: "contextmenu",
    button: 2,
    clientX: 1,
    clientY: 1,
  };
  handler(event);
  return () => handler(event);
}

beforeEach(() => {
  state.sessions.clear();
  state.sessions.set(environmentId, denied);
  state.mint
    .mockReset()
    .mockResolvedValue(AsyncResult.success({ relativeUrl: "/api/assets/image.png", expiresAt: 1 }));
  state.download.mockReset().mockResolvedValue(undefined);
  state.png.mockReset().mockResolvedValue(new Blob(["png"], { type: "image/png" }));
  state.showMenu.mockReset().mockResolvedValue(null);
  state.openFile.mockReset();
  state.copyText.mockReset().mockResolvedValue(true);
  state.menuFinished = null;
  class TestClipboardItem {
    constructor(readonly items: Record<string, Promise<Blob>>) {}
  }
  state.clipboard.mockReset().mockImplementation(async (items: TestClipboardItem[]) => {
    await Promise.all(items.flatMap((item) => Object.values(item.items)));
  });
  vi.stubGlobal("ClipboardItem", TestClipboardItem);
  vi.stubGlobal("navigator", { clipboard: { write: state.clipboard } });
});

afterEach(() => {
  actionsRenderer.dispose();
  mediaRenderer.dispose();
  vi.unstubAllGlobals();
});

it.each([
  [
    "image",
    "C:/repo/assets/shot.png",
    "C:/repo",
    String.raw`C:\repo\assets\shot.png`,
    String.raw`assets\shot.png`,
  ],
  [
    "video",
    String.raw`\\server\share\repo/assets/clip.mp4`,
    String.raw`\\server\share\repo`,
    String.raw`\\server\share\repo\assets\clip.mp4`,
    String.raw`assets\clip.mp4`,
  ],
] as const)(
  "copies full and relative paths for %s %s",
  async (kind, path, root, full, relative) => {
    const source: MediaActionSource = {
      ...hostSource(),
      kind,
      reference: mediaFileReference(path, root),
    };
    for (const [action, expected] of [
      ["copy-full-path", full],
      ["copy-relative-path", relative],
    ] as const) {
      const completed = deferred<void>();
      state.copyText.mockImplementationOnce(() => {
        completed.resolve();
        return Promise.resolve(true);
      });
      state.showMenu.mockResolvedValue(action);
      openMenu(source);
      await completed.promise;
      expect(state.copyText).toHaveBeenLastCalledWith(
        expected,
        expect.objectContaining({ target: "file path" }),
      );
    }
    expect(state.mint).not.toHaveBeenCalled();
    expect(state.download).not.toHaveBeenCalled();
  },
);

it("preserves media URLs when copying", async () => {
  const url = "https://cdn.test/assets/clip.mp4?path=C:/repo/media";
  const completed = deferred<void>();
  state.copyText.mockImplementationOnce(() => {
    completed.resolve();
    return Promise.resolve(true);
  });
  state.showMenu.mockResolvedValue("copy-url");
  openMenu({ ...hostSource(), kind: "video", src: url, reference: { kind: "url", url } });
  await completed.promise;
  expect(state.copyText).toHaveBeenCalledWith(url, expect.objectContaining({ target: "URL" }));
  expect(state.mint).not.toHaveBeenCalled();
});

it.each(["workspace-file", "media-file"] as const)(
  "waits for the %s grant before enabling host menu actions",
  (_tag) => {
    for (const [session, disabled] of [
      [null, true],
      [granted, false],
      [denied, true],
    ] as const) {
      if (session === null) state.sessions.delete(environmentId);
      else state.sessions.set(environmentId, session);
      openMenu(hostSource(_tag));

      const items = state.showMenu.mock.lastCall![0];
      expect(items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: "save", disabled }),
          expect.objectContaining({ id: "copy-image", disabled }),
          expect.objectContaining({ id: "open-file", disabled }),
        ]),
      );
      expect(items).toContainEqual({ id: "copy-full-path", label: "Copy full path", icon: "copy" });
    }
    expect(state.mint).not.toHaveBeenCalled();
    expect(state.download).not.toHaveBeenCalled();
  },
);

it("keeps nonhost menu actions available with pending or denied host grants", () => {
  const sources: MediaActionSource[] = [
    { kind: "image", name: "image.png", src: "https://cdn.test/image.png" },
    { kind: "image", name: "image.png", src: "blob:local-image" },
    {
      kind: "image",
      name: "image.png",
      src: null,
      asset: { environmentId, resource: { _tag: "attachment", attachmentId: "upload" } },
    },
  ];
  for (const session of [null, denied]) {
    if (session === null) state.sessions.delete(environmentId);
    else state.sessions.set(environmentId, session);
    for (const source of sources) {
      openMenu(source);
      expect(state.showMenu.mock.lastCall![0]).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: "save", disabled: false }),
          expect.objectContaining({ id: "copy-image", disabled: false }),
        ]),
      );
    }
  }
});

it("saves the original image and copies the decoded preview", async () => {
  const { save, copyImage } = useMediaActions({
    kind: "image",
    name: "scan.tiff",
    src: "https://host.test/scan.tiff",
    copyImageSrc: "blob:decoded-preview",
  });

  await save();
  await copyImage();

  expect(state.download).toHaveBeenCalledWith("https://host.test/scan.tiff", "scan.tiff");
  expect(state.png).toHaveBeenCalledWith("blob:decoded-preview");
});

it("copies through the desktop main process, which works while the window is unfocused", async () => {
  const writeClipboardPng = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("window", { desktopBridge: { writeClipboardPng } });
  const { copyImage } = useMediaActions({
    kind: "image",
    name: "image.png",
    src: "https://host.test/image.png",
  });

  await copyImage();

  expect(state.png).toHaveBeenCalledWith("https://host.test/image.png");
  expect(writeClipboardPng).toHaveBeenCalledWith(new TextEncoder().encode("png"));
  expect(state.clipboard).not.toHaveBeenCalled();
});

it.each(["workspace-file"] as const)(
  "disables denied %s byte actions and prevents imperative requests",
  async (_tag) => {
    const source = hostSource(_tag);
    openMenu(source);
    expect(state.showMenu).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: "save", disabled: true }),
        expect.objectContaining({ id: "copy-image", disabled: true }),
        expect.objectContaining({ id: "open-file", disabled: true }),
      ]),
      { x: 1, y: 1 },
      "mouse",
    );
    await expect(mediaActions(source).save()).rejects.toThrow("cannot read host files");
    await expect(mediaActions(source).copyImage()).rejects.toThrow("cannot read host files");
    expect(state.mint).not.toHaveBeenCalled();
    expect(state.download).not.toHaveBeenCalled();
    expect(state.clipboard).not.toHaveBeenCalled();
  },
);

it("opens again after a failed menu and while a save is still running", async () => {
  state.showMenu.mockRejectedValueOnce(new Error("menu unavailable")).mockResolvedValue("save");
  state.download.mockReturnValue(new Promise(() => {}));
  const failed = new Promise<void>((resolve) => (state.menuFinished = resolve));

  const open = openMenu({ kind: "image", name: "a.png", src: "https://host.test/a.png" });
  await failed;
  open();
  await vi.waitFor(() => expect(state.download).toHaveBeenCalledTimes(1));
  open();
  await vi.waitFor(() => expect(state.download).toHaveBeenCalledTimes(2));
});
