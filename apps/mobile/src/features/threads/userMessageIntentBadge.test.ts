import { describe, expect, it } from "@effect/vitest";
import { mSource } from "gt-react-native";

import { resolveUserMessageIntentBadge } from "./userMessageIntentBadge";

describe("user message intent badge", () => {
  it("does not label turn-start or queued messages", () => {
    expect(resolveUserMessageIntentBadge(undefined, null)).toBeNull();
    expect(resolveUserMessageIntentBadge("turn_start", null)).toBeNull();
    expect(resolveUserMessageIntentBadge("queued_turn", null)).toBeNull();
  });

  it("labels messages waiting behind the active turn", () => {
    expect(resolveUserMessageIntentBadge("queued_turn", null, mSource, true)).toEqual({
      label: "queued",
      accessibilityLabel: "Queued behind the active turn",
      tone: "queued",
    });
    expect(resolveUserMessageIntentBadge("queued_turn", null, mSource, false)).toBeNull();
    expect(
      resolveUserMessageIntentBadge(
        "queued_turn",
        { isSteer: false, state: "failed" },
        mSource,
        true,
      ),
    ).toMatchObject({
      problemLabel: "Not sent",
      tone: "queued",
    });
  });

  it("labels messages that steer the active turn", () => {
    expect(
      resolveUserMessageIntentBadge("steer", { isSteer: true, state: "unread" }),
    ).toMatchObject({
      label: "Steer · waiting to be read",
      tone: "steer",
    });
    expect(resolveUserMessageIntentBadge("steer", { isSteer: true, state: "delivered" })).toEqual({
      label: "Steer",
      accessibilityLabel: "Steered the active turn",
      tone: "steer",
    });
    expect(
      resolveUserMessageIntentBadge("steer", { isSteer: true, state: "cancelled" }),
    ).toMatchObject({
      problemLabel: "Cancelled",
      tone: "steer",
    });
  });

  it("preserves the queued origin after promotion to steer", () => {
    expect(
      resolveUserMessageIntentBadge("promoted_queued_to_steer", {
        isSteer: true,
        state: "delivered",
      }),
    ).toEqual({
      label: "queued → steer",
      accessibilityLabel: "Originally queued, then promoted to steer the active turn",
      tone: "steer",
    });
  });
});
