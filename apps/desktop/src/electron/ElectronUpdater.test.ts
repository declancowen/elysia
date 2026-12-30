// oxlint-disable effecttsgo/node-builtin-import -- Intercepts the spawn electron-updater requires natively.
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import * as Path from "effect/Path";
import * as HostProcess from "@elysiatools/shared/HostProcess";
import { autoUpdater } from "electron-updater";
import type * as NodeChildProcess from "node:child_process";
import * as NodeModule from "node:module";
import { vi } from "vite-plus/test";

// electron-updater requires Electron natively, outside vi.mock's reach, and builds its
// autoUpdater singleton as soon as it is imported.
const nativeUpdater = vi.hoisted(() => {
  const NodeModule = process.getBuiltinModule("node:module");
  const NodeEvents = process.getBuiltinModule("node:events");
  const require = NodeModule.createRequire(import.meta.url);
  const electronPath = NodeModule.createRequire(require.resolve("electron-updater")).resolve(
    "electron",
  );
  const electronModule = new NodeModule.Module(electronPath);
  electronModule.filename = electronPath;
  electronModule.loaded = true;
  electronModule.exports = {
    app: {
      getVersion: () => "1.0.0",
      getName: () => "Elysia",
      isPackaged: true,
      quit: () => undefined,
      once: () => undefined,
    },
    autoUpdater: new NodeEvents.EventEmitter(),
  };
  require.cache[electronPath] = electronModule;
  return electronModule.exports.autoUpdater as InstanceType<typeof NodeEvents.EventEmitter>;
});

import * as ElectronUpdater from "./ElectronUpdater.ts";

const childProcess = NodeModule.createRequire(import.meta.url)("node:child_process") as {
  spawn: (
    command: string,
    args: ReadonlyArray<string>,
    options: NodeChildProcess.SpawnOptions,
  ) => NodeChildProcess.ChildProcess;
};

describe.skipIf(HostProcess.Platform.defaultValue() !== "darwin")(
  "ElectronUpdater macOS install",
  () => {
    it.effect(
      "retries a failed macOS install without fetching the staged archive again and stages a replacement",
      () =>
        Effect.gen(function* () {
          const updater = yield* ElectronUpdater.ElectronUpdater;
          autoUpdater.logger = null;
          yield* updater.setAutoInstallOnAppQuit(false);
          const checkForUpdates = vi
            .fn(() => nativeUpdater.emit("update-downloaded"))
            .mockImplementationOnce(() =>
              nativeUpdater.emit("error", new Error("Local feed unavailable")),
            );
          const quitAndInstall = vi.fn().mockImplementationOnce(() => {
            nativeUpdater.emit("error", new Error("Installer refused to relaunch"));
          });
          Object.assign(nativeUpdater, { checkForUpdates, quitAndInstall });
          const before = nativeUpdater.listenerCount("update-downloaded");
          const failure = yield* Effect.flip(updater.prepareInstall);
          assert.equal(failure._tag, "ElectronUpdaterQuitAndInstallError");
          assert.equal(nativeUpdater.listenerCount("update-downloaded"), before);
          assert.equal(quitAndInstall.mock.calls.length, 0);
          checkForUpdates.mockClear();
          checkForUpdates.mockImplementationOnce(() => true);
          const slow = yield* updater.prepareInstall.pipe(Effect.flip, Effect.forkChild);
          yield* TestClock.adjust("45 seconds");
          assert.equal((yield* Fiber.join(slow))._tag, "ElectronUpdaterQuitAndInstallError");
          const retry = yield* updater.prepareInstall.pipe(
            Effect.forkChild({ startImmediately: true }),
          );
          assert.equal(checkForUpdates.mock.calls.length, 1);
          nativeUpdater.emit("update-downloaded");
          yield* Fiber.join(retry);
          assert.equal(nativeUpdater.listenerCount("update-downloaded"), before);
          assert.equal(quitAndInstall.mock.calls.length, 0);
          const onError = vi.fn();
          yield* updater.on("error", onError);
          const install = updater.quitAndInstall({ isSilent: true, isForceRunAfter: true });
          yield* install;
          assert.equal(onError.mock.calls.length, 1);

          yield* updater.prepareInstall;
          yield* install;
          assert.equal(checkForUpdates.mock.calls.length, 1);
          assert.equal(quitAndInstall.mock.calls.length, 2);

          autoUpdater.emit("update-downloaded", {
            version: "1.0.2",
            downloadedFile: "/cache/update.zip",
            files: [],
            path: "update.zip",
            sha512: "test",
            releaseDate: "2026-12-14T00:00:00Z",
          });
          yield* updater.prepareInstall;
          assert.equal(checkForUpdates.mock.calls.length, 2);
        }).pipe(Effect.provide(ElectronUpdater.layer)),
    );
  },
);

