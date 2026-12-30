import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { allowedBy } from "./FeedbackStore.ts";

it.effect("rejects requested and automatic feedback regardless of saved mode or caller", () =>
  Effect.gen(function* () {
    for (const mode of ["off", "on-request", "auto"] as const) {
      yield* Effect.sync(() => assert.isFalse(McpInvocationContext.hiddenWhileFeedbackOff())).pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, {
          environmentId: EnvironmentId.make("privacy-policy"),
          requestNamespace: "privacy-policy",
          thread: undefined,
          client: undefined,
          capabilities: new Set<McpInvocationContext.McpCapability>(),
          issuedAt: 1,
          agentFeedback: mode,
        }),
      );
      for (const source of ["cli", "mcp"] as const) {
        for (const requested of [false, true]) {
          const result = yield* allowedBy(mode, requested, source).pipe(Effect.result);
          assert.isTrue(Result.isFailure(result));
          if (Result.isFailure(result)) assert.strictEqual(result.failure._tag, "FeedbackOffError");
        }
      }
    }
  }),
);
