import { describe, expect, it } from "@effect/vitest";

import { resolveUserMessageIntentBadge } from "./userMessageIntentBadge";

describe("user message intent badge", () => {
  it("does not label turn-start or queued messages", () => {
    expect(resolveUserMessageIntentBadge(undefined)).toBeNull();
    expect(resolveUserMessageIntentBadge("turn_start")).toBeNull();
    expect(resolveUserMessageIntentBadge("queued_turn")).toBeNull();
  });

  it("labels messages waiting behind the active turn", () => {
    expect(resolveUserMessageIntentBadge("queued_turn", "queued")).toEqual({
      label: "queued",
      accessibilityLabel: "Queued behind the active turn",
      tone: "queued",
    });
    expect(resolveUserMessageIntentBadge("queued_turn", "running")).toBeNull();
    expect(resolveUserMessageIntentBadge("queued_turn", "completed")).toBeNull();
    expect(resolveUserMessageIntentBadge("queued_turn")).toBeNull();
  });

  it("labels messages that steer the active turn", () => {
    expect(resolveUserMessageIntentBadge("steer", "running", true)).toMatchObject({
      label: "Steer · waiting to be read",
      tone: "steer",
    });
    expect(resolveUserMessageIntentBadge("steer")).toEqual({
      label: "steer",
      accessibilityLabel: "Steered the active turn",
      tone: "steer",
    });
  });

  it("preserves the queued origin after promotion to steer", () => {
    expect(resolveUserMessageIntentBadge("promoted_queued_to_steer")).toEqual({
      label: "queued → steer",
      accessibilityLabel: "Originally queued, then promoted to steer the active turn",
      tone: "steer",
    });
  });
});
