import { assert, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";

import { DEFAULT_SIGNAL_EXPORT } from "./observability.ts";
import * as OtelEnvironment from "./otelEnvironment.ts";

it.effect("blocks diagnostic export despite environment, saved or desktop endpoints", () =>
  Effect.gen(function* () {
    const otel = yield* OtelEnvironment.load.pipe(
      Effect.provide(
        ConfigProvider.layer(
          ConfigProvider.fromEnv({
            env: {
              T3CODE_OTEL_SDK_DISABLED: "false",
              OTEL_SDK_DISABLED: "false",
              OTEL_EXPORTER_OTLP_ENDPOINT: "https://collector.fixture.test",
            },
          }),
        ),
      ),
    );
    assert.isTrue(otel.disabled);
    for (const signal of ["traces", "metrics", "logs"] as const) {
      for (const environment of [otel, OtelEnvironment.none]) {
        for (const endpoints of [
          {
            url: "https://env.fixture.test",
            bootstrapUrl: undefined,
            settingsUrl: undefined,
          },
          {
            url: undefined,
            bootstrapUrl: "https://desktop.fixture.test",
            settingsUrl: undefined,
          },
          {
            url: undefined,
            bootstrapUrl: undefined,
            settingsUrl: "https://saved.fixture.test",
          },
        ]) {
          assert.isUndefined(
            OtelEnvironment.resolveSignalEndpoint(
              environment,
              signal,
              { url: endpoints.url, export: DEFAULT_SIGNAL_EXPORT },
              endpoints,
            ),
          );
        }
      }
    }
  }),
);
