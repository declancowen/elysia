import { pickProjectFavicon } from "./window.ts";
import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { ManagedPolicyLimits } from "@elysiatools/contracts/managedPolicy";
import * as HostProcess from "@elysiatools/shared/HostProcess";
import { ManagedPolicyFileError } from "@elysiatools/shared/managedPolicyFile";

import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { vi } from "vite-plus/test";
import type * as Electron from "electron";

const forkPolicy = vi.hoisted(() => ({ connections: true }));
vi.mock("@elysiatools/contracts/forkPolicy", async (original) => {
  const actual = await original<typeof import("@elysiatools/contracts/forkPolicy")>();
  return {
    ...actual,
    get CONNECTIONS_ENABLED() {
      return forkPolicy.connections;
    },
  };
});
const { focusedWebContents, ownerWindow } = vi.hoisted(() => ({
  focusedWebContents: vi.fn(),
  ownerWindow: vi.fn(),
}));
vi.mock("electron", () => ({
  webContents: { getFocusedWebContents: focusedWebContents },
  BrowserWindow: { fromWebContents: ownerWindow },
}));

import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as DesktopBackendConfiguration from "../../backend/DesktopBackendConfiguration.ts";
import * as DesktopBackendManager from "../../backend/DesktopBackendManager.ts";
import * as DesktopBackendPool from "../../backend/DesktopBackendPool.ts";
import * as DesktopAppSettings from "../../settings/DesktopAppSettings.ts";
import * as DesktopShellEnvironment from "../../shell/DesktopShellEnvironment.ts";
import * as DesktopManagedPolicy from "../../app/DesktopManagedPolicy.ts";
import * as DesktopWslEnvironment from "../../wsl/DesktopWslEnvironment.ts";
import * as ElectronDialog from "../../electron/ElectronDialog.ts";
import * as ElectronWindow from "../../electron/ElectronWindow.ts";
import * as DesktopWindow from "../../window/DesktopWindow.ts";
import * as ElectronTheme from "../../electron/ElectronTheme.ts";

import * as DesktopConfig from "../../app/DesktopConfig.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import {
  getLocalEnvironmentBootstraps,
  getWindowFullscreenState,
  pasteAsText,
  pickFolder,
  installRelayTelemetryEnabled,
  probeRemoteEditors,
  setTheme,
  revealWindow,
  readMedia,
  syncHtmlFullscreen,
  toLocalBackendPath,
} from "./window.ts";

const readyWslConfig: DesktopBackendManager.DesktopBackendStartConfig = {
  executablePath: "wsl.exe",
  args: ["-d", "Ubuntu", "--", "node", "/app/bin.mjs"],
  entryPath: "/app/bin.mjs",
  cwd: "/app",
  env: {},
  extendEnv: false,
  bootstrap: {
    mode: "desktop",
    noBrowser: true,
    port: 3774,
    host: "0.0.0.0",
    desktopBootstrapToken: "bootstrap-token",
    tailscaleServeEnabled: false,
    tailscaleServePort: 443,
  },
  bootstrapDelivery: "stdin",
  httpBaseUrl: new URL("http://127.0.0.1:3774"),
  captureOutput: true,
  preflightFailure: Option.none(),
  runningDistro: "Ubuntu",
};

const defaultWslInstance: DesktopBackendManager.DesktopBackendInstance = {
  id: DesktopBackendManager.BackendInstanceId("wsl:default"),
  label: Effect.succeed("WSL (default distro)"),
  start: Effect.void,
  stop: () => Effect.void,
  currentConfig: Effect.succeedSome(readyWslConfig),
  snapshot: Effect.succeed({
    desiredRunning: true,
    ready: true,
    activePid: Option.some(123),
    restartAttempt: 0,
    restartScheduled: false,
  }),
  waitForReady: () => Effect.succeed(true),
};

const backendConfigurationLayer = Layer.succeed(
  DesktopBackendConfiguration.DesktopBackendConfiguration,
  {
    resolvePrimary: Effect.die("unexpected resolvePrimary"),
    resolvePrimaryLabel: Effect.succeed("Windows"),
    resolveWsl: () => Effect.die("unexpected resolveWsl"),
    currentBootstrapToken: Effect.succeed("current-window-token"),
  } satisfies DesktopBackendConfiguration.DesktopBackendConfiguration["Service"],
);

