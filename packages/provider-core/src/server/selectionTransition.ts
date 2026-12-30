import type { ModelSelection } from "@elysiatools/contracts/modelSelection";
import type { OrchestrationV2ProviderCapabilities } from "@elysiatools/contracts/orchestrationV2";

export interface ProviderSelectionTransitionInput {
  readonly current: ModelSelection;
  readonly target: ModelSelection;
  readonly persistentAgent?: boolean | undefined;
  readonly sessionCapabilities: OrchestrationV2ProviderCapabilities | undefined;
}

export type ProviderSelectionTransitionPlan =
  | { readonly type: "apply_on_next_turn" }
  | { readonly type: "restart_session" }
  | { readonly type: "create_with_handoff" }
  | { readonly type: "reject"; readonly reason: string };

export function turnScopedSelectionTransition(): ProviderSelectionTransitionPlan {
  return { type: "apply_on_next_turn" };
}

export function acpSelectionTransition(
  input: ProviderSelectionTransitionInput,
): ProviderSelectionTransitionPlan {
  if (
    input.current.model !== input.target.model &&
    input.sessionCapabilities !== undefined &&
    !input.sessionCapabilities.sessions.supportsModelSwitchInSession
  ) {
    return {
      type: "reject",
      reason: "The active ACP session does not expose a model-switch capability.",
    };
  }
  return { type: "apply_on_next_turn" };
}
