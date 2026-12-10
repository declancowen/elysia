import * as ServerSettings from "../serverSettings.ts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerConfig from "../config.ts";
import * as OtlpEndpointCheck from "./OtlpEndpointCheck.ts";

it.effect("does not probe a diagnostic endpoint when reporting is disabled by fork policy", () => {
  const requests: string[] = [];
  const client = HttpClient.make((request) => {
    requests.push(request.url);
    return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 204 })));
  });
  return Effect.gen(function* () {
    const service = yield* OtlpEndpointCheck.OtlpEndpointCheck;
    for (const signal of ["traces", "metrics", "logs"] as const) {
      const result = yield* service.check({ signal, url: "https://collector.fixture.test" });
      assert.deepStrictEqual(result, { _tag: "Disabled" });
    }
    assert.deepStrictEqual(requests, []);
  }).pipe(
    Effect.provide(
      OtlpEndpointCheck.layer.pipe(
        Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
        Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "elysia-privacy-" })),
        Layer.provide(ServerSettings.layerTest()),
        Layer.provide(NodeServices.layer),
      ),
    ),
  );
});
