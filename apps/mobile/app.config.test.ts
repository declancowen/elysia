import { afterEach, expect, it, vi } from "vite-plus/test";
import eas from "./eas.json";
import mobilePackage from "./package.json";

const fixture = vi.hoisted(() => ({ env: {} as Record<string, string | undefined> }));
vi.mock("../../scripts/lib/public-config.ts", () => ({ loadRepoEnv: () => fixture.env }));

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadConfig(variant: string | undefined, env: Record<string, string> = {}) {
  vi.resetModules();
  fixture.env = { ...env, APP_VARIANT: variant };
  for (const [key, value] of Object.entries(fixture.env)) vi.stubEnv(key, value);
  return (await import("./app.config.ts")).default;
}

it.each(["prod", ""])("rejects APP_VARIANT=%j before selecting production IDs", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});

it.each([
  [undefined, "com.informa.elysia", "elysia"],
  ["development", "com.informa.elysia.dev", "elysia-dev"],
  ["preview", "com.informa.elysia.preview", "elysia-preview"],
  ["production", "com.informa.elysia", "elysia"],
])(
  "keeps Elysia's native identity isolated for APP_VARIANT=%j",
  async (value, identifier, scheme) => {
    const config = await loadConfig(value, {
      T3CODE_IOS_PERSONAL_TEAM: "1",
      T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID: "com.t3tools.t3code",
      T3CODE_ANDROID_GOOGLE_SERVICES_FILE: "upstream-google-services.json",
      T3CODE_MOBILE_UPDATES_ENABLED: "1",
      T3CODE_RELAY_URL: "https://relay.t3.codes",
      EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: "upstream-clerk-sentinel",
      EXPO_PUBLIC_CLERK_JWT_TEMPLATE: "upstream-jwt-sentinel",
      EXPO_PUBLIC_CLERK_GOOGLE_IOS_URL_SCHEME: "upstream-google-sentinel",
      EXPO_PUBLIC_OTLP_TRACES_TOKEN: "upstream-telemetry-sentinel",
    });
    expect(config.ios?.bundleIdentifier).toBe(identifier);
    expect(config.android?.package).toBe(identifier);
    expect(config.scheme).toBe(scheme);
    expect(config.slug).toBe("elysia");
    expect(config.owner).toBeUndefined();
    expect(config.ios?.appleTeamId).toBeUndefined();
    expect(config.ios?.associatedDomains ?? []).toEqual([]);
    expect(config.android?.intentFilters ?? []).toEqual([]);
    expect(config.android?.googleServicesFile).toBeUndefined();
    expect(config.updates?.enabled).toBe(false);
    expect(config.updates?.url).toBeUndefined();
    expect(config.extra?.eas?.projectId).toBeUndefined();
    expect(config.extra?.clerk).toEqual({ publishableKey: null, jwtTemplate: null });
    expect(config.extra?.relay.url).toBeNull();
    expect(config.extra?.observability.tracesToken).toBeNull();
    expect(
      config.plugins?.some(
        (plugin) => (typeof plugin === "string" ? plugin : plugin[0]) === "@clerk/expo",
      ),
    ).toBe(false);
    const metadata = JSON.stringify(config);
    for (const upstream of [
      "com.t3tools",
      "t3code",
      "app.t3.codes",
      "clerk.t3.codes",
      "pingdotgg",
      "d763fcb8-d37c-41ea-a773-b54a0ab4a454",
      "ARK85ZXQ4Z",
      "upstream-clerk-sentinel",
      "upstream-google-sentinel",
    ])
      expect(metadata).not.toContain(upstream);
  },
);

it("has no inherited cloud release destination or remote development environment", () => {
  expect(eas.cli.appVersionSource).toBe("local");
  expect("submit" in eas).toBe(false);
  expect(Object.values(eas.build).some((profile) => "channel" in profile)).toBe(false);
  const scripts = JSON.stringify(mobilePackage.scripts);
  expect(scripts).not.toContain("t3code");
  expect(scripts).not.toContain("eas env:exec");
  expect(JSON.stringify(eas)).not.toContain("6787819824");
});

it("uses an explicitly selected Elysia personal-team identifier for its extension and keychain groups", async () => {
  const config = await loadConfig("development", {
    ELYSIA_IOS_PERSONAL_TEAM: "1",
    ELYSIA_IOS_PERSONAL_TEAM_BUNDLE_ID: "com.example.elysia.personal",
  });
  expect(config.ios?.bundleIdentifier).toBe("com.example.elysia.personal");
  expect(config.ios?.entitlements?.["keychain-access-groups"]).toEqual([
    "$(AppIdentifierPrefix)com.example.elysia.personal",
  ]);
  for (const identifier of ["com.t3tools.t3code", "COM.T3TOOLS.T3CODE"]) {
    await expect(
      loadConfig("development", {
        ELYSIA_IOS_PERSONAL_TEAM: "1",
        ELYSIA_IOS_PERSONAL_TEAM_BUNDLE_ID: identifier,
      }),
    ).rejects.toThrow("ELYSIA_IOS_PERSONAL_TEAM_BUNDLE_ID");
  }
});
