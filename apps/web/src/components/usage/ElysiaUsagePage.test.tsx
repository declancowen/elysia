import { RegistryContext } from "@effect/atom-react";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act } from "../../../test/act";
import { GTProvider, initializeGT } from "gt-react";
import { create, type ReactTestRenderer, type ReactTestInstance } from "react-test-renderer";
import { USAGE_CONTRACT_VERSION, UsageDay, type UsageSummary } from "@elysiatools/contracts/usage";
import {
  type ElysiaAccountUsageSnapshot,
  type ElysiaStatsSnapshot,
} from "@elysiatools/contracts/elysiaStats";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { ElysiaUsagePage } from "./ElysiaUsagePage";

const state = vi.hoisted(() => ({
  load: vi.fn<() => Promise<ElysiaStatsSnapshot>>(),
  account: vi.fn<() => Promise<ElysiaAccountUsageSnapshot>>(),
  usage: vi.fn<() => Promise<UsageSummary>>(),
}));

vi.mock("../../state/server", async () => {
  const { Atom } = await import("effect/reactivity");
  const Effect = await import("effect/Effect");
  const query = Atom.make(Effect.promise(() => state.load()));
  const usage = Atom.make(Effect.promise(() => state.usage()));
  const account = Atom.make(Effect.promise(() => state.account()));
  return {
    primaryServerProvidersAtom: Atom.make([
      { instanceId: "claudeAgent", driver: "claudeAgent", enabled: true },
    ]),
    serverEnvironment: {
      elysiaStats: () => query,
      usageSummary: () => usage,
      elysiaAccountUsage: () => account,
    },
  };
});
vi.mock("../../state/environments", () => ({ usePrimaryEnvironmentId: () => "local" }));
vi.mock("../../env", () => ({ isElectron: false }));
vi.mock("../../hooks/useNavigateBack", () => ({ useEscapeToGoBack: () => undefined }));
vi.mock("@tanstack/react-router", () => ({ Link: "a" }));
vi.mock("../Icons", () => ({ ElysiaIcon: () => null }));
vi.mock("../ui/button", () => ({ Button: "button" }));
vi.mock("../ui/sidebar", () => ({ SidebarInset: "div" }));
vi.mock("../WorkspacePageContainer", () => ({ WorkspacePageContainer: "main" }));
vi.mock("../WorkspaceSurfaceHeader", () => ({
  WorkspaceSurfaceHeader: ({ title, actions }: { title: string; actions: React.ReactNode }) => (
    <header>
      {title}
      {actions}
    </header>
  ),
}));

vi.mock("./UsageProviderChart", () => ({
  UsageProviderChart: ({ metric }: { metric: "cost" | "tokens" }) => (
    <div data-usage-chart={metric} />
  ),
}));
vi.mock("../ui/toggle-group", () => ({
  ToggleGroup: "toggle-group",
  ToggleGroupItem: "toggle-item",
}));
vi.mock("../ui/select", () => ({
  Select: "select-root",
  SelectTrigger: "select-trigger",
  SelectPopup: "select-popup",
  SelectGroup: "select-group",
  SelectItem: "select-item",
}));
vi.mock("../ui/tooltip", () => ({
  Tooltip: "tooltip",
  TooltipTrigger: ({ render }: { render: React.ReactNode }) => render,
  TooltipPopup: "tooltip-popup",
}));
vi.mock("../ui/input", () => ({ Input: "input" }));

let renderer: ReactTestRenderer | null;
let registry: AtomRegistry.AtomRegistry;
const available: ElysiaStatsSnapshot = {
  status: "available",
  session: { requests: 12, tokensSaved: 3400, savingsPercent: 25, savingsUsd: 0.17 },
  lifetime: { requests: 50, tokensSaved: 9900, savingsUsd: 1.25 },
};

