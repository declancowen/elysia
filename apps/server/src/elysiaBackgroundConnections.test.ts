import * as CliInstall from "./cli/install.ts";
import * as BootService from "./cloud/bootService.ts";
import * as PinnedRuntime from "./cloud/pinnedRuntime.ts";
import * as NpmRelease from "./cloud/npmRelease.ts";
import * as ProcessRunner from "./processRunner.ts";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ConfigProvider from "effect/ConfigProvider";
import * as HostProcess from "@elysiatools/shared/HostProcess";
import * as RelayClientLedger from "./cloud/RelayClientLedger.ts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { EnvironmentSigningKey } from "./cloud/environmentKeys.ts";
import * as ManagedPolicy from "./policy/ManagedPolicy.ts";
import * as ServerConfig from "./config.ts";
import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { CONNECTIONS_ENABLED } from "@elysiatools/contracts/forkPolicy";
import { ThreadId } from "@elysiatools/contracts/baseSchemas";
import * as RelayClient from "@elysiatools/shared/relayClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as ServerSecretStore from "./auth/ServerSecretStore.ts";
import * as ServerEnvironment from "./environment/ServerEnvironment.ts";
import * as ThreadManagement from "./orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "./project/ProjectService.ts";
import * as AgentAwarenessRelay from "./relay/AgentAwarenessRelay.ts";
import * as ManagedEndpointRuntime from "./cloud/ManagedEndpointRuntime.ts";
import { resolveRelayClientTracingConfig } from "./cloud/publicConfig.ts";
import { readAgentActivityPublishingActive } from "./cloud/config.ts";
import { remoteSshDeviceHosts } from "./device/localSshDeviceHost.ts";

const secrets = Layer.mock(ServerSecretStore.ServerSecretStore)({
  get: () => Effect.die("Disabled connections must not read saved relay credentials."),
  getOrCreateRandom: () => Effect.die("Disabled connections must not create cloud key material."),
});