const bootstrapsLayer = (instances: ReadonlyArray<DesktopBackendManager.DesktopBackendInstance>) =>
  Layer.merge(DesktopBackendPool.layerTest([...instances]), backendConfigurationLayer);

describe("getLocalEnvironmentBootstraps", () => {
  it.effect("hands out the current window's token to a backend launched with the secret", () =>
    Effect.gen(function* () {
      const result = yield* getLocalEnvironmentBootstraps.handler();

      assert.deepEqual(result, [
        {
          id: "wsl:default",
          label: "WSL (Ubuntu)",
          runningDistro: "Ubuntu",
          httpBaseUrl: "http://127.0.0.1:3774/",
          wsBaseUrl: "ws://127.0.0.1:3774/",
          bootstrapToken: "current-window-token",
        },
      ]);
    }).pipe(
      Effect.provide(
        bootstrapsLayer([
          {
            ...defaultWslInstance,
            currentConfig: Effect.succeedSome({
              ...readyWslConfig,
              bootstrap: {
                ...readyWslConfig.bootstrap,
                desktopBootstrapSecret: "desktop-secret",
              },
            }),
          },
        ]),
      ),
    ),
  );

  it.effect("includes the token only once the backend has reported ready", () =>
    Effect.gen(function* () {
      const result = yield* getLocalEnvironmentBootstraps.handler();

      assert.deepEqual(result, [
        {
          id: "wsl:default",
          label: "WSL (Ubuntu)",
          runningDistro: "Ubuntu",
          httpBaseUrl: "http://127.0.0.1:3774/",
          wsBaseUrl: "ws://127.0.0.1:3774/",
        },
      ]);
    }).pipe(
      Effect.provide(
        bootstrapsLayer([
          {
            ...defaultWslInstance,
            snapshot: Effect.succeed({
              desiredRunning: true,
              ready: false,
              activePid: Option.some(123),
              restartAttempt: 0,
              restartScheduled: false,
            }),
          },
        ]),
      ),
    ),
  );
});

describe("pickFolder", () => {
  const pick = (
    targetEnvironmentId: string,
    selectedFolder: string,
    { wslOnly = false, instances = [defaultWslInstance], wslInstalled = true } = {},
  ) =>
    pickFolder.handler({ targetEnvironmentId }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(DesktopEnvironment.DesktopEnvironment, {
            platform: "win32",
          } as unknown as DesktopEnvironment.DesktopEnvironment["Service"]),
          Layer.mock(ElectronDialog.ElectronDialog)({
            pickFolder: () => Effect.succeedSome(selectedFolder),
          }),
          Layer.mock(ElectronWindow.ElectronWindow)({ focusedMainOrFirst: Effect.succeedNone }),
          DesktopBackendPool.layerTest(instances),
          DesktopAppSettings.layerTest({
            ...DesktopAppSettings.DEFAULT_DESKTOP_SETTINGS,
            localEnvironmentEnabled: true,
            wslBackendEnabled: true,
            wslOnly,
          }),
          // Debian became the Windows default after wsl:default started on Ubuntu.
          DesktopWslEnvironment.layerTest({
            isAvailable: true,
            recheckAvailability: () => wslInstalled,
            distros: [
              { name: "Ubuntu", isDefault: false, version: 2 },
              { name: "Debian", isDefault: true, version: 2 },
            ],
          }),
        ),
      ),
    );

  it.effect("converts a WSL folder only for the distro the target backend runs", () =>
    Effect.gen(function* () {
      const debian = "\\\\wsl$\\Debian\\tmp\\demo";
      const spaced = "\\\\wsl$\\Debian Dev\\tmp\\demo";
      assert.strictEqual(yield* pick("wsl:default", debian), debian);
      assert.strictEqual(yield* pick("wsl:default", spaced), spaced);
      assert.strictEqual(
        yield* pick("wsl:default", "\\\\wsl.localhost\\ubuntu\\tmp\\demo"),
        "/tmp/demo",
      );
      // An unpooled target has no known distro, so the renderer routes the folder.
      assert.strictEqual(yield* pick("wsl:Arch", debian), debian);
      // WSL-only mode runs the WSL backend as the primary instance.
      const primaryOnly = {
        wslOnly: true,
        instances: [
          { ...defaultWslInstance, id: DesktopBackendManager.BackendInstanceId("primary") },
        ],
      };
      assert.strictEqual(yield* pick("wsl:Ubuntu", debian, primaryOnly), debian);
      assert.strictEqual(
        yield* pick("wsl:Ubuntu", "\\\\wsl$\\Ubuntu\\tmp\\demo", primaryOnly),
        "/tmp/demo",
      );
      // WSL uninstalled while the picker still targets it: no dialog, and no wsl.exe behind it.
      assert.isNull(yield* pick("wsl:default", debian, { wslInstalled: false }));
    }),
  );
});

