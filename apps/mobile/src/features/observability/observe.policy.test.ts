import { expect, it, vi } from "vite-plus/test";

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: { relay: { url: "https://relay.fixture.test" }, appVariant: "test" },
    },
  },
}));
vi.mock("expo-observe", () => ({
  Observe: { configure: vi.fn(), dispatchEvents: vi.fn(), reportError: vi.fn() },
}));

it("keeps crash dispatch off even with a relay and an explicit enable request", async () => {
  vi.stubGlobal("__DEV__", true);
  try {
    const { Observe } = await import("expo-observe");
    const reporting = await import("./observe");
    expect(reporting.crashReportingAvailable).toBe(false);
    await reporting.setCrashReportsEnabled(true);
    expect(Observe.dispatchEvents).not.toHaveBeenCalled();
    expect(Observe.configure).toHaveBeenCalled();
    for (const [configuration] of vi.mocked(Observe.configure).mock.calls) {
      expect(configuration?.dispatchingEnabled).toBe(false);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