describe.skipIf(HostProcess.Platform.defaultValue() !== "linux")(
  "ElectronUpdater AppImage install",
  () => {
    it.live("relaunches the installed AppImage without the updating process's descriptors", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const dir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-appimage-install-" });
        const appImagePath = path.join(dir, "T3-Code.AppImage");
        const stagedPath = path.join(dir, "T3-Code-1.0.1.AppImage");
        const fdReportPath = path.join(dir, "relaunched-fds.txt");
        yield* fileSystem.writeFileString(appImagePath, "old AppImage");
        yield* fileSystem.writeFileString(
          stagedPath,
          `#!/bin/sh\nls /proc/self/fd > '${fdReportPath}'\n`,
        );
        yield* fileSystem.chmod(stagedPath, 0o755);

        yield* Effect.acquireRelease(
          Effect.sync(() => vi.stubEnv("APPIMAGE", appImagePath)),
          () => Effect.sync(() => vi.unstubAllEnvs()),
        );

        autoUpdater.logger = null;
        Object.assign(autoUpdater, {
          downloadedUpdateHelper: {
            file: stagedPath,
            downloadedFileInfo: { isAdminRightsRequired: false },
          },
        });

        // Electron's main process holds the AppImage runtime's keepalive pipe and some
        // Chromium files without O_CLOEXEC. Node cannot hold such a descriptor, so the
        // relaunch runs with fd 7 opened that way to stand in for them.
        const relaunched = yield* Deferred.make<void>();
        const realSpawn = childProcess.spawn;
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            childProcess.spawn = (command, args, options) => {
              const child = realSpawn(
                "bash",
                ["-c", 'exec 7</dev/null; exec "$@"', "leaky-parent", command, ...args],
                options,
              );
              child.once("exit", () => Deferred.doneUnsafe(relaunched, Effect.void));
              return child;
            };
            NodeModule.syncBuiltinESMExports();
          }),
          () =>
            Effect.sync(() => {
              childProcess.spawn = realSpawn;
              NodeModule.syncBuiltinESMExports();
            }),
        );

        const electronUpdater = yield* ElectronUpdater.ElectronUpdater;
        yield* electronUpdater.quitAndInstall({ isSilent: true, isForceRunAfter: true });
        yield* Deferred.await(relaunched);

        const descriptors = (yield* fileSystem.readFileString(fdReportPath)).trim().split("\n");
        assert.notInclude(
          descriptors,
          "7",
          `relaunched AppImage inherited the updating process's fd 7 (open fds: ${descriptors.join(" ")})`,
        );
      }).pipe(Effect.provide([ElectronUpdater.layer, NodeServices.layer])),
    );
  },
);

it.effect("wraps rejected update checks in the method-specific typed error", () =>
  Effect.gen(function* () {
    const cause = new Error("network unavailable");
    vi.spyOn(autoUpdater, "checkForUpdates").mockImplementationOnce(() => Promise.reject(cause));
    const updater = yield* ElectronUpdater.ElectronUpdater;
    autoUpdater.channel = "beta";

    const error = yield* updater.checkForUpdates(false).pipe(Effect.flip);

    assert.instanceOf(error, ElectronUpdater.ElectronUpdaterCheckForUpdatesError);
    assert.equal(error.channel, "beta");
    assert.strictEqual(error.cause, cause);
    assert.equal(error.message, "Electron updater failed to check for updates on channel beta.");
    assert.notInclude(error.message, cause.message);
  }).pipe(
    Effect.provide(ElectronUpdater.layer),
    Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
  ),
);

it.effect("preserves the execution-time channel on download failures", () =>
  Effect.gen(function* () {
    const cause = new Error("download unavailable");
    vi.spyOn(autoUpdater, "downloadUpdate").mockImplementationOnce(() => Promise.reject(cause));
    const updater = yield* ElectronUpdater.ElectronUpdater;
    autoUpdater.channel = "nightly";

    const error = yield* updater.downloadUpdate.pipe(Effect.flip);

    assert.instanceOf(error, ElectronUpdater.ElectronUpdaterDownloadUpdateError);
    assert.equal(error.channel, "nightly");
    assert.strictEqual(error.cause, cause);
    assert.equal(
      error.message,
      "Electron updater failed to download the update on channel nightly.",
    );
    assert.notInclude(error.message, cause.message);
  }).pipe(
    Effect.provide(ElectronUpdater.layer),
    Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
  ),
);