describe("toLocalBackendPath", () => {
  const { runningDistro: _, ...windowsConfig } = readyWslConfig;
  it.effect("converts paths through wslpath only for backends running in WSL", () =>
    Effect.gen(function* () {
      const convert = (backendId: string, path = "C:\\Users\\me\\project") =>
        toLocalBackendPath.handler({ backendId, path });
      assert.strictEqual(yield* convert("primary"), "C:\\Users\\me\\project");
      assert.strictEqual(yield* convert("wsl:default"), "/drives/c/Users/me/project");
      assert.strictEqual(yield* convert("wsl:missing"), null);
      assert.strictEqual(
        yield* convert("wsl:default", "\\\\wsl.localhost\\ubuntu\\home\\me\\repo"),
        "/home/me/repo",
      );
      assert.strictEqual(yield* convert("wsl:default", "\\\\wsl$\\Debian\\home\\me\\repo"), null);
      assert.strictEqual(
        yield* convert("primary", "\\\\wsl$\\Debian\\home\\me\\repo"),
        "\\\\wsl$\\Debian\\home\\me\\repo",
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          DesktopBackendPool.layerTest([
            {
              ...defaultWslInstance,
              id: DesktopBackendManager.BackendInstanceId("primary"),
              currentConfig: Effect.succeedSome(windowsConfig),
            },
            defaultWslInstance,
          ]),
          DesktopWslEnvironment.layerTest({
            windowsToWslPath: (distro, windowsPath) =>
              distro === "Ubuntu" && windowsPath === "C:\\Users\\me\\project"
                ? Option.some("/drives/c/Users/me/project")
                : Option.none(),
          }),
        ),
      ),
    ),
  );
});

describe("installRelayTelemetryEnabled", () => {
  // The renderer reads this over sync IPC, so the answer must not wait on the filesystem.
  const relayTelemetryEnabled = (
    env: NodeJS.ProcessEnv,
    policy?: Parameters<typeof DesktopManagedPolicy.layerTest>[0],
    loginShellEnv: NodeJS.ProcessEnv = {},
  ) =>
    Effect.gen(function* () {
      const listeners = new Map<string, DesktopIpc.DesktopIpcSyncListener>();
      const ipcMain: DesktopIpc.DesktopIpcMain = {
        removeHandler: () => undefined,
        handle: () => undefined,
        removeAllListeners: (channel) => void listeners.delete(channel),
        on: (channel, listener) => void listeners.set(channel, listener),
      };
      let discoveryFinished = false;
      const ask = () => {
        const event = { returnValue: undefined as unknown };
        listeners.get(IpcChannels.GET_RELAY_TELEMETRY_ENABLED_CHANNEL)?.(event as never);
        return event.returnValue;
      };
      yield* installRelayTelemetryEnabled().pipe(
        Effect.provideService(HostProcess.Environment, env),
        Effect.provideService(DesktopShellEnvironment.DesktopShellEnvironment, {
          installIntoProcess: Effect.succeed(true),
          awaitDiscovery: Effect.succeed(true),
          awaitUserShellDiscovery: Effect.succeed(true),
          discoveryFinished: Effect.sync(() => discoveryFinished),
          updates: Stream.empty,
        }),
        Effect.provide(
          Layer.mergeAll(DesktopIpc.layerTest(ipcMain), DesktopManagedPolicy.layerTest(policy)),
        ),
      );
      const beforeDiscovery = ask();
      // The login shell's values land in the process env after startup has installed handlers.
      Object.assign(env, loginShellEnv);
      discoveryFinished = true;
      return { beforeDiscovery, afterDiscovery: ask() };
    }).pipe(Effect.scoped);

  it.effect("keeps relay telemetry disabled regardless of the desktop host preference", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* relayTelemetryEnabled({ ELYSIA_TELEMETRY_ENABLED: "false" }), {
        beforeDiscovery: false,
        afterDiscovery: false,
      });
      // The fork policy remains authoritative before and after shell discovery.
      assert.deepEqual(yield* relayTelemetryEnabled({}), {
        beforeDiscovery: false,
        afterDiscovery: false,
      });
      assert.deepEqual(
        yield* relayTelemetryEnabled({}, undefined, { ELYSIA_TELEMETRY_ENABLED: "false" }),
        { beforeDiscovery: false, afterDiscovery: false },
      );
    }),
  );

  it.effect("turns relay tracing off when the managed policy turns telemetry off", () =>
    Effect.gen(function* () {
      const policy = (limits: ManagedPolicyLimits) => ({
        schemaVersion: 1 as const,
        organization: "Example Corp",
        limits,
      });
      const after = function* (...args: Parameters<typeof relayTelemetryEnabled>) {
        return (yield* relayTelemetryEnabled(...args)).afterDiscovery;
      };
      assert.isFalse(yield* after({}, policy({ telemetry: false })));
      assert.isFalse(yield* after({}, policy({ webhookTasks: false })));
      // A policy that cannot be read fails closed.
      assert.isFalse(
        yield* after({}, new ManagedPolicyFileError({ path: "/test", reason: "bad JSON" })),
      );
    }),
  );
});

