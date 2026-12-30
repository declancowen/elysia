import { describe, expect, it } from "vite-plus/test";
import { getDefaultThemeColors, getStandardThemeColors, themeColorToHex } from "./themeColors.ts";

describe("Elysia theme defaults", () => {
  it.each([
    [
      "light",
      {
        canvas: "#ffffff",
        sidebar: "#fafbfc",
        sidebarRowActive: "#aae6ff",
        messageSurface: "#ddf3ff",
      },
    ],
    [
      "dark",
      {
        canvas: "#002244",
        sidebar: "#062d52",
        sidebarRowActive: "#00558c",
        messageSurface: "#10375c",
      },
    ],
  ] as const)(
    "preserves the saved %s palette in the shared color owner",
    (appearance, expected) => {
      for (const colors of [
        getStandardThemeColors(appearance),
        getDefaultThemeColors(appearance),
      ]) {
        for (const [role, value] of Object.entries(expected)) {
          expect(themeColorToHex(colors[role as keyof typeof expected])?.slice(0, 7)).toBe(value);
        }
      }
    },
  );
});