describe("Elysia background connections policy", () => {
  it.effect(
    "refuses standalone installs and upstream npm lookup before downloads or commands",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "elysia-standalone-policy-" });
        const baseDir = path.join(root, "state");
        const runner = ProcessRunner.ProcessRunner.of({
          run: () => Effect.die("Standalone policy must not run a command"),
        });
        const http = HttpClient.make(() =>
          Effect.die("Standalone policy must not download anything"),
        );
        assert.equal((yield* CliInstall.installCli().pipe(Effect.flip))._tag, "CliInstallError");
        const error = yield* PinnedRuntime.ensurePinnedRuntimeInstalled({
          baseDir,
          version: "1.2.3",
          fs,
          path,
          runner,
          httpClient: http,
          platform: "darwin",
          arch: "arm64",
          validate: () => Effect.die("Standalone policy must not validate a runtime"),
        }).pipe(Effect.flip);
        assert.equal(error._tag, "PinnedRuntimeInstallError");
        const service = yield* BootService.make({
          baseDir,
          logsDir: path.join(baseDir, "logs"),
          cliVersion: "1.2.3",
        }).pipe(
          Effect.provideService(ProcessRunner.ProcessRunner, runner),
          Effect.provideService(HttpClient.HttpClient, http),
          Effect.provideService(HostProcess.Platform, "darwin"),
          Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: { HOME: root } }))),
        );
        assert.equal((yield* service.install().pipe(Effect.flip))._tag, "BootServiceInstallError");
        const release = yield* NpmRelease.make().pipe(
          Effect.provideService(ProcessRunner.ProcessRunner, runner),
          Effect.provideService(HttpClient.HttpClient, http),
        );
        assert.isNull(yield* release.get({ spec: "latest" }));
        assert.isFalse(yield* fs.exists(baseDir));
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it("does not configure a relay exporter even with runtime or bundled tracing credentials", () => {
    const configured = {
      tracesUrl: "https://telemetry.example.test/v1/traces",
      tracesDataset: "fixture",
      tracesToken: "fixture-token",
    };
    assert.isNull(
      resolveRelayClientTracingConfig(
        {
          T3CODE_TELEMETRY_ENABLED: "true",
          T3CODE_RELAY_CLIENT_OTLP_TRACES_URL: configured.tracesUrl,
          T3CODE_RELAY_CLIENT_OTLP_TRACES_DATASET: configured.tracesDataset,
          T3CODE_RELAY_CLIENT_OTLP_TRACES_TOKEN: configured.tracesToken,
        },
        configured,
      ),
    );
    assert.isNull(resolveRelayClientTracingConfig({}, configured));
  });
  it.effect(
    "does not create relay identity, read secrets, subscribe or publish background activity",
    () =>
      Effect.gen(function* () {
        assert.isFalse(CONNECTIONS_ENABLED);
        const relay = yield* AgentAwarenessRelay.make;
        yield* relay.start();
        yield* relay.requestCatchUp();
        yield* relay.publishThread(ThreadId.make("elysia-local-thread"));
        yield* relay.drain;
        const store = yield* ServerSecretStore.ServerSecretStore;
        assert.isFalse(yield* readAgentActivityPublishingActive(store));
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            NodeServices.layer,
            NodeCrypto.layer,
            Layer.mock(EnvironmentSigningKey)({ publicKey: "unused-disabled-key" }),
            secrets,
            Layer.mock(RelayClientLedger.RelayClientLedger)({}),
            Layer.mock(ServerEnvironment.ServerEnvironment)({}),
            Layer.mock(ServerEnvironment.ServerEnvironmentIdentity)({}),
            Layer.succeed(
              HttpClient.HttpClient,
              HttpClient.make(() =>
                Effect.die("Disabled connections must not issue HTTP requests"),
              ),
            ),
            Layer.mock(ThreadManagement.ThreadManagementService)({}),
            Layer.mock(ProjectService.ProjectService)({}),
          ),
        ),
      ),
  );

  it.effect(
    "never installs or launches a tunnel even when a saved runtime configuration is supplied",
    () =>
      Effect.gen(function* () {
        const serverConfig = yield* ServerConfig.ServerConfig;
        const runtime = yield* ManagedEndpointRuntime.make.pipe(
          Effect.provide(RelayClient.layerCloudflared({ baseDir: serverConfig.baseDir })),
        );
        const config = {
          providerKind: "cloudflare_tunnel",
          connectorToken: "unused-fixture",
        } as const;
        assert.deepEqual(yield* runtime.applyConfig(config), { status: "disabled" });
        yield* runtime.requestRecovery(config);
        assert.isNull(yield* runtime.inspectConnector);
        assert.lengthOf(yield* Stream.runCollect(runtime.readinessChanged), 0);
        assert.lengthOf(yield* Stream.runCollect(runtime.recoveryRequests), 0);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            NodeServices.layer,
            NodeCrypto.layer,
            ManagedPolicy.layerTest(),
            Layer.mock(RelayClientLedger.RelayClientLedger)({}),
            secrets,
            ServerConfig.layerTest(process.cwd(), { prefix: "disabled-connections-" }).pipe(
              Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
            ),
            Layer.succeed(
              ChildProcessSpawner.ChildProcessSpawner,
              ChildProcessSpawner.make(() =>
                Effect.die("Disabled hosting must not spawn a connector."),
              ),
            ),
            Layer.succeed(
              HttpClient.HttpClient,
              HttpClient.make(() =>
                Effect.die("Disabled hosting must not make a network request."),
              ),
            ),
          ),
        ),
      ),
  );

  it.effect("ignores persisted SSH device hosts before any alias probing or connection", () =>
    remoteSshDeviceHosts([
      { kind: "ssh", id: "saved-remote", label: "Saved remote", target: "remote-fixture" },
    ]).pipe(
      Effect.tap((hosts) => Effect.sync(() => assert.deepEqual(hosts, []))),
      Effect.provide(NodeServices.layer),
      Effect.provideService(
        ChildProcessSpawner.ChildProcessSpawner,
        ChildProcessSpawner.make(() => Effect.die("Disabled device sync must not execute SSH.")),
      ),
    ),
  );
});