describe("readMedia", () => {
  it.effect("reads http(s) media only for the main window", () =>
    Effect.gen(function* () {
      const mib = new Uint8Array(1024 * 1024);
      const fetch = vi.fn(async (url: string) => {
        if (url.endsWith("/missing.png")) return new Response("Not Found", { status: 404 });
        if (url.endsWith("/small.png")) return new Response(new Uint8Array([1, 2]));
        let sent = 0;
        // 257 MiB from one reused chunk: over the cap without allocating it.
        const huge = new ReadableStream<Uint8Array>({
          pull: (controller) => (sent++ < 257 ? controller.enqueue(mib) : controller.close()),
        });
        return new Response(huge);
      });
      const main = {
        webContents: { id: 1, session: { fetch } },
      } as unknown as Electron.BrowserWindow;
      const read = (url: string, senderId: number) =>
        readMedia
          .handler(url, { sender: { id: senderId } })
          .pipe(
            Effect.provide(
              Layer.mock(ElectronWindow.ElectronWindow)({ main: Effect.succeedSome(main) }),
            ),
          );

      assert.strictEqual(yield* read("https://example.com/a.png", 2), null);
      assert.strictEqual(yield* read("file:///etc/passwd", 1), null);
      assert.strictEqual(fetch.mock.calls.length, 0);
      assert.deepEqual(yield* read("https://example.com/small.png", 1), {
        status: 200,
        mimeType: "",
        data: Buffer.from([1, 2]),
      });
      assert.deepEqual(yield* read("https://example.com/missing.png", 1), {
        status: 404,
        mimeType: "text/plain;charset=UTF-8",
        data: new Uint8Array(),
      });
      assert.deepEqual(yield* read("https://example.com/huge.mp4", 1), {
        status: 413,
        mimeType: "",
        data: new Uint8Array(),
      });
    }),
  );
  it.effect("rejects a declared oversized Content-Length without reading the body", () =>
    Effect.gen(function* () {
      let pulls = 0;
      let cancelled = false;
      const body = new ReadableStream<Uint8Array>({
        pull: (controller) => {
          pulls++;
          controller.enqueue(new Uint8Array(1024 * 1024));
        },
        cancel: () => {
          cancelled = true;
        },
      });
      const fetch = vi.fn(
        async () =>
          new Response(body, { headers: { "content-length": String(1024 * 1024 * 1024) } }),
      );
      const main = {
        webContents: { id: 1, session: { fetch } },
      } as unknown as Electron.BrowserWindow;

      const result = yield* readMedia
        .handler("https://example.com/huge.mp4", { sender: { id: 1 } })
        .pipe(
          Effect.provide(
            Layer.mock(ElectronWindow.ElectronWindow)({ main: Effect.succeedSome(main) }),
          ),
        );

      assert.deepEqual(result, { status: 413, mimeType: "", data: new Uint8Array() });
      assert.isTrue(cancelled);
      // The stream pulls once to fill its queue before anyone reads.
      assert.isAtMost(pulls, 1);
    }),
  );
});