beforeEach(() => {
  initializeGT({ defaultLocale: "en", locales: ["en"] });
  registry = AtomRegistry.make();
  state.load.mockReset();
  state.load.mockResolvedValue(available);
  state.account.mockReset();
  state.account.mockResolvedValue({
    status: "available",
    usedUsd: 171.1899,
    limitUsd: 350,
    accountStatus: "Active",
    resetPeriod: "Monthly",
    expiresOn: "2026-12-31",
  });
  state.usage.mockReset();
  state.usage.mockResolvedValue({
    contractVersion: USAGE_CONTRACT_VERSION,
    readAt: "2026-10-04T12:00:00Z",
    timeZone: "UTC",
    sinceDay: UsageDay.make("1970-01-01"),
    untilDay: UsageDay.make("2026-10-04"),
    sources: [
      {
        fingerprint: {
          hostId: "local",
          provider: "claude",
          resolvedHomePath: "/isolated/projects",
          volumeId: "1",
        },
        status: "ok",
        scannedFiles: 1,
        skippedFiles: 0,
        malformedRecords: 0,
        distinctSessions: 1,
        message: null,
      },
    ],
    pricing: { status: "cached", source: "native", fetchedAt: null, knownModels: 1 },
    scanDurationMs: 0,
    buckets: [
      {
        day: UsageDay.make("2026-10-03"),
        provider: "claude",
        model: "DeepSeek",
        costUsd: 12,
        cacheSavingsUsd: 0,
        records: 1,
        unpricedRecords: 0,
        sessions: 1,
        costSource: "providerReported",
        totals: {
          uncachedInputTokens: 10,
          cachedInputTokens: 0,
          cacheCreationTokens: 0,
          outputTokens: 5,
          reasoningTokens: 0,
        },
      },
      {
        day: UsageDay.make("2026-01-01"),
        provider: "claude",
        model: "GPT",
        costUsd: 8,
        cacheSavingsUsd: 0,
        records: 1,
        unpricedRecords: 0,
        sessions: 1,
        costSource: "providerReported",
        totals: {
          uncachedInputTokens: 10,
          cachedInputTokens: 0,
          cacheCreationTokens: 0,
          outputTokens: 5,
          reasoningTokens: 0,
        },
      },
    ],
  });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-04T12:00:00Z"));
});
afterEach(async () => {
  try {
    await act(() => renderer?.unmount());
  } finally {
    renderer = null;
    registry.dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
const mount = async () => {
  await act(async () => {
    renderer = create(
      <GTProvider locale="en" translations={{}}>
        <RegistryContext.Provider value={registry}>
          <ElysiaUsagePage />
        </RegistryContext.Provider>
      </GTProvider>,
    );
  });
};
const renderedText = (node: ReactTestInstance | string): string =>
  typeof node === "string" ? node : node.children.map(renderedText).join("");
const displayedValues = () => renderer!.root.findAllByType("dd").map(renderedText);
const statusText = () => renderer!.root.findAllByProps({ role: "status" }).map(renderedText);
const changeScope = async (scope: string) => {
  await act(async () =>
    renderer!.root.findByProps({ "aria-label": "Statistics scope" }).props.onValueChange([scope]),
  );
};
it("loads when opened and refreshes only on request", async () => {
  await mount();
  expect(state.load).toHaveBeenCalledTimes(1);
  expect(state.usage).toHaveBeenCalledTimes(1);
  expect(state.account).toHaveBeenCalledTimes(1);
  expect(
    renderer!.root.findAllByType("button").some((node) => node.children.includes("Refresh")),
  ).toBe(true);
  const reads = state.load.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(state.load.mock.calls.length).toBe(reads);
  await act(async () =>
    renderer!.root
      .findAllByType("button")
      .find((node) => node.children.includes("Refresh"))!
      .props.onClick(),
  );
  expect(state.load.mock.calls.length).toBeGreaterThan(reads);
  expect(state.account).toHaveBeenCalledTimes(2);
});
it("keeps CLI account totals separate from dated estimates across ranges", async () => {
  await mount();
  expect(displayedValues()).toContain("$12.00");
  expect(displayedValues()).not.toContain("$20.00");
  expect(displayedValues()).toContain("25%");
  expect(renderer!.root.findByProps({ role: "meter" }).props["aria-valuenow"]).toBe(171.1899);
  await changeScope("lifetime");
  expect(displayedValues()).toContain("$20.00");
  expect(displayedValues()).toContain("9,900");
  expect(displayedValues()).not.toContain("25%");
  expect(renderer!.root.findByProps({ role: "meter" }).props["aria-valuenow"]).toBe(171.1899);
});
it("keeps native account spend until refreshed while updating the calendar pace", async () => {
  await mount();
  expect(JSON.stringify(renderer!.toJSON())).toContain("October 2026");
  expect(JSON.stringify(renderer!.toJSON())).not.toContain("Calendar month");
  const marker = () =>
    renderer!.root.findAllByType("span").find((node) => node.props.style?.left !== undefined)!;
  expect(Number.parseFloat(marker().props.style.left)).toBeGreaterThan(10);
  expect(Number.parseFloat(marker().props.style.left)).toBeLessThan(15);
  vi.setSystemTime(new Date(2026, 10, 1));
  await changeScope("lifetime");
  expect(JSON.stringify(renderer!.toJSON())).toContain("November 2026");
  expect(renderer!.root.findByProps({ role: "meter" }).props["aria-valuenow"]).toBe(171.1899);
  expect(marker().props.style.left).toBe("0%");
});
it("keeps usage readable when compression is unavailable and recovers on Refresh", async () => {
  state.load.mockResolvedValue({ status: "unavailable", reason: "compression-disabled" });
  await mount();
  expect(displayedValues()).toContain("$12.00");
  expect(statusText()).toContain("Compression is disabled in your Elysia CLI.");
  state.load.mockResolvedValue(available);
  await act(async () =>
    renderer!.root
      .findAllByType("button")
      .find((node) => node.children.includes("Refresh"))!
      .props.onClick(),
  );
  expect(displayedValues()).toContain("3,400");
});
it("does not present an unpriced model as zero-dollar usage", async () => {
  const summary = await state.usage();
  state.usage.mockResolvedValue({
    ...summary,
    pricing: { ...summary.pricing, status: "unavailable", knownModels: 0 },
    buckets: summary.buckets.map((bucket) => ({
      ...bucket,
      costUsd: 0,
      unpricedRecords: bucket.records,
      costSource: "unpriced",
    })),
  });
  await mount();
  expect(displayedValues()).toContain("Unavailable");
  expect(displayedValues()).toContain("Unpriced");
  expect(statusText().some((text) => text.includes("lack model rates or request"))).toBe(true);
  expect(statusText().some((text) => text.includes("Elysia CLI model rates are unavailable"))).toBe(
    true,
  );
  expect(renderer!.root.findAllByProps({ "data-usage-chart": "cost" })).toHaveLength(0);
  await act(async () =>
    renderer!.root.findByProps({ "aria-label": "Chart metric" }).props.onValueChange(["tokens"]),
  );
  expect(renderer!.root.findAllByProps({ "data-usage-chart": "tokens" })).toHaveLength(1);
  state.usage.mockResolvedValue({
    ...summary,
    buckets: summary.buckets.map((bucket) => ({ ...bucket, costUsd: 0 })),
  });
  await act(async () =>
    renderer!.root
      .findAllByType("button")
      .find((node) => node.children.includes("Refresh"))!
      .props.onClick(),
  );
  await act(async () =>
    renderer!.root.findByProps({ "aria-label": "Chart metric" }).props.onValueChange(["cost"]),
  );
  expect(renderer!.root.findAllByProps({ "data-usage-chart": "cost" })).toHaveLength(1);
  expect(displayedValues()).toContain("$0.00");
});

it("keeps a single API target above both metrics without subscription or share labels", async () => {
  await mount();
  await act(async () =>
    renderer!.root.findByProps({ "aria-label": "Chart metric" }).props.onValueChange(["tokens"]),
  );
  expect(displayedValues()).toContain("15");
  expect(renderer!.root.findAllByProps({ role: "meter" })).toHaveLength(1);
  const text = JSON.stringify(renderer!.toJSON());
  expect(text).toContain("Elysia");
  expect(text).not.toContain("100%");
  expect(text).not.toContain("Limits");
  expect(text).not.toContain("subscription");
});

it("distinguishes missing usage history from a disconnected compression proxy", async () => {
  const summary = await state.usage();
  state.usage.mockResolvedValue({
    ...summary,
    sources: summary.sources.map((source) => ({ ...source, status: "missing", scannedFiles: 0 })),
    buckets: [],
  });
  await mount();
  expect(displayedValues()).toContain("No usage yet");
  expect(displayedValues()).toContain("3,400");
  expect(JSON.stringify(renderer!.toJSON())).toContain("Start a chat, then refresh");
  expect(displayedValues()).not.toContain("Unavailable");
});

it("retains previously loaded usage and savings when a refresh fails", async () => {
  await mount();
  state.usage.mockRejectedValue(new Error("offline"));
  state.load.mockRejectedValue(new Error("offline"));
  state.account.mockRejectedValue(new Error("offline"));
  await act(async () =>
    renderer!.root
      .findAllByType("button")
      .find((node) => node.children.includes("Refresh"))!
      .props.onClick(),
  );
  expect(displayedValues()).toContain("$12.00");
  expect(displayedValues()).toContain("3,400");
  expect(statusText().some((text) => text.includes("last available records"))).toBe(true);
});

it("uses the native allowance and reset period without compression or local usage history", async () => {
  state.load.mockResolvedValue({ status: "unavailable", reason: "compression-disabled" });
  const summary = await state.usage();
  state.usage.mockResolvedValue({ ...summary, buckets: [] });
  state.account.mockResolvedValue({
    status: "available",
    usedUsd: 450,
    limitUsd: 400,
    resetPeriod: "Weekly",
    accountStatus: "Active",
    expiresOn: null,
  });
  await mount();
  const meter = renderer!.root.findByProps({ role: "meter" });
  expect(meter.props["aria-valuemax"]).toBe(400);
  expect(meter.props["aria-valuenow"]).toBe(400);
  expect(meter.props["aria-valuetext"]).toBe("$450.00 of $400.00");
  const text = JSON.stringify(renderer!.toJSON());
  expect(text).toContain("$450.00 / $400.00");
  expect(text).toContain("Resets weekly");
  expect(
    renderer!.root.findAllByType("span").some((node) => node.props.style?.left !== undefined),
  ).toBe(false);
});
it("does not invent an account budget when the CLI cannot return account totals", async () => {
  state.account.mockResolvedValue({ status: "unavailable", reason: "cli-unavailable" });
  await mount();
  expect(renderer!.root.findAllByProps({ role: "meter" })).toHaveLength(0);
  const text = JSON.stringify(renderer!.toJSON());
  expect(text).toContain("Account totals could not be read");
  expect(text).not.toContain("$200");
  expect(displayedValues()).toContain("$12.00");
});
it("shows readable native model names while retaining their separate costs", async () => {
  const summary = await state.usage();
  state.usage.mockResolvedValue({
    ...summary,
    buckets: [
      { ...summary.buckets[0]!, model: "us.anthropic.claude-sonnet-5" },
      {
        ...summary.buckets[0]!,
        model: "us.anthropic.claude-haiku-4-5-20251001-v1:0",
        costUsd: 3,
      },
    ],
  });
  await mount();
  const text = JSON.stringify(renderer!.toJSON());
  expect(text).toContain("Claude Sonnet 5");
  expect(text).toContain("Claude Haiku 4.5");
  expect(text).toContain("$12.00");
  expect(text).toContain("$3.00");
  expect(text).toContain("$15.00");
});

it("shows accurate zero account spend", async () => {
  state.account.mockResolvedValue({
    status: "available",
    usedUsd: 0,
    limitUsd: 350,
    resetPeriod: "Monthly",
    accountStatus: "Active",
    expiresOn: null,
  });
  await mount();
  expect(renderer!.root.findByProps({ role: "meter" }).props["aria-valuenow"]).toBe(0);
  expect(JSON.stringify(renderer!.toJSON())).toContain("$0.00 / $350.00");
});
