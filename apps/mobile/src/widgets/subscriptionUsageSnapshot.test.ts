import { mSource } from "gt-react-native";
import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@elysiatools/contracts/providerInstance";
import { type UsageLimitSourceSnapshot } from "@elysiatools/contracts/providerUsageLimits";
import {
  applyServerProviderCheckStamps,
  applyUsageLimitSourceCheckStamps,
  serverProviderCheckStamps,
  type ServerProvider,
  usageLimitSourceCheckStamps,
} from "@elysiatools/contracts/server";
import { UsageLimitSourceId } from "@elysiatools/contracts/usageLimitSourceId";
import { describe, expect, it } from "vite-plus/test";
import {
  buildSubscriptionUsageSnapshot,
  subscriptionUsageTimeline,
  type SubscriptionUsageSnapshot,
} from "./subscriptionUsageSnapshot";
import { DEFAULT_MOBILE_THEME_ID } from "../lib/mobileTheme";
import { getMobileThemeRuntimeVariables } from "../lib/mobileThemeVariables";
import { createWidgetTheme } from "./widgetTheme";

function contrastRatio(first: string, second: string) {
  const luminance = (color: string) => {
    if (!/^#[0-9a-f]{6}(?:ff)?$/i.test(color)) throw new Error(`Expected opaque hex: ${color}`);
    const linear = [1, 3, 5].map((offset) => {
      const channel = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
  };
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const checkedAt = "2026-09-05T12:00:00.000Z";
const now = Date.parse(checkedAt);
const window = {
  id: "session",
  kind: "session",
  label: "5 hours",
  usedPercent: 40,
  resetsAt: "2026-09-05T12:10:00.000Z",
} as const;
const limits = { checkedAt, windows: [window] };
const deepLink = "elysia-dev://settings/usage?tab=limits";
function provider(overrides: Partial<ServerProvider> = {}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make("codex"),
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated", email: "private@example.com" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: limits,
    ...overrides,
  };
}
function presentations(providers: readonly ServerProvider[] = [provider()]) {
  return new Map([
    [
      EnvironmentId.make("env"),
      { entry: { target: { label: "Remote" } }, serverConfig: { providers } },
    ],
  ]);
}

describe("subscription widget snapshots", () => {
  it("uses provider data and its observation time without exposing account emails", () => {
    const snapshot = buildSubscriptionUsageSnapshot(
      presentations([provider({ displayName: "private@example.com" })]),
      deepLink,
    );
    expect(snapshot.checkedAt).toBe(now);
    expect(snapshot.providers[0]).toMatchObject({
      name: "Codex",
      windows: [{ remaining: 60 }],
      expiresAt: now + 10 * 60_000,
    });
    expect(snapshot.url).toBe(deepLink);
    expect(JSON.stringify(snapshot)).not.toContain("private@example.com");
  });

  it("includes every limit for the scrollable Android widget", () => {
    const windows = Array.from({ length: 20 }, (_, index) => ({
      ...window,
      id: `${index}`,
      usedPercent: index * 5,
    }));
    const snapshot = buildSubscriptionUsageSnapshot(
      presentations([provider({ usageLimits: { checkedAt, windows } })]),
      deepLink,
      Infinity,
    );
    expect(snapshot.providers[0]?.windows.map((window) => window.remaining)).toEqual(
      Array.from({ length: 20 }, (_, index) => 5 + index * 5),
    );
  });
  it("marks unknown or distant reset times stale after fifteen minutes", () => {
    const snapshot = buildSubscriptionUsageSnapshot(
      presentations([
        provider({ usageLimits: { checkedAt, windows: [{ ...window, resetsAt: undefined }] } }),
      ]),
      deepLink,
    );
    expect(snapshot.providers[0]?.expiresAt).toBe(now + 15 * 60_000);
    expect(snapshot.providers[0]?.windows[0]?.reset).toBe("Reset time unavailable");
  });
  it("preserves the saved appearance through a reset without inventing a zero quota", () => {
    const light = getMobileThemeRuntimeVariables(DEFAULT_MOBILE_THEME_ID, "light", "ios");
    const dark = getMobileThemeRuntimeVariables(DEFAULT_MOBILE_THEME_ID, "dark", "ios");
    const snapshot: SubscriptionUsageSnapshot = JSON.parse(
      JSON.stringify({
        ...buildSubscriptionUsageSnapshot(presentations(), deepLink),
        theme: createWidgetTheme("dark", { light, dark }),
      }),
    );
    const timeline = subscriptionUsageTimeline(snapshot, now, mSource);
    expect(timeline.map((entry) => entry.date.getTime())).toEqual([now, now + 10 * 60_000]);
    expect(timeline[1]?.props.providers[0]?.windows).toEqual([]);
    expect(subscriptionUsageTimeline(snapshot, now + 60 * 60_000, mSource)).toHaveLength(1);
    for (const entry of timeline) {
      expect(JSON.parse(JSON.stringify(entry.props)).theme).toEqual({
        mode: "dark",
        light: expect.objectContaining({
          background: light["--color-card"],
          foreground: light["--color-foreground"],
        }),
        dark: expect.objectContaining({
          background: dark["--color-card"],
          foreground: dark["--color-foreground"],
        }),
      });
    }
  });
  it("keeps the default Android unfilled track distinguishable from the card", () => {
    const theme = createWidgetTheme("system", {
      light: getMobileThemeRuntimeVariables(DEFAULT_MOBILE_THEME_ID, "light", "android"),
      dark: getMobileThemeRuntimeVariables(DEFAULT_MOBILE_THEME_ID, "dark", "android"),
    });
    expect(contrastRatio(theme.dark.track, theme.dark.background)).toBeGreaterThanOrEqual(1.3);
    expect(contrastRatio(theme.light.track, theme.light.background)).toBeGreaterThanOrEqual(1.3);
  });
  it("expires providers independently without inventing a refill", () => {
    const snapshot = buildSubscriptionUsageSnapshot(
      presentations([
        provider(),
        provider({
          instanceId: ProviderInstanceId.make("claude"),
          driver: ProviderDriverKind.make("claudeAgent"),
          usageLimits: { checkedAt, windows: [{ ...window, resetsAt: undefined }] },
        }),
      ]),
      deepLink,
    );
    const timeline = subscriptionUsageTimeline(snapshot, now, mSource);
    expect(timeline.map((entry) => entry.date.getTime())).toEqual([
      now,
      now + 10 * 60_000,
      now + 15 * 60_000,
    ]);
    expect(timeline[1]?.props.providers[0]?.windows).toEqual([]);
    expect(timeline[1]?.props.providers[1]?.windows[0]?.remaining).toBe(60);
    expect(timeline[2]?.props.providers.every((provider) => provider.windows.length === 0)).toBe(
      true,
    );
  });
  it("marks a malformed check time immediately stale without storing null", () => {
    const snapshot = buildSubscriptionUsageSnapshot(
      presentations([provider({ usageLimits: { ...limits, checkedAt: "invalid" } })]),
      deepLink,
    );
    expect(snapshot.checkedAt).toBe(0);
    expect(snapshot.providers[0]).toMatchObject({ expiresAt: 0, windows: [] });
    expect(subscriptionUsageTimeline(snapshot, now, mSource)).toHaveLength(1);
    expect(JSON.stringify(snapshot)).not.toContain("null");
  });
  it("uses the freshest copy of an account across environments before pooling", () => {
    const input = presentations();
    input.set(EnvironmentId.make("other"), {
      entry: { target: { label: "Other" } },
      serverConfig: {
        providers: [
          provider({
            usageLimits: {
              checkedAt: new Date(now + 60_000).toISOString(),
              windows: [{ ...window, usedPercent: 80 }],
            },
          }),
        ],
      },
    });
    const snapshot = buildSubscriptionUsageSnapshot(input, deepLink);
    expect(snapshot.providers[0]?.detail).toBe("Subscription remaining");
    expect(snapshot.providers[0]?.windows[0]?.remaining).toBe(20);
  });
  it("extends widget expiry after unchanged polls via check-stamp deltas without resending catalogs", () => {
    const farReset = "2026-09-05T18:00:00.000Z";
    const models = Array.from({ length: 20 }, (_, index) => ({
      slug: `model-${index}`,
      name: `Model ${index}`,
      isCustom: false,
      capabilities: null,
    }));
    const initialProvider = provider({
      models,
      usageLimits: { checkedAt, windows: [{ ...window, resetsAt: farReset }] },
    });
    const initialHub: UsageLimitSourceSnapshot = {
      id: UsageLimitSourceId.make("hub"),
      kind: "cliproxy",
      label: "Team Hub",
      checkedAt,
      accounts: [
        {
          id: "claude-acc",
          driver: ProviderDriverKind.make("claudeAgent"),
          email: "claude@example.com",
          models: ["claude-sonnet"],
          usageLimits: { checkedAt, windows: [{ ...window, resetsAt: farReset }] },
        },
      ],
    };

    const makePresentations = (
      providers: ReadonlyArray<ServerProvider>,
      usageLimitSources: ReadonlyArray<UsageLimitSourceSnapshot>,
    ) =>
      new Map([
        [
          EnvironmentId.make("env"),
          {
            entry: { target: { label: "Remote" } },
            serverConfig: { providers, usageLimitSources },
          },
        ],
      ]);

    const before = buildSubscriptionUsageSnapshot(
      makePresentations([initialProvider], [initialHub]),
      deepLink,
    );
    expect(before.checkedAt).toBe(now);
    expect(before.providers.map((entry) => entry.expiresAt)).toEqual([
      now + 15 * 60_000,
      now + 15 * 60_000,
    ]);

    const tenMinutesLater = "2026-09-05T12:10:00.000Z";
    const tenMinutesLaterMs = Date.parse(tenMinutesLater);
    const providerStamps = serverProviderCheckStamps(
      [initialProvider],
      [
        {
          ...initialProvider,
          checkedAt: tenMinutesLater,
          usageLimits: { ...initialProvider.usageLimits!, checkedAt: tenMinutesLater },
        },
      ],
    );
    const sourceStamps = usageLimitSourceCheckStamps(
      [initialHub],
      [
        {
          ...initialHub,
          checkedAt: tenMinutesLater,
          accounts: [
            {
              ...initialHub.accounts[0]!,
              usageLimits: { ...initialHub.accounts[0]!.usageLimits, checkedAt: tenMinutesLater },
            },
          ],
        },
      ],
    );

    const updatedProviders = applyServerProviderCheckStamps([initialProvider], providerStamps);
    const updatedSources = applyUsageLimitSourceCheckStamps([initialHub], sourceStamps);
    expect(updatedProviders[0]?.models).toBe(models);
    expect(updatedSources[0]?.accounts[0]?.models).toBe(initialHub.accounts[0]?.models);

    const after = buildSubscriptionUsageSnapshot(
      makePresentations(updatedProviders, updatedSources),
      deepLink,
    );
    expect(after.checkedAt).toBe(tenMinutesLaterMs);
    expect(after.providers.map((entry) => entry.expiresAt)).toEqual([
      tenMinutesLaterMs + 15 * 60_000,
      tenMinutesLaterMs + 15 * 60_000,
    ]);
  });
});
