import { assert, it } from "@effect/vitest";
import { ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import * as SecretResolver from "@elysiatools/secret-provider-core/server/SecretResolver";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerSettings from "../serverSettings.ts";
import * as TextGenerators from "./TextGenerators.ts";

it.effect(
  "blocks saved and unsaved standalone API models before reading keys or sending requests",
  () => {
    const requests: string[] = [];
    const client = HttpClient.make((request) => {
      requests.push(request.url);
      return Effect.succeed(
        HttpClientResponse.fromWeb(request, new Response(null, { status: 204 })),
      );
    });
    const id = ProviderInstanceId.make("api-fixture");
    const config = {
      kind: "anthropic",
      enabled: true,
      baseUrl: "https://api.fixture.test/v1",
      apiKey: "fixture",
    } as const;
    return Effect.gen(function* () {
      const generators = yield* TextGenerators.make;
      assert.isUndefined(yield* generators.runner(id));
      for (const input of [{ id }, { id, config, test: true }]) {
        const result = yield* generators.listModels(input).pipe(Effect.result);
        assert.isTrue(Result.isFailure(result));
        if (Result.isFailure(result)) assert.strictEqual(result.failure._tag, "TextGeneratorError");
      }
      assert.deepStrictEqual(requests, []);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          ServerSettings.layerTest({ textGenerators: { [id]: config } }),
          Layer.mock(SecretResolver.SecretResolver)({}),
          Layer.succeed(HttpClient.HttpClient, client),
        ),
      ),
    );
  },
);
