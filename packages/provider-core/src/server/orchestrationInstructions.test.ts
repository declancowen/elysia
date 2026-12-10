import { assert, describe, it } from "@effect/vitest";

import {
  ELYSIA_BROWSER_TOOL_INSTRUCTIONS,
  ELYSIA_DEVICE_TOOL_INSTRUCTIONS,
  ELYSIA_ORCHESTRATION_INSTRUCTIONS,
  elysiaAcpPromptWithInstructions,
  elysiaOrchestrationPrompt,
  elysiaOrchestrationSystemPrompt,
} from "./orchestrationInstructions.ts";

describe("Elysia device instructions", () => {
  it.each([
    ["device", "## Elysia devices"],
    ["browser", "## Elysia browser"],
  ] as const)(
    "reach OpenCode and Cursor only when the session holds %s access",
    (tool, heading) => {
      const prompt = (input: {
        readonly granted: boolean;
        readonly orchestrationDelivered: boolean;
        readonly delivered: boolean;
      }) =>
        elysiaOrchestrationPrompt({
          prompt: "Check the login screen.",
          hasElysiaMcp: true,
          hasDeviceTools: tool === "device" && input.granted,
          hasBrowserTools: tool === "browser" && input.granted,
          orchestrationDelivered: input.orchestrationDelivered,
          deviceInstructionsDelivered: tool === "device" && input.delivered,
          browserInstructionsDelivered: tool === "browser" && input.delivered,
        });
      const block =
        tool === "device"
          ? ELYSIA_DEVICE_TOOL_INSTRUCTIONS
          : ELYSIA_BROWSER_TOOL_INSTRUCTIONS.trim();
      assert.include(
        elysiaOrchestrationSystemPrompt(true, tool === "device", tool === "browser"),
        block,
      );
      assert.notInclude(elysiaOrchestrationSystemPrompt(true, false, false), heading);
      assert.isUndefined(elysiaOrchestrationSystemPrompt(false, true, true));

      assert.include(
        prompt({ granted: true, orchestrationDelivered: false, delivered: false }),
        block,
      );
      assert.notInclude(
        prompt({ granted: false, orchestrationDelivered: false, delivered: false }),
        heading,
      );

      const late = prompt({ granted: true, orchestrationDelivered: true, delivered: false });
      assert.include(late, block);
      assert.notInclude(late, ELYSIA_ORCHESTRATION_INSTRUCTIONS.trim());
      assert.equal(
        prompt({ granted: true, orchestrationDelivered: true, delivered: true }),
        "Check the login screen.",
      );
    },
  );

  it("send a provider's own guidance to a conversation that already had the rest", () => {
    const providerRun = (providerInstructionsDelivered: boolean) =>
      elysiaOrchestrationPrompt({
        prompt: "Check the login screen.",
        hasElysiaMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
        orchestrationDelivered: true,
        deviceInstructionsDelivered: false,
        browserInstructionsDelivered: false,
        providerInstructions: "Mark awaited shells.",
        providerInstructionsDelivered,
      });
    assert.include(providerRun(false), "Mark awaited shells.");
    assert.notInclude(providerRun(false), ELYSIA_ORCHESTRATION_INSTRUCTIONS.trim());
    assert.equal(providerRun(true), "Check the login screen.");
  });

  it("reach ACP agents again when device access changes mid-thread", () => {
    const state = {
      interactionMode: "default",
      hasElysiaMcp: true,
      hasDeviceTools: false,
      hasBrowserTools: false,
    } as const;
    const withDevices = elysiaAcpPromptWithInstructions({
      prompt: "Check the login screen.",
      state: { ...state, hasDeviceTools: true },
      previousState: state,
    });
    for (const hasBrowserTools of [false, true]) {
      const next = { ...state, hasBrowserTools };
      const text = elysiaAcpPromptWithInstructions({
        prompt: "Hi.",
        state: next,
        previousState: state,
      });
      assert.equal(text.includes("## Elysia browser"), hasBrowserTools);
      assert.equal(
        elysiaAcpPromptWithInstructions({ prompt: "Again.", state: next, previousState: next }),
        "Again.",
      );
      assert.notInclude(
        elysiaAcpPromptWithInstructions({
          prompt: "No browser.",
          state,
          previousState: { ...state, hasBrowserTools: true },
        }),
        "## Elysia browser",
      );
    }
    assert.include(withDevices, ELYSIA_DEVICE_TOOL_INSTRUCTIONS);
    assert.equal(
      elysiaAcpPromptWithInstructions({ prompt: "Again.", state, previousState: state }),
      "Again.",
    );
    assert.notInclude(
      elysiaAcpPromptWithInstructions({ prompt: "Hi.", state }),
      "## Elysia devices",
    );
    const withProxy = elysiaAcpPromptWithInstructions({
      prompt: "Render a chart.",
      state: { ...state, toolExposure: "deferred-proxy" },
    });
    assert.include(withProxy, "including `delegate_task`");
    assert.include(withProxy, "tool_call({ name, arguments })");
    assert.notInclude(elysiaAcpPromptWithInstructions({ prompt: "Hi.", state }), "tool_call(");
  });
});

it("uses the exact environment keys supplied to the ACP bridge", () => {
  const prompt = elysiaAcpPromptWithInstructions({
    prompt: "Work",
    state: {
      interactionMode: "default",
      hasElysiaMcp: true,
      hasDeviceTools: false,
      hasBrowserTools: false,
    },
  });
  assert.include(prompt, "$ELYSIA_ACP_MCP_NODE");
  assert.include(prompt, "$ELYSIA_ACP_MCP_ENTRYPOINT");
  assert.notInclude(prompt, "Elysia_ACP_MCP_");
});