describe("getWindowFullscreenState", () => {
  it.effect("reads the current native window state", () => {
    const window = { isFullScreen: () => true } as Electron.BrowserWindow;

    return Effect.gen(function* () {
      assert.isTrue(yield* getWindowFullscreenState.handler());
    }).pipe(
      Effect.provide(
        Layer.mock(ElectronWindow.ElectronWindow)({
          currentMainOrFirst: Effect.succeedSome(window),
        }),
      ),
    );
  });
});

describe("setTheme", () => {
  it.effect("keeps the selected palette behind the renderer across appearance changes", () =>
    Effect.gen(function* () {
      let source = "system";
      let background = "#ffffff";
      const window = {
        setBackgroundColor: (value: string) => {
          background = value;
        },
      } as Electron.BrowserWindow;
      const layer = Layer.mergeAll(
        Layer.mock(ElectronTheme.ElectronTheme)({
          setSource: (value) =>
            Effect.sync(() => {
              source = value;
            }),
        }),
        Layer.mock(ElectronWindow.ElectronWindow)({
          currentMainOrFirst: Effect.succeedSome(window),
        }),
      );

      yield* setTheme
        .handler({ theme: "dark", backgroundColor: "#002244" })
        .pipe(Effect.provide(layer));
      assert.equal(source, "dark");
      assert.equal(background, "#002244");
      yield* setTheme
        .handler({ theme: "light", backgroundColor: "#ffffff" })
        .pipe(Effect.provide(layer));
      assert.equal(source, "light");
      assert.equal(background, "#ffffff");

      // Old clients can still update native appearance without erasing a palette.
      yield* setTheme.handler("system").pipe(Effect.provide(layer));
      assert.equal(source, "system");
      assert.equal(background, "#ffffff");
    }),
  );

  it.effect("rejects invalid canvas colours before changing window appearance", () =>
    Effect.gen(function* () {
      let updates = 0;
      const layer = Layer.mergeAll(
        Layer.mock(ElectronTheme.ElectronTheme)({
          setSource: () =>
            Effect.sync(() => {
              updates += 1;
            }),
        }),
        Layer.mock(ElectronWindow.ElectronWindow)({
          currentMainOrFirst: Effect.die("invalid input must not access the window"),
        }),
      );
      const result = yield* setTheme
        .handler({ theme: "dark", backgroundColor: "red" })
        .pipe(Effect.provide(layer), Effect.exit);
      assert.equal(result._tag, "Failure");
      assert.equal(updates, 0);
    }),
  );
});

it.effect("Elysia uses the native folder picker even with an old WSL target", () =>
  Effect.gen(function* () {
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        forkPolicy.connections = false;
      }),
      () =>
        Effect.sync(() => {
          forkPolicy.connections = true;
        }),
    );
    const result = yield* pickFolder
      .handler({ targetEnvironmentId: "wsl:Ubuntu", initialPath: "/Projects" })
      .pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.mock(DesktopBackendPool.DesktopBackendPool)({
              get: () => Effect.die("Elysia must not query WSL backends for native folder picking"),
            }),
            DesktopAppSettings.layerTest(),
            DesktopEnvironment.layer({
              dirname: "/repo/apps/desktop/src",
              homeDirectory: "/Users/alice",
              platform: "win32",
              processArch: "x64",
              appVersion: "1.2.3",
              appPath: "/repo",
              isPackaged: true,
              resourcesPath: "/resources",
              runningUnderArm64Translation: false,
            }).pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, DesktopConfig.layerTest({})))),
            Layer.mock(ElectronWindow.ElectronWindow)({ focusedMainOrFirst: Effect.succeedNone }),
            Layer.mock(ElectronDialog.ElectronDialog)({
              pickFolder: ({ defaultPath }) => {
                assert.deepEqual(defaultPath, Option.some("/Projects"));
                return Effect.succeedSome("C:\\Projects\\Work");
              },
            }),
            Layer.mock(DesktopWslEnvironment.DesktopWslEnvironment)({
              listDistros: Effect.die("Elysia must not discover WSL for folder picking"),
            }),
          ),
        ),
      );
    assert.equal(result, "C:\\Projects\\Work");
  }),
);

