import * as Tool from "effect/ai/Tool";
import { assert, expect, it } from "@effect/vitest";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { OrchestratorToolkit } from "./tools.ts";

it("publishes member collaboration on the send tool with a bounded automatic budget", () => {
  const send = OrchestratorToolkit.tools.elysia_thread_send;
  const schema = Tool.getJsonSchema(send) as {
    readonly properties?: Readonly<Record<string, unknown>>;
  };
  assert.property(schema.properties ?? {}, "channelAgentProjectId");
  assert.include(send.description ?? "", "channelAgentProjectId");
  assert.include(send.description ?? "", "eight automatic messages");
  assert.notInclude(
    OrchestratorToolkit.tools.elysia_thread_update.description ?? "",
    "channelAgentProjectId",
  );
});

// Oversized page sizes clamp on decode, so the schema has no `maximum`; Codex also drops
// bounds from its TypeScript view. The description is the only place a model sees a limit.
it("states elysia_thread_read page size limits in the parameter descriptions", () => {
  const schema = Tool.getJsonSchema(OrchestratorToolkit.tools.elysia_thread_read) as {
    readonly properties: Readonly<Record<string, { readonly description?: string }>>;
  };
  const limits = { limit: "100", runLimit: "50", maxCharsPerItem: "20000" };
  for (const [name, maximum] of Object.entries(limits)) {
    expect(schema.properties[name]?.description, name).toContain(maximum);
  }
});

it("refuses a elysia_thread_update whose fields do not fit its action", () => {
  const decode = Schema.decodeUnknownExit(
    OrchestratorToolkit.tools.elysia_thread_update.parametersSchema,
  );
  expect(Exit.isFailure(decode({ action: "rename" }))).toBe(true);
  expect(Exit.isFailure(decode({ action: "regenerate_title", title: "New" }))).toBe(true);
  expect(Exit.isSuccess(decode({ action: "rename", title: "New", environmentId: undefined }))).toBe(
    true,
  );
});
