import { getMobileUniwindThemeName } from "./mobileThemeRuntime";
import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

import {
  createMobileThemeRuntimeOperations,
  type MobileThemeRuntimeState,
} from "./mobileThemeRuntime";

const initialState: MobileThemeRuntimeState = {
  baseFontSize: 16,
  fontId: "dm-sans",
  monoFontId: "system",
  themeAppearance: "light",
  themeMode: "system",
};

describe("mobileThemeRuntime", () => {
  it("keeps the default palette on Uniwind's built-in appearance themes", () => {
    expect(getMobileUniwindThemeName("elysia", "light")).toBe("light");
    expect(getMobileUniwindThemeName("elysia", "dark")).toBe("dark");
  });

  it("maps custom palettes and appearances to registered themes", () => {
    expect(getMobileUniwindThemeName("midnight", "dark")).toBe("midnight-dark");
  });

  it("hydrates text variables and clears the native appearance override", () => {
    const operations = createMobileThemeRuntimeOperations(null, initialState);
    const variableOperations = operations.filter(
      (operation) => operation.kind === "update-text-variables",
    );

    expect(variableOperations).toHaveLength(18);
    expect(variableOperations.at(-1)?.themeName).toBe("paper-dark");
    expect(operations.at(-1)).toEqual({
      kind: "set-appearance-mode",
      appearance: "light",
      themeMode: "system",
    });
  });

  it("lets system appearance changes flow through the root ScopedTheme only", () => {
    const operations = createMobileThemeRuntimeOperations(initialState, {
      ...initialState,
      themeAppearance: "dark",
    });

    expect(operations).toEqual([]);
  });

  it("updates native appearance once when the selected mode changes", () => {
    const operations = createMobileThemeRuntimeOperations(initialState, {
      ...initialState,
      themeAppearance: "dark",
      themeMode: "dark",
    });

    expect(operations).toEqual([
      {
        kind: "set-appearance-mode",
        appearance: "dark",
        themeMode: "dark",
      },
    ]);
  });

  it("updates text variables for every theme without switching palettes", () => {
    const operations = createMobileThemeRuntimeOperations(initialState, {
      ...initialState,
      baseFontSize: 18,
    });

    expect(operations).toHaveLength(18);
    expect(operations.every((operation) => operation.kind === "update-text-variables")).toBe(true);
    expect(operations.at(-1)).toMatchObject({
      kind: "update-text-variables",
      themeName: "paper-dark",
    });
  });

  it("does no native work when persistence echoes an already-applied state", () => {
    expect(createMobileThemeRuntimeOperations(initialState, initialState)).toEqual([]);
  });

  it("swaps the font family variables when the font changes", () => {
    const operations = createMobileThemeRuntimeOperations(initialState, {
      ...initialState,
      fontId: "system",
    });

    expect(operations[0]).toMatchObject({
      kind: "update-text-variables",
      variables: { "--font-sans": "System", "--font-medium": "System", "--font-bold": "System" },
    });
  });

  it("swaps the mono family variable when the mono font changes", () => {
    const operations = createMobileThemeRuntimeOperations(initialState, {
      ...initialState,
      monoFontId: "meslo",
    });

    expect(operations[0]).toMatchObject({
      kind: "update-text-variables",
      variables: { "--font-mono": "MesloLGS-NF-Regular" },
    });
  });
});