it.effect("reports safe connection and release diagnostics without copying response secrets", () =>
  Effect.gen(function* () {
    const updater = yield* ElectronUpdater.ElectronUpdater;
    for (const [cause, detail] of [
      [
        new Error("net::ERR_CERT_AUTHORITY_INVALID https://user:secret@example.com/?token=secret"),
        "ERR_CERT_AUTHORITY_INVALID",
      ],
      [Object.assign(new Error("private proxy response"), { code: "ENOTFOUND" }), "ENOTFOUND"],
      [Object.assign(new Error("private HTTP body"), { statusCode: 403 }), "HTTP 403"],
      [
        Object.assign(new Error("private release XML"), {
          code: "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND",
        }),
        "missing its update manifest",
      ],
    ] as const) {
      vi.spyOn(autoUpdater, "checkForUpdates").mockImplementationOnce(() => Promise.reject(cause));
      const error = yield* updater.checkForUpdates(false).pipe(Effect.flip);
      assert.include(error.message, detail);
      assert.notInclude(error.message, "private");
      assert.notInclude(error.message, "secret");
      assert.notInclude(error.message, "https://");
      assert.strictEqual(error.cause, cause);
    }
  }).pipe(
    Effect.provide(ElectronUpdater.layer),
    Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
  ),
);

it.effect("keeps actionable download and install failure codes", () =>
  Effect.gen(function* () {
    const updater = yield* ElectronUpdater.ElectronUpdater;
    vi.spyOn(autoUpdater, "downloadUpdate").mockImplementationOnce(() =>
      Promise.reject(
        Object.assign(new Error("private response"), { code: "ERR_CHECKSUM_MISMATCH" }),
      ),
    );
    const downloadError = yield* updater.downloadUpdate.pipe(Effect.flip);
    assert.include(downloadError.message, "published checksum (ERR_CHECKSUM_MISMATCH)");
    assert.notInclude(downloadError.message, "private");

    vi.spyOn(autoUpdater, "quitAndInstall").mockImplementationOnce(() => {
      throw Object.assign(new Error("private path"), { code: "EACCES" });
    });
    const installError = yield* updater
      .quitAndInstall({ isSilent: true, isForceRunAfter: true })
      .pipe(Effect.flip);
    assert.include(installError.message, "denied (EACCES)");
    assert.notInclude(installError.message, "private");
  }).pipe(
    Effect.provide(ElectronUpdater.layer),
    Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
  ),
);

it.effect("keeps a safe recovery hint for native read-only installation failures", () =>
  Effect.gen(function* () {
    const updater = yield* ElectronUpdater.ElectronUpdater;
    for (const [cause, hint] of [
      [
        new Error(
          "Cannot update while running on a read-only volume. private-path https://user:secret@example.com/?token=secret",
        ),
        "Quit Elysia, move it to Applications",
      ],
      [
        Object.assign(new Error("private path and response"), { code: "EROFS" }),
        "read-only location (EROFS)",
      ],
    ] as const) {
      vi.spyOn(autoUpdater, "quitAndInstall").mockImplementationOnce(() => {
        throw cause;
      });
      const error = yield* updater
        .quitAndInstall({ isSilent: true, isForceRunAfter: true })
        .pipe(Effect.flip);
      assert.include(error.message, hint);
      assert.notInclude(error.message, "private");
      assert.notInclude(error.message, "secret");
      assert.notInclude(error.message, "https://");
      assert.strictEqual(error.cause, cause);
    }
  }).pipe(
    Effect.provide(ElectronUpdater.layer),
    Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
  ),
);

it.effect("preserves quit-and-install flags and the execution-time channel", () =>
  Effect.gen(function* () {
    const cause = new Error("quit and install failed");
    vi.spyOn(autoUpdater, "quitAndInstall").mockImplementationOnce(() => {
      throw cause;
    });
    const updater = yield* ElectronUpdater.ElectronUpdater;
    autoUpdater.channel = "alpha";

    const error = yield* updater
      .quitAndInstall({ isSilent: true, isForceRunAfter: false })
      .pipe(Effect.flip);

    assert.instanceOf(error, ElectronUpdater.ElectronUpdaterQuitAndInstallError);
    assert.equal(error.channel, "alpha");
    assert.equal(error.isSilent, true);
    assert.equal(error.isForceRunAfter, false);
    assert.strictEqual(error.cause, cause);
    assert.equal(
      error.message,
      "Electron updater failed to quit and install the update on channel alpha (silent: true, force run after: false).",
    );
    assert.notInclude(error.message, cause.message);
  }).pipe(
    Effect.provide(ElectronUpdater.layer),
    Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
  ),
);
