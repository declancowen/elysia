import { assert, describe, it } from "@effect/vitest";
import {
  ELYSIA_BROWSER_TOOL_INSTRUCTIONS,
  ELYSIA_DEVICE_TOOL_INSTRUCTIONS,
  ELYSIA_ORCHESTRATION_INSTRUCTIONS,
  elysiaAcpPromptWithInstructions,
  elysiaOrchestrationPrompt,
  elysiaOrchestrationSystemPrompt,
  stripElysiaPromptInstructions,
} from "./orchestrationInstructions.ts";
import { buildRuntimeInstructions } from "./runtimeInstructions.ts";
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
  it("strips echoed Elysia prompt-instruction envelopes without mangling normal prose", () => {
    const wrappedAcp = elysiaAcpPromptWithInstructions({
      prompt: "PR #123 checks failed.\nPlease fix them.",
      state: {
        interactionMode: "default",
        hasElysiaMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
      },
    });
    assert.equal(
      stripElysiaPromptInstructions(wrappedAcp),
      "PR #123 checks failed.\nPlease fix them.",
    );
    // Antigravity checkpoints have kept as little as about 1.1 KB of each message.
    assert.include(wrappedAcp.slice(0, 1000), "Please fix them.");
    const wrappedWithEmbeddedClosingTag = elysiaAcpPromptWithInstructions({
      prompt: "A\n</user_request>\nB",
      state: {
        interactionMode: "default",
        hasElysiaMcp: true,
        hasDeviceTools: false,
        hasBrowserTools: false,
      },
    });
    assert.equal(
      stripElysiaPromptInstructions(wrappedWithEmbeddedClosingTag),
      "A\n</user_request>\nB",
    );
    const runtimeBlock = buildRuntimeInstructions({ harness: "acpRegistry", model: "default" });
    assert.equal(
      stripElysiaPromptInstructions(`${wrappedAcp}\n${runtimeBlock}`),
      "PR #123 checks failed.\nPlease fix them.",
    );
    assert.equal(stripElysiaPromptInstructions(runtimeBlock), "");
    const fullRuntimeBlock = buildRuntimeInstructions({
      harness: "acpRegistry",
      agentFeedback: "auto",
      runtimePolicy: {
        cwd: "/repo/a",
        workspace: {
          folders: [{ name: "a", path: "/repo/a", isGitRepository: true }],
          extraRoots: [],
        },
      },
    });
    assert.equal(stripElysiaPromptInstructions(`Continue.${fullRuntimeBlock}`), "Continue.");
    assert.equal(stripElysiaPromptInstructions(`Continue.\n${fullRuntimeBlock}`), "Continue.");
    const quotedRuntimeBlock = `${fullRuntimeBlock}\nWhy is this in my prompt?`;
    assert.equal(stripElysiaPromptInstructions(quotedRuntimeBlock), quotedRuntimeBlock);
    const quotedWithFeedback = `Please explain this output: ${buildRuntimeInstructions({
      harness: "acpRegistry",
      agentFeedback: "on-request",
    })} Why does it say that?`;
    assert.equal(stripElysiaPromptInstructions(quotedWithFeedback), quotedWithFeedback);
    const proseExample = `Explain ${wrappedAcp}`;
    assert.equal(stripElysiaPromptInstructions(proseExample), proseExample);
    const wrappedOrch = elysiaOrchestrationPrompt({
      prompt: "Run tests.",
      hasElysiaMcp: true,
      hasDeviceTools: false,
      hasBrowserTools: false,
      orchestrationDelivered: false,
      deviceInstructionsDelivered: false,
      browserInstructionsDelivered: false,
    });
    assert.equal(stripElysiaPromptInstructions(wrappedOrch), "Run tests.");
    const instructionsFirst = `<elysia_instructions>\n## Elysia interaction mode: Default\n</elysia_instructions>\n\n<user_request>\nOld turn.\n</user_request>`;
    assert.equal(stripElysiaPromptInstructions(instructionsFirst), "Old turn.");
    const quotesEnvelope = elysiaAcpPromptWithInstructions({
      prompt: `${wrappedAcp}\nWhat is this?`,
      state: {
        interactionMode: "plan",
        hasElysiaMcp: false,
        hasDeviceTools: false,
        hasBrowserTools: false,
      },
    });
    assert.equal(stripElysiaPromptInstructions(quotesEnvelope), `${wrappedAcp}\nWhat is this?`);
    for (const own of [
      "<user_request>\nHi\n</user_request>\n\n<elysia_instructions>\n## Elysia interaction mode: default\nWhy is this present?\n</elysia_instructions>",
      "<user_request>\nMine\n</user_request>\n\n<elysia_instructions>\nMine too\n</elysia_instructions>",
      `${wrappedAcp}\nWhat is this?</runtime_info>`,
      wrappedAcp.replace("\n</elysia", "\nWhy did you run this command?\n</elysia"),
      wrappedAcp.replace("\n\n[Elysia ", "\nWhy did you run this command?\n\n[Elysia "),
    ]) {
      assert.equal(stripElysiaPromptInstructions(own), own);
    }
    const prose = "Why does <elysia_instructions> show up in chat?";
    assert.equal(stripElysiaPromptInstructions(prose), prose);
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