describe("pasteAsText", () => {
  it.effect(
    "pastes into the focused guest only after the main renderer acknowledges the menu action",
    () => {
      const paste = vi.fn();
      const mainPaste = vi.fn();
      const window = {
        webContents: { id: 42, paste: mainPaste },
        isDestroyed: () => false,
      } as unknown as Electron.BrowserWindow;
      focusedWebContents.mockReturnValue({ paste, isDestroyed: () => false });
      ownerWindow.mockReturnValue(window);

      return Effect.gen(function* () {
        yield* pasteAsText.handler(undefined, { sender: { id: 42 } });
        assert.equal(paste.mock.calls.length, 1);
        assert.equal(mainPaste.mock.calls.length, 0);

        yield* pasteAsText.handler(undefined, { sender: { id: 99 } });
        assert.equal(paste.mock.calls.length, 1);
        ownerWindow.mockReturnValue({}); // A focused PiP/other BrowserWindow.
        yield* pasteAsText.handler(undefined, { sender: { id: 42 } });
        assert.equal(paste.mock.calls.length, 1);
        ownerWindow.mockReturnValue(null); // Detached contents.
        yield* pasteAsText.handler(undefined, { sender: { id: 42 } });
        assert.equal(paste.mock.calls.length, 1);
        ownerWindow.mockReturnValue(window);
        focusedWebContents.mockReturnValue({ paste, isDestroyed: () => true });
        yield* pasteAsText.handler(undefined, { sender: { id: 42 } });
        assert.equal(paste.mock.calls.length, 1);
        focusedWebContents.mockReturnValue(null);
        yield* pasteAsText.handler(undefined, { sender: { id: 42 } });
        assert.equal(paste.mock.calls.length, 1);
      }).pipe(
        Effect.provide(
          Layer.merge(
            Layer.mock(ElectronWindow.ElectronWindow)({ main: Effect.succeedSome(window) }),
            Layer.mock(DesktopWindow.DesktopWindow)({ threadPopout: () => Effect.succeedNone }),
          ),
        ),
      );
    },
  );
});

describe("revealWindow", () => {
  it.effect("reveals the main window only when it asks", () => {
    const window = { webContents: { id: 42 } } as unknown as Electron.BrowserWindow;
    const reveal = vi.fn(() => Effect.void);
    return Effect.gen(function* () {
      yield* revealWindow.handler(undefined, { sender: { id: 99 } });
      assert.equal(reveal.mock.calls.length, 0);
      yield* revealWindow.handler(undefined, { sender: { id: 42 } });
      assert.deepEqual(reveal.mock.calls, [[window]]);
    }).pipe(
      Effect.provide(
        Layer.mock(ElectronWindow.ElectronWindow)({
          main: Effect.succeedSome(window),
          reveal,
        }),
      ),
    );
  });
});

describe("pickProjectFavicon", () => {
  const pickerLayer = (
    pickFiles: () => Effect.Effect<Array<string>>,
    settings?: DesktopAppSettings.DesktopSettings,
  ) =>
    Layer.mergeAll(
      Layer.mock(ElectronDialog.ElectronDialog)({ pickFiles }),
      Layer.mock(ElectronWindow.ElectronWindow)({
        focusedMainOrFirst: Effect.succeedNone,
      }),
      DesktopAppSettings.layerTest(settings),
    );

  it.effect("opens a single-image picker from the project directory", () =>
    Effect.gen(function* () {
      const pickFiles = vi.fn(() => Effect.succeed(["/pictures/icon.png"]));
      const result = yield* pickProjectFavicon
        .handler("/project")
        .pipe(Effect.provide(pickerLayer(pickFiles)));

      assert.strictEqual(result, "/pictures/icon.png");
      assert.deepEqual(pickFiles.mock.calls, [
        [
          {
            owner: Option.none(),
            defaultPath: Option.some("/project"),
            multiple: false,
            filters: [
              {
                name: "Images",
                extensions: [
                  "apng",
                  "avif",
                  "bmp",
                  "gif",
                  "ico",
                  "heic",
                  "heif",
                  "jfif",
                  "jpeg",
                  "jpg",
                  "png",
                  "svg",
                  "tif",
                  "tiff",
                  "webp",
                  "icns",
                ],
              },
            ],
          },
        ],
      ]);
    }),
  );

  it.effect("does not open a picker while the local environment is off", () =>
    Effect.gen(function* () {
      const pickFiles = vi.fn(() => Effect.succeed(["/pictures/icon.png"]));
      const result = yield* pickProjectFavicon.handler("/project").pipe(
        Effect.provide(
          pickerLayer(pickFiles, {
            ...DesktopAppSettings.DEFAULT_DESKTOP_SETTINGS,
            localEnvironmentEnabled: false,
          }),
        ),
      );

      assert.strictEqual(result, null);
      assert.strictEqual(pickFiles.mock.calls.length, 0);
    }),
  );
});

