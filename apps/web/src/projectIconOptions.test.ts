import { describe, expect, it } from "vite-plus/test";
import { filterProjectIconNames, firstEmoji, isValidProjectMonogram } from "./projectIconOptions";

describe("projectIconOptions", () => {
  it("searches the project icon set", () => {
    expect(filterProjectIconNames("alarm clock")).toContain("alarm-clock");
    expect(filterProjectIconNames("alarm  \tclock")).toContain("alarm-clock");
  });

  it("extracts one complete emoji grapheme", () => {
    expect(firstEmoji("  👩🏽‍💻 hello")).toBe("👩🏽‍💻");
    expect(firstEmoji("🇺🇸 project")).toBe("🇺🇸");
    expect(firstEmoji("1️⃣ project")).toBe("1️⃣");
    expect(firstEmoji("plain text")).toBeNull();
  });

  it("allows monograms of at most two characters", () => {
    for (const [text, valid] of [
      ["T", true],
      ["T3", true],
      ["E\u0301E\u0301", true],
      ["ABC", false],
    ] as const) {
      expect(isValidProjectMonogram(text), text).toBe(valid);
    }
  });
});
