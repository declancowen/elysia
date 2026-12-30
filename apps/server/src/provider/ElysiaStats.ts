import {
  ElysiaStatsAmount,
  ElysiaStatsCount,
  ElysiaStatsPercent,
  type ElysiaStatsSnapshot,
  type ElysiaAccountUsageSnapshot,
} from "@elysiatools/contracts/elysiaStats";
import { isEnabledProviderDriver } from "@elysiatools/contracts/forkPolicy";
import { type ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type ServerProvider } from "@elysiatools/contracts/server";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { ProviderInstanceRegistry } from "./ProviderInstanceRegistry.ts";

export const readElysiaAccountUsage = Effect.fnUntraced(function* (
  providers: ReadonlyArray<ServerProvider>,
  instanceId?: ProviderInstanceId,
): Effect.fn.Return<ElysiaAccountUsageSnapshot, never, ProviderInstanceRegistry> {
  const provider = providers.find(
    (candidate) =>
      candidate.driver === "claudeAgent" &&
      isEnabledProviderDriver(candidate.driver) &&
      candidate.enabled &&
      candidate.installed &&
      candidate.auth.status === "authenticated" &&
      (instanceId === undefined || candidate.instanceId === instanceId),
  );
  if (!provider) return { status: "unavailable", reason: "not-connected" };
  const instances = yield* ProviderInstanceRegistry;
  const instance = yield* instances.getInstance(provider.instanceId);
  if (!instance?.enabled || instance.driverKind !== "claudeAgent" || !instance.elysiaAccountUsage)
    return { status: "unavailable", reason: "not-connected" };
  return yield* instance.elysiaAccountUsage;
});

const NativeTotals = Schema.Struct({
  requests: ElysiaStatsCount,
  tokens_saved: ElysiaStatsCount,
  compression_savings_usd: Schema.optional(ElysiaStatsAmount),
});
// /stats also contains request diagnostics. Decode only the CLI's documented savings totals.
const NativeStats = Schema.fromJsonString(
  Schema.Struct({
    display_session: Schema.Struct({
      ...NativeTotals.fields,
      savings_percent: ElysiaStatsPercent,
    }),
    persistent_savings: Schema.optional(Schema.Struct({ lifetime: Schema.optional(NativeTotals) })),
    litellm_available: Schema.optional(Schema.Boolean),
  }),
);
const NativePort = Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: 65535 }));
const isNativePort = Schema.is(NativePort);
const decodeNativeStats = Schema.decodeEffect(NativeStats);
class ElysiaStatsResponseLimitError extends Schema.TaggedError<ElysiaStatsResponseLimitError>()(
  "ElysiaStatsResponseLimitError",
  { limit: Schema.Number },
) {}

const isElysiaStatsResponseLimitError = Schema.is(ElysiaStatsResponseLimitError);

export const readElysiaStats = Effect.fnUntraced(function* (
  providers: ReadonlyArray<ServerProvider>,
  instanceId?: ProviderInstanceId,
): Effect.fn.Return<ElysiaStatsSnapshot, never, HttpClient.HttpClient> {
  const provider = providers.find(
    (candidate) =>
      candidate.driver === "claudeAgent" &&
      isEnabledProviderDriver(candidate.driver) &&
      candidate.enabled &&
      candidate.installed &&
      candidate.auth.status === "authenticated" &&
      (instanceId === undefined || candidate.instanceId === instanceId),
  );
  if (!provider) return { status: "unavailable", reason: "not-connected" };
  const compression = provider.elysiaCompression;
  if (!compression?.enabled) return { status: "unavailable", reason: "compression-disabled" };
  if (!isNativePort(compression.port))
    return { status: "unavailable", reason: "proxy-unavailable" };

  const client = yield* HttpClient.HttpClient;
  return yield* client.get(`http://127.0.0.1:${compression.port}/stats`).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap((response) => response.text),
    Effect.filterOrFail(
      (text) => text.length <= 8 * 1024 * 1024,
      () => new ElysiaStatsResponseLimitError({ limit: 8 * 1024 * 1024 }),
    ),
    Effect.flatMap(decodeNativeStats),
    Effect.map((native): ElysiaStatsSnapshot => {
      const totals = (value: typeof NativeTotals.Type) => ({
        requests: value.requests,
        tokensSaved: value.tokens_saved,
        savingsUsd:
          native.litellm_available === false ? null : (value.compression_savings_usd ?? null),
      });
      const lifetime = native.persistent_savings?.lifetime;
      return {
        status: "available",
        session: {
          ...totals(native.display_session),
          savingsPercent: native.display_session.savings_percent,
        },
        lifetime: lifetime ? totals(lifetime) : null,
      };
    }),
    // A dashboard read never forwards credentials or follows redirects away from the native proxy.
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error", credentials: "omit" }),
    Effect.timeout("3 seconds"),
    Effect.catch((error) =>
      Effect.succeed({
        status: "unavailable" as const,
        reason:
          Schema.isSchemaError(error) || isElysiaStatsResponseLimitError(error)
            ? ("invalid-data" as const)
            : ("proxy-unavailable" as const),
      }),
    ),
    Effect.withTracerEnabled(false),
  );
});
