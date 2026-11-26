import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as RelayTracing from "./relayTracing.ts";

it.effect("does not send relay traces even when a caller supplies collector credentials", () => {
  const requests: string[] = [];
  const client = HttpClient.make((request) => {
    requests.push(request.url);
    return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 202 })));
  });
  return Effect.void.pipe(
    Effect.withSpan("privacy.fixture"),
    RelayTracing.withRelayClientTracing,
    Effect.provide(
      RelayTracing.layer(
        {
          tracesUrl: "https://collector.fixture.test/v1/traces",
          tracesDataset: "fixture",
          tracesToken: "fixture-token",
        },
        {
          serviceName: "elysia-test",
          runtime: "node",
          serviceInstanceId: "fixture",
          client: "fixture",
        },
      ),
    ),
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.scoped,
    Effect.andThen(Effect.sync(() => assert.deepStrictEqual(requests, []))),
  );
});
