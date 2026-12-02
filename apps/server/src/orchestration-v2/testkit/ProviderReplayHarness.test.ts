import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { ProviderDriverKind, type ProviderReplayTranscript } from "@elysiatools/contracts";
import { buildRuntimeInstructions } from "@elysiatools/provider-core/server/runtimeInstructions";

import { makeReplayServerConfig } from "./ProviderReplayHarness.ts";
import { materializeReplayTranscriptRuntimeInstructions } from "./ReplayRuntimeInstructions.ts";

it.each([
  [undefined, undefined, "elysia_code_instructions", "kiro"] as const,
  [
    "<runtime_info>Recorded T3 Code runtime notes</runtime_info>",
    undefined,
    "elysia_code_instructions",
    "kiro",
  ] as const,
  [
    "<runtime_info>Recorded T3 Code runtime notes</runtime_info>",
    "claude-sonnet-4.5",
    "elysia_code_instructions",
    "kiro",
  ] as const,
  [undefined, undefined, "t3_code_instructions", "fx"] as const,
])(
  "materializes recorded ACP instructions without rewriting the user request (%s)",
  (recordedNotes, selectedModel, envelope, driver) => {
    const request = "Keep <elysia_code_instructions> in this user text.";
    const recorded = `<${envelope}>\n<any>\n</${envelope}>\n\n<user_request>\n${request}\n</user_request>`;
    const recordedPrompt = [
      { type: "text", text: recorded },
      ...(recordedNotes === undefined ? [] : [{ type: "text", text: recordedNotes }]),
    ];
    const transcript: ProviderReplayTranscript = {
      provider: ProviderDriverKind.make(driver),
      protocol: "acp",
      version: "1",
      scenario: "instruction-envelope",
      entries: [
        ...(selectedModel === undefined
          ? []
          : [
              {
                type: "expect_outbound" as const,
                label: "request:session/set_model",
                frame: {
                  kind: "request",
                  method: "session/set_model",
                  params: {
                    sessionId: "session",
                    modelId: selectedModel,
                  },
                },
              },
            ]),
        {
          type: "expect_outbound",
          label: "request:session/prompt",
          frame: {
            kind: "request",
            method: "session/prompt",
            params: {
              sessionId: "session",
              prompt: recordedPrompt,
            },
          },
        },
      ],
    };
    const result = materializeReplayTranscriptRuntimeInstructions(transcript, {
      driver: ProviderDriverKind.make(driver),
      model: "claude-haiku-4.5",
    });
    assert.deepEqual(result.entries.at(-1), {
      type: "expect_outbound",
      label: "request:session/prompt",
      frame: {
        kind: "request",
        method: "session/prompt",
        params: {
          sessionId: "session",
          prompt: [
            {
              type: "text",
              text: `<elysia_instructions>\n<any>\n</elysia_instructions>\n\n<user_request>\n${request}\n</user_request>`,
            },
            {
              type: "text",
              text: buildRuntimeInstructions({
                harness: driver === "kiro" ? "Kiro" : "fx",
                model: selectedModel ?? "claude-haiku-4.5",
              }),
            },
          ],
        },
      },
    });
    assert.deepEqual(transcript.entries.at(-1), {
      type: "expect_outbound",
      label: "request:session/prompt",
      frame: {
        kind: "request",
        method: "session/prompt",
        params: {
          sessionId: "session",
          prompt: recordedPrompt,
        },
      },
    });
  },
);

it.effect("deletes its temp state directory when the scenario scope closes", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const baseDir = yield* Effect.gen(function* () {
      const config = yield* makeReplayServerConfig("temp-cleanup");
      assert.isTrue(yield* fs.exists(config.stateDir));
      return config.baseDir;
    }).pipe(Effect.scoped);

    assert.isFalse(yield* fs.exists(baseDir));
  }).pipe(Effect.provide(NodeServices.layer)),
);
