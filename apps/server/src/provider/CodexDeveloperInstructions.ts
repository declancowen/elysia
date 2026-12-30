import { type AgentFeedbackMode } from "@elysiatools/contracts/settings";
import { type V2AdditionalContextEntry } from "effect-codex-app-server/schema";
import { buildRuntimeInstructions } from "@elysiatools/provider-core/server/runtimeInstructions";
import {
  ELYSIA_BROWSER_TOOL_INSTRUCTIONS,
  ELYSIA_DEVICE_TOOL_INSTRUCTIONS,
  elysiaOrchestrationSections,
} from "@elysiatools/provider-core/server/orchestrationInstructions";
/** Codex silently truncates additionalContext values over 1,000 tokens, counted as UTF-8 bytes / 4. */
export const CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES = 4000;
export interface ElysiaToolAvailability {
  readonly browser: boolean;
  readonly device: boolean;
  readonly nativeSubagents?: boolean;
  readonly homeWidgets?: boolean;
}
const normalizeAvailability = (
  availability: boolean | ElysiaToolAvailability,
): ElysiaToolAvailability =>
  typeof availability === "boolean" ? { browser: availability, device: false } : availability;
/** Instructions for unavailable tools would steer the model away from its remaining automation. */
const toolInstructions = (tools: ElysiaToolAvailability): string =>
  [
    tools.browser ? ELYSIA_BROWSER_TOOL_INSTRUCTIONS : "",
    tools.device ? ELYSIA_DEVICE_TOOL_INSTRUCTIONS : "",
  ]
    .filter(Boolean)
    .join("\n\n");
export interface CodexRuntimeInfo {
  readonly agentFeedback?: AgentFeedbackMode;
  readonly model: string;
  readonly modelName?: string | undefined;
  readonly reasoningEffort?: string | undefined;
}
/** Keep this outside collaboration mode; model-catalog mode text overrides client developer_instructions. */
export function buildCodexAdditionalContext(
  runtime: CodexRuntimeInfo,
  toolsAvailable: boolean | ElysiaToolAvailability = true,
): Record<string, V2AdditionalContextEntry> {
  const availability = normalizeAvailability(toolsAvailable);
  const tools = toolInstructions(availability);
  // Split values to fit per-entry caps; number keys because Codex emits them in key order.
  return {
    ...Object.fromEntries(
      elysiaOrchestrationSections(availability.nativeSubagents, {
        themeRouting: true,
        widgetRouting: availability.homeWidgets === true,
      }).map((section, index) => [
        `elysia_orchestration_${String(index + 1).padStart(2, "0")}`,
        { kind: "application" as const, value: section },
      ]),
    ),
    elysia_runtime: {
      kind: "application",
      value: buildRuntimeInstructions({ harness: "Codex", ...runtime }),
    },
    ...(tools ? { elysia_tools: { kind: "application", value: tools } } : {}),
  };
}
