import { describe, expect, it } from "vite-plus/test";

import { readDefaultMobileThemeVariables } from "./mobileTheme.test-support";
import {
  flattenThemeColor,
  getMobileThemeVariables,
  MOBILE_THEME_IDS,
  themeColorContrastRatio,
  themeColorWithAlpha,
  type MobileThemeVariables,
} from "./mobileTheme";
import { getMobileThemeRuntimeVariables } from "./mobileThemeVariables";

const selectionRoles = [
  "--color-thread-selected",
  "--color-thread-selected-foreground",
  "--color-thread-selected-foreground-muted",
] as const;
const cardTextRoles = [
  "--color-foreground-secondary",
  "--color-foreground-muted",
  "--color-placeholder",
  "--color-primary-text",
] as const;
const visibleSelection = Object.fromEntries(
  selectionRoles.map((role) => [role, expect.any(String)]),
);

function expectVisibleSelection(variables: MobileThemeVariables) {
  const drawer = flattenThemeColor(variables["--color-drawer"], variables["--color-screen"]);
  const selected = flattenThemeColor(variables["--color-thread-selected"], drawer);
  expect(themeColorContrastRatio(selected, drawer)).toBeGreaterThanOrEqual(1.2);
  for (const role of selectionRoles.slice(1)) {
    expect(themeColorContrastRatio(variables[role], selected)).toBeGreaterThanOrEqual(4.5);
  }
}

describe("mobile theme runtime variables", () => {
  it("matches the standard base palette to the generated stylesheet", () => {
    expect(getMobileThemeRuntimeVariables("elysia", "light", "web")).toEqual(
      readDefaultMobileThemeVariables("light"),
    );
    expect(getMobileThemeRuntimeVariables("elysia", "dark", "web")).toEqual(
      readDefaultMobileThemeVariables("dark"),
    );
  });

  it("uses the same shared palette source as generated custom themes", () => {
    expect(getMobileThemeRuntimeVariables("ocean", "light", "ios")).toEqual(
      getMobileThemeVariables("ocean", "light"),
    );
    expect(getMobileThemeRuntimeVariables("iris", "dark", "ios")).toEqual(
      getMobileThemeVariables("iris", "dark"),
    );
  });

  it.each(MOBILE_THEME_IDS)(
    "preserves the %s palette sidebar beneath an opaque Android frame",
    (themeId) => {
      for (const appearance of ["light", "dark"] as const) {
        const base = getMobileThemeVariables(
          themeId === "material-you" ? "elysia" : themeId,
          appearance,
        );
        const android = getMobileThemeRuntimeVariables(themeId, appearance, "android");
        expect(android).toEqual({
          ...base,
          ...visibleSelection,
          ...Object.fromEntries(cardTextRoles.map((role) => [role, expect.any(String)])),
          "--color-grouped-card": expect.any(String),
          "--color-header": themeColorWithAlpha(
            base[
              themeId === "elysia" || themeId === "material-you"
                ? "--color-row-hover"
                : "--color-drawer"
            ],
            1,
          ),
          "--color-header-foreground": base["--color-drawer-foreground"],
          "--color-drawer": base["--color-drawer"],
        });
        expect(android["--color-header"]).toMatch(/^rgba\(\d+, \d+, \d+, 1\)$/);
        expectVisibleSelection(android);
        const card = android["--color-grouped-card"];
        for (const role of cardTextRoles) {
          expect(themeColorContrastRatio(android[role], card)).toBeGreaterThanOrEqual(4.5);
        }
        if (appearance === "dark") {
          for (const surface of [android["--color-screen"], android["--color-header"]]) {
            expect(
              themeColorContrastRatio(card, flattenThemeColor(surface, android["--color-screen"])),
            ).toBeGreaterThanOrEqual(1.2);
          }
        } else {
          expect(card).toBe(base["--color-grouped-card"]);
        }
      }
    },
  );

  it.each(["elysia", "material-you"] as const)(
    "keeps the %s default Material frame distinct in both appearances",
    (themeId) => {
      for (const appearance of ["light", "dark"] as const) {
        const variables = getMobileThemeRuntimeVariables(themeId, appearance, "android");
        expect(variables["--color-header"]).toBe(
          appearance === "light" ? "rgba(221, 243, 255, 1)" : "rgba(16, 55, 92, 1)",
        );
        for (const pane of ["--color-screen", "--color-sheet-solid", "--color-drawer"] as const) {
          expect(variables["--color-header"]).not.toBe(themeColorWithAlpha(variables[pane], 1));
        }
      }
    },
  );

  it.each(["elysia", "material-you"] as const)(
    "adapts %s iPad chrome without reversing the dark desktop hierarchy",
    (themeId) => {
      for (const appearance of ["light", "dark"] as const) {
        const ios = getMobileThemeRuntimeVariables(themeId, appearance, "ios");
        const android = getMobileThemeRuntimeVariables(themeId, appearance, "android");
        if (appearance === "light") {
          expect(ios["--color-drawer"]).toBe(android["--color-header"]);
          expect(ios["--color-header"]).toBe(android["--color-header"]);
          expect(ios["--color-header-foreground"]).toBe(ios["--color-drawer-foreground"]);
        } else {
          expect(ios).toEqual({
            ...getMobileThemeVariables("elysia", appearance),
            ...visibleSelection,
          });
          expect(ios["--color-drawer"]).toBe(android["--color-drawer"]);
          expect(ios["--color-drawer"]).toBe("#062D52");
          expect(ios["--color-thread-canvas"]).toBe("#002244");
        }
        expectVisibleSelection(ios);
        expect(themeColorWithAlpha(ios["--color-thread-hover"], 1)).not.toBe(
          themeColorWithAlpha(ios["--color-drawer"], 1),
        );
        expect(themeColorWithAlpha(ios["--color-thread-hover"], 1)).not.toBe(
          themeColorWithAlpha(ios["--color-thread-selected"], 1),
        );
        for (const role of [
          "--color-screen",
          "--color-thread-canvas",
          "--color-card",
          "--color-composer-surface",
        ] as const) {
          expect(ios[role]).toBe(android[role]);
        }
      }
    },
  );
});
