import type {
  OrchestrationV2UserMessageInputIntent,
  OrchestrationV2RunStatus,
} from "@elysiatools/contracts";
import { resolveUserMessageIntentMarker } from "@elysiatools/client-runtime/user-message";
import { msg } from "gt-react-native";

import { m, type MessageResolver } from "../../i18n/messages";

export interface UserMessageIntentBadgePresentation {
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly tone: "queued" | "steer";
}

export function resolveUserMessageIntentBadge(
  intent: OrchestrationV2UserMessageInputIntent | undefined,
  runStatus?: OrchestrationV2RunStatus,
  unread = false,
  resolve: MessageResolver = m,
): UserMessageIntentBadgePresentation | null {
  const marker = resolveUserMessageIntentMarker(intent, runStatus);
  if (unread && (marker === "steer" || marker === "promoted_queued_to_steer")) {
    return {
      label: resolve(msg("Steer · waiting to be read")),
      tone: "steer",
      accessibilityLabel: resolve(
        msg("Steer waiting for the agent to read it after the running command finishes"),
      ),
    };
  }
  switch (marker) {
    case "queued_turn":
      return {
        label: resolve(msg("queued")),
        accessibilityLabel: resolve(msg("Queued behind the active turn")),
        tone: "queued",
      };
    case "steer":
      return {
        label: resolve(msg("steer", { $context: "badge, message sent into the running turn" })),
        accessibilityLabel: resolve(msg("Steered the active turn")),
        tone: "steer",
      };
    case "promoted_queued_to_steer":
      return {
        label: resolve(
          msg("queued → steer", { $context: "badge, queued message promoted to steer" }),
        ),
        accessibilityLabel: resolve(
          msg("Originally queued, then promoted to steer the active turn"),
        ),
        tone: "steer",
      };
    case null:
      return null;
  }
}
