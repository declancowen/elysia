import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@elysiatools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { FetchHttpClient } from "effect/http";
import { NativeClientError } from "./mobile-native-client.ts";
import { nativeBuildMode } from "./mobile-native-client.ts";
import { resolveArtifact } from "./mobile-native-client.ts";

import { HttpClient } from "effect/http";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { ChildProcess } from "effect/process";
import { ChildProcessSpawner } from "effect/process";

const fingerprint = "b".repeat(40);
// No PATH and no shared cache: a build or Blacksmith dispatch that slips through fails fast.
const isolatedHome = (environment: Record<string, string> = {}, marker = false) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "native-client-home-" });
    if (marker) {
      yield* fs.makeDirectory(path.join(home, ".config/t3-task-cache"), { recursive: true });
      yield* fs.writeFileString(path.join(home, ".config/t3-task-cache/remote-only"), "");
    }
    const env = { HOME: home, PATH: "", T3_NATIVE_CLIENT_CACHE: "off", ...environment };
    return { fs, path, home, env };
  });

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, FetchHttpClient.layer))(
  "remote-only builds",
  (it) => {
    it.effect("the marker wins over T3_NATIVE_CLIENT_BUILD=local", () =>
      Effect.gen(function* () {
        const mode = (environment: Record<string, string>, marker: boolean) =>
          isolatedHome(environment, marker).pipe(
            Effect.flatMap(({ home, env }) =>
              nativeBuildMode(home).pipe(Effect.provideService(HostProcess.Environment, env)),
            ),
            Effect.map((result) => result.mode),
          );
        assert.strictEqual(yield* mode({ T3_NATIVE_CLIENT_BUILD: "local" }, true), "remote");
        assert.strictEqual(yield* mode({ T3_NATIVE_CLIENT_BUILD: "remote" }, false), "remote");
        assert.strictEqual(yield* mode({ T3_NATIVE_CLIENT_BUILD: "local" }, false), "local");
        assert.strictEqual(yield* mode({}, false), "default");
      }),
    );

    it.effect("keeps local builds off if the marker cannot be checked", () =>
      Effect.gen(function* () {
        const { home, env, fs, path } = yield* isolatedHome({ T3_NATIVE_CLIENT_BUILD: "local" });
        yield* fs.writeFileString(path.join(home, ".config"), "not a directory");
        const result = yield* nativeBuildMode(home).pipe(
          Effect.provideService(HostProcess.Environment, env),
        );
        assert.strictEqual(result.mode, "remote");
      }),
    );

    it.effect("fails with next steps instead of building after a miss", () =>
      Effect.gen(function* () {
        const { env, home } = yield* isolatedHome({ T3_NATIVE_CLIENT_BUILD: "local" }, true);
        const error = yield* resolveArtifact(home, "android", "arm64-v8a", fingerprint).pipe(
          Effect.provideService(HostProcess.Environment, env),
          Effect.flip,
        );
        assert.instanceOf(error, NativeClientError);
        assert.include(error.message, "never builds one (~/.config/t3-task-cache/remote-only");
        assert.include(error.message, "bash infra/task-cache/install.sh");
        assert.include(error.message, "vp run mobile:install android --prepare --abi arm64-v8a");
      }),
    );

    it.effect("still uses a client that is already cached here", () =>
      Effect.gen(function* () {
        const { fs, path, env, home } = yield* isolatedHome({ T3_NATIVE_CLIENT_BUILD: "remote" });
        const directory = path.join(
          home,
          ".cache/elysia/native-clients/artifacts/android/development-x86_64",
          fingerprint,
        );
        yield* fs.makeDirectory(directory, { recursive: true });
        yield* fs.writeFileString(path.join(directory, "app-debug.apk"), "apk");
        const artifact = yield* resolveArtifact(home, "android", "x86_64", fingerprint).pipe(
          Effect.provideService(HostProcess.Environment, env),
        );
        assert.strictEqual(artifact.source, "local");
      }),
    );
  },
);

it.layer(
  Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make(() =>
        Effect.die("Mobile identity fixtures must never contact a remote service"),
      ),
    ),
  ),
)("Elysia native artifacts", (it) => {
  it.effect(
    "uses only the Elysia artifact cache when an upstream client has the same fingerprint",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "elysia-native-home-" });
        const fingerprint = "a".repeat(40);
        const key = `ios/development/${fingerprint}`;
        const own = path.join(home, ".cache/elysia/native-clients/artifacts", key, "Elysia.app");
        const upstream = path.join(
          home,
          ".cache/t3code/native-clients/artifacts",
          key,
          "T3CodeDev.app",
        );
        for (const [file, value] of [
          [own, "elysia-client"],
          [upstream, "upstream-client-sentinel"],
        ] as const) {
          yield* fs.makeDirectory(path.dirname(file), { recursive: true });
          yield* fs.writeFileString(file, value);
        }
        const resolved = yield* resolveArtifact(home, "ios", null, fingerprint);
        assert.strictEqual(resolved.file, own);
        assert.strictEqual(resolved.source, "local");
        assert.strictEqual(yield* fs.readFileString(upstream), "upstream-client-sentinel");
      }),
  );
  it.effect("refuses unconfigured cloud builds without reading upstream cache credentials", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "elysia-native-home-" });
      const reads: string[] = [];
      const commands: string[] = [];
      const spawner = ChildProcessSpawner.make((command) => {
        if (ChildProcess.isStandardCommand(command)) commands.push(command.command);
        return Effect.succeed(
          ChildProcessSpawner.makeHandle({
            pid: ChildProcessSpawner.ProcessId(1),
            exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
            exitStatus: Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(0) }),
            isRunning: Effect.succeed(false),
            kill: () => Effect.void,
            unref: Effect.succeed(Effect.void),
            stdin: Sink.drain,
            stdout: Stream.empty,
            stderr: Stream.empty,
            all: Stream.empty,
            getInputFd: () => Sink.drain,
            getOutputFd: () => Stream.empty,
          }),
        );
      });
      const error = yield* resolveArtifact(home, "ios", null, "b".repeat(40)).pipe(
        Effect.provideService(FileSystem.FileSystem, {
          ...fs,
          readFileString: (file, encoding) => {
            reads.push(file);
            if (file.endsWith(".task-cache.json"))
              return Effect.succeed('{"endpoint":"https://upstream-cache.invalid"}');
            if (file.endsWith("credentials.json"))
              return Effect.succeed(
                '{"https://upstream-cache.invalid":{"name":"sentinel","token":"upstream-credential-sentinel"}}',
              );
            return fs.readFileString(file, encoding);
          },
        }),
        Effect.provideService(HostProcess.Environment, {
          HOME: home,
          T3_NATIVE_CLIENT_REPOSITORY: "pingdotgg/t3code",
        }),
        Effect.provideService(HostProcess.Platform, "linux"),
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.flip,
      );
      assert.instanceOf(error, NativeClientError);
      assert.match(error.message, /No Elysia EAS project is configured/);
      assert.deepStrictEqual(commands, ["git"]);
      assert.strictEqual(
        reads.some((file) => /task-cache|credentials/.test(file)),
        false,
      );
    }),
  );
});