describe("syncHtmlFullscreen", () => {
  const fullscreenWindow = (fullscreen: boolean, { animatedExit = false } = {}) => {
    let current = fullscreen;
    let exiting = false;
    const queued: boolean[] = [];
    const leaveListeners: Array<() => void> = [];
    const leave = () => {
      current = false;
      for (const listener of leaveListeners) listener();
    };
    // Like macOS, an animated exit keeps reporting fullscreen and queues requests until it ends.
    const setFullScreen = vi.fn((next: boolean) => {
      if (exiting) queued.push(next);
      else if (next) current = true;
      else if (!current) return;
      else if (animatedExit) exiting = true;
      else leave();
    });
    const finishExit = () => {
      exiting = false;
      leave();
      for (const next of queued.splice(0)) setFullScreen(next);
    };
    const window = {
      webContents: { id: 1 },
      isDestroyed: () => false,
      isFullScreen: () => current,
      setFullScreen,
      on: (event: string, listener: () => void) => {
        if (event === "leave-full-screen") leaveListeners.push(listener);
      },
    } as unknown as Electron.BrowserWindow;
    const layer = Layer.mock(ElectronWindow.ElectronWindow)({ main: Effect.succeedSome(window) });
    return { window, setFullScreen, finishExit, layer };
  };
  const fromMainRenderer = { sender: { id: 1 } };

  it.effect("takes the screen for the app's own fullscreen element and gives it back", () => {
    const { window, layer } = fullscreenWindow(false);
    return Effect.gen(function* () {
      yield* syncHtmlFullscreen.handler(true, fromMainRenderer);
      assert.isTrue(window.isFullScreen());

      yield* syncHtmlFullscreen.handler(false, fromMainRenderer);
      assert.isFalse(window.isFullScreen());
    }).pipe(Effect.provide(layer));
  });

  it.effect("keeps a window the user had already made fullscreen", () => {
    const { window, setFullScreen, layer } = fullscreenWindow(true);
    return Effect.gen(function* () {
      yield* syncHtmlFullscreen.handler(true, fromMainRenderer);
      yield* syncHtmlFullscreen.handler(false, fromMainRenderer);

      assert.isTrue(window.isFullScreen());
      assert.strictEqual(setFullScreen.mock.calls.length, 0);
    }).pipe(Effect.provide(layer));
  });
});

it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32")(
  "finds remote editors installed without PATH launchers",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "elysia-remote-editors-" });
      for (const app of ["Cursor", "Visual Studio Code", "WebStorm"]) {
        const executable = path.join(
          home,
          "Applications",
          `${app}.app`,
          app === "WebStorm" ? "Contents/MacOS/webstorm" : "Contents/Resources/app/bin/code",
        );
        yield* fs.makeDirectory(path.dirname(executable), { recursive: true });
        yield* fs.writeFileString(executable, "#!/bin/sh\n");
        yield* fs.chmod(executable, 0o755);
      }
      const editors = yield* probeRemoteEditors.handler(undefined).pipe(
        Effect.provideService(HostProcess.Environment, {
          HOME: home,
          PATH: path.join(home, "empty"),
        }),
        Effect.provideService(HostProcess.Platform, "darwin"),
      );
      assert.include(editors, "cursor");
      assert.include(editors, "vscode");
      assert.include(editors, "webstorm");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
