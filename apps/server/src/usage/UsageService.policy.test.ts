import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { UsageDay } from "@elysiatools/contracts/usage";
import * as HostProcess from "@elysiatools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as UsageService from "./UsageService.ts";

it.effect(
  "refuses generic usage reads and keeps native profile diagnostics without host access prompts",
  () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const service = yield* UsageService.make.pipe(
        Effect.provideService(HostProcess.HomeDirectory, config.baseDir),
      );
      const window = {
        sinceDay: UsageDay.make("2026-08-01"),
        untilDay: UsageDay.make("2026-08-02"),
        timeZone: "UTC",
      };
      const refused = yield* service.readSummary(window).pipe(Effect.flip);
      assert.equal(refused._tag, "UsageReadError");
      assert.equal(refused.reason, "scanFailed");
      assert.equal(refused.detail, "Select an isolated Elysia CLI profile to read usage.");
      const native = yield* service.readSummary({
        ...window,
        elysiaInstanceId: ProviderInstanceId.make("claudeAgent"),
      });
      assert.deepEqual(native.accessRequests, []);
      assert.equal(native.pricing.source, "elysia-code");
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          SqlitePersistence.layerMemory,
          ServerConfig.layerTest(process.cwd(), { prefix: "elysia-native-usage-policy-" }),
          ServerSettings.layerTest({
            providerInstances: {
              [ProviderInstanceId.make("claudeAgent")]: {
                driver: ProviderDriverKind.make("claudeAgent"),
                usageAccess: "allowed",
              },
            },
          }),
          Layer.mock(ProviderInstanceRegistry.ProviderInstanceRegistry)({
            getInstance: () => Effect.undefined,
          }),
          Layer.succeed(
            HttpClient.HttpClient,
            HttpClient.make(() => Effect.die("Native usage must not fetch public prices")),
          ),
        ).pipe(Layer.provideMerge(NodeServices.layer)),
      ),
      Effect.provideService(HostProcess.Environment, { T3CODE_HOST_ID: "native-usage-policy" }),
    ),
);
