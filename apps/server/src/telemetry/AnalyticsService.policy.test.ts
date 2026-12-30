import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@elysiatools/shared/HostProcess";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerConfig from "../config.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as AnalyticsService from "./AnalyticsService.ts";

it.effect("does not create an identity or send analytics despite an enable request", () => {
  const requests: string[] = [];
  const client = HttpClient.make((request) => {
    requests.push(request.url);
    return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 204 })));
  });
  return Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const analytics = yield* AnalyticsService.make.pipe(
      Effect.provideService(HostProcess.HomeDirectory, path.join(config.baseDir, "home")),
    );
    assert.isFalse(yield* analytics.record("privacy.fixture", { model: "fixture-model" }));
    assert.isFalse(yield* analytics.record("feedback.report", {}));
    const status = yield* analytics.status;
    assert.equal(status.effectiveTier, "off");
    const denied = yield* analytics.setTier({ tier: "full", raise: true }).pipe(Effect.flip);
    assert.equal(denied._tag, "TelemetryLockedError");
    assert.isFalse(
      yield* analytics.recordError({ runtime: "server", source: "fixture", errorTag: "Fixture" }),
    );
    yield* analytics.recordOwners([{ source: "device", ownerId: "fixture-owner" }], "client");
    yield* analytics.flush;
    assert.isFalse(yield* fileSystem.exists(config.anonymousIdPath));
    assert.deepStrictEqual(requests, []);
  }).pipe(
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provide(
      Layer.mergeAll(
        ManagedPolicy.layerTest(),
        ServerConfig.layerTest(process.cwd(), { prefix: "elysia-analytics-policy-" }).pipe(
          Layer.provide(NodeServices.layer),
        ),
        NodeServices.layer,
        NodeCrypto.layer,
        ConfigProvider.layer(
          ConfigProvider.fromEnv({
            env: {
              ELYSIA_TELEMETRY_ENABLED: "true",
              T3CODE_POSTHOG_HOST: "https://collector.fixture.test",
            },
          }),
        ),
      ),
    ),
    Effect.scoped,
  );
});
