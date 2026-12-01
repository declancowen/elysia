import { T, useGT } from "gt-react";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { useContext, useEffect, useState } from "react";
import { makeWindow, formatTokens } from "@elysiatools/shared/usageFormat";
import { UsageDay, isEnabledProviderDriver, type ElysiaStatsTotals } from "@elysiatools/contracts";
import { useEscapeToGoBack } from "../../hooks/useNavigateBack";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { primaryServerProvidersAtom, serverEnvironment } from "../../state/server";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { Select, SelectTrigger, SelectPopup, SelectItem, SelectGroup } from "../ui/select";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { UsageProviderChart } from "./UsageProviderChart";
import {
  elysiaUsageModelName,
  elysiaUsagePeriods,
  elysiaUsageRange,
  type ElysiaUsageResolution,
} from "./elysiaUsage";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceSurfaceHeader } from "../WorkspaceSurfaceHeader";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { ElysiaIcon } from "../Icons";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { PROVIDER_PRESENTATION } from "./usageProviders";
import { UsageBarTrack } from "./UsageBarTrack";

const numberFormat = new Intl.NumberFormat();
const savingsFormat = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});
const unavailableMessages = {
  "not-connected": "Connect Elysia in Providers to view your compression savings.",
  "compression-disabled": "Compression is disabled in your Elysia CLI.",
  "proxy-unavailable":
    "Compression stats are unavailable. Elysia starts the local proxy automatically. Check setup in Providers.",
  "invalid-data":
    "Your Elysia CLI could not report supported compression stats. Check for a CLI update in Providers, Statistics will load automatically.",
};

function SavingsSummary({
  title,
  totals,
  savingsPercent,
}: {
  title: string;
  totals: ElysiaStatsTotals;
  savingsPercent?: number;
}) {
  const values = [
    ["Requests", numberFormat.format(totals.requests)],
    ["Tokens saved", numberFormat.format(totals.tokensSaved)],
    [
      "Estimated savings",
      totals.savingsUsd === null ? "Unavailable" : savingsFormat.format(totals.savingsUsd),
    ],
    ...(savingsPercent === undefined ? [] : [["Tokens reduced", `${savingsPercent}%`]]),
  ];
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium">{title}</h2>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 py-1 md:grid-cols-4">
        {values.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-sm font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ElysiaUsagePage() {
  const gt = useGT();
  useEscapeToGoBack();
  const registry = useContext(RegistryContext);
  const environmentId = usePrimaryEnvironmentId();
  const provider = useAtomValue(primaryServerProvidersAtom).find(
    (candidate) =>
      candidate.driver === "claudeAgent" &&
      isEnabledProviderDriver(candidate.driver) &&
      candidate.enabled,
  );
  const statsAtom =
    environmentId && provider
      ? serverEnvironment.elysiaStats({ environmentId, input: { instanceId: provider.instanceId } })
      : null;
  const accountAtom =
    environmentId && provider
      ? serverEnvironment.elysiaAccountUsage({
          environmentId,
          input: { instanceId: provider.instanceId },
        })
      : null;
  const [scope, setScope] = useState("current");
  const [range, setRange] = useState("30");
  const [dates, setDates] = useState(() => elysiaUsageRange(30, new Date()));
  const [resolution, setResolution] = useState<ElysiaUsageResolution>("day");
  const [metric, setMetric] = useState<"cost" | "tokens">("cost");
  const [now, setNow] = useState(() => new Date());
  const today = elysiaUsageRange(1, now).until;
  const timeZone = makeWindow(1, now).timeZone;
  const usageAtom =
    environmentId && provider
      ? serverEnvironment.usageSummary({
          environmentId,
          input: {
            elysiaInstanceId: provider.instanceId,
            sinceDay: UsageDay.make("1970-01-01"),
            untilDay: UsageDay.make(today),
            timeZone,
          },
        })
      : null;
  const query = useEnvironmentQuery(statsAtom);
  const usage = useEnvironmentQuery(usageAtom);
  const account = useEnvironmentQuery(accountAtom);
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Reopening cached native queries must refresh their subscriptions without duplicating fresh in-flight reads.
  useEffect(() => {
    if (statsAtom) {
      const result = registry.get(statsAtom);
      if (!result.waiting && result._tag !== "Initial") registry.refresh(statsAtom);
    }
    if (accountAtom) {
      const result = registry.get(accountAtom);
      if (!result.waiting && result._tag !== "Initial") registry.refresh(accountAtom);
    }
    if (usageAtom) {
      const result = registry.get(usageAtom);
      if (!result.waiting && result._tag !== "Initial") registry.refresh(usageAtom);
    }
  }, [registry, statsAtom, usageAtom, accountAtom]);
  const refresh = () => {
    setNow(new Date());
    if (statsAtom) registry.refresh(statsAtom);
    if (usageAtom) registry.refresh(usageAtom);
    if (accountAtom) registry.refresh(accountAtom);
  };
  const snapshot = query.data;
  const accountTotals = account.data?.status === "available" ? account.data : null;
  const summary = usage.data;
  const window = range === "custom" ? dates : elysiaUsageRange(Number(range), now);
  const buckets =
    summary?.buckets.filter(
      (bucket) =>
        scope === "lifetime" || (bucket.day >= window.since && bucket.day <= window.until),
    ) ?? [];
  const periods = elysiaUsagePeriods(buckets, resolution);
  const pricedRecords = buckets.reduce(
    (sum, bucket) => sum + bucket.records - bucket.unpricedRecords,
    0,
  );
  const unpricedRecords = buckets.reduce((sum, bucket) => sum + bucket.unpricedRecords, 0);
  const coverage = Boolean(
    summary?.sources.some((source) => source.status === "ok" || source.status === "partial"),
  );
  const missingUsageHistory = Boolean(
    summary?.sources.length && summary.sources.every((source) => source.status === "missing"),
  );
  const cost = buckets.reduce((sum, bucket) => sum + bucket.costUsd, 0);
  const monthLabel = new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
  }).format(now);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  const monthElapsed = ((now.getTime() - monthStart) / (monthEnd - monthStart)) * 100;
  const models = new Map<string, { cost: number; records: number; unpriced: number }>();
  for (const bucket of buckets) {
    const value = models.get(bucket.model) ?? { cost: 0, records: 0, unpriced: 0 };
    value.cost += bucket.costUsd;
    value.records += bucket.records;
    value.unpriced += bucket.unpricedRecords;
    models.set(bucket.model, value);
  }
  const totals =
    snapshot?.status === "available"
      ? scope === "lifetime"
        ? snapshot.lifetime
        : snapshot.session
      : null;
  return (
    <SidebarInset variant="standalone" className="min-h-0 overflow-hidden">
      <WorkspaceSurfaceHeader
        title={gt("Stats")}
        actions={
          <Button
            variant="secondary"
            size="sm"
            disabled={
              !provider || !environmentId || query.isPending || usage.isPending || account.isPending
            }
            onClick={refresh}
          >
            {query.isPending || usage.isPending || account.isPending
              ? gt("Refreshing…")
              : gt("Refresh")}
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer width="surface">
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <ToggleGroup
                value={[metric]}
                aria-label={gt("Chart metric")}
                onValueChange={(value) => {
                  if (value[0] === "cost" || value[0] === "tokens") setMetric(value[0]);
                }}
              >
                <ToggleGroupItem value="cost">
                  <T>Cost</T>
                </ToggleGroupItem>
                <ToggleGroupItem value="tokens">
                  <T>Tokens</T>
                </ToggleGroupItem>
              </ToggleGroup>
              <ToggleGroup
                value={[scope === "lifetime" ? "lifetime" : range]}
                aria-label={gt("Statistics scope")}
                onValueChange={(value) => {
                  if (!value[0]) return;
                  setNow(new Date());
                  setScope(value[0] === "lifetime" ? "lifetime" : "current");
                  if (value[0] !== "lifetime") setRange(value[0]);
                }}
              >
                {["7", "30", "90", "lifetime", "custom"].map((value) => (
                  <ToggleGroupItem key={value} value={value}>
                    {value === "lifetime"
                      ? gt("Lifetime")
                      : value === "custom"
                        ? gt("Custom")
                        : `${value}d`}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </div>
          {query.isPending || usage.isPending || account.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">
              <T>Reading statistics…</T>
            </p>
          ) : null}
          <div className="flex min-w-0 flex-col gap-6">
            <div className="flex min-w-0 flex-col gap-6">
              <section className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card/40 p-5 shadow-xs/5">
                <h2 className="text-sm font-medium">
                  <T>Account API usage</T>
                </h2>
                <p className="text-sm tabular-nums">
                  {accountTotals
                    ? `${savingsFormat.format(accountTotals.usedUsd)} / ${savingsFormat.format(accountTotals.limitUsd)}`
                    : account.isPending
                      ? gt("Reading CLI account usage…")
                      : gt("Unavailable")}
                </p>
                {accountTotals ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <div
                          role="meter"
                          tabIndex={0}
                          aria-label={gt("Account API usage")}
                          aria-valuemin={0}
                          aria-valuemax={accountTotals.limitUsd}
                          aria-valuenow={Math.min(accountTotals.limitUsd, accountTotals.usedUsd)}
                          aria-valuetext={`${savingsFormat.format(accountTotals.usedUsd)} of ${savingsFormat.format(accountTotals.limitUsd)}`}
                          className="relative h-6 cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-0 focus-visible:ring-offset-background"
                        >
                          <UsageBarTrack
                            color={PROVIDER_PRESENTATION.claude.color}
                            fillPercent={Math.min(
                              100,
                              (accountTotals.usedUsd / accountTotals.limitUsd) * 100,
                            )}
                            markerPercent={
                              accountTotals.resetPeriod?.toLowerCase() === "monthly"
                                ? monthElapsed
                                : null
                            }
                          />
                        </div>
                      }
                    />
                    <TooltipPopup>
                      Elysia · {savingsFormat.format(accountTotals.usedUsd)} of{" "}
                      {savingsFormat.format(accountTotals.limitUsd)}
                      {accountTotals.resetPeriod?.toLowerCase() === "monthly" ? (
                        <div className="text-muted-foreground">
                          <T>The line shows the month's elapsed time.</T>
                        </div>
                      ) : null}
                    </TooltipPopup>
                  </Tooltip>
                ) : null}
                <p className="text-sm text-muted-foreground">
                  {accountTotals
                    ? [
                        accountTotals.accountStatus,
                        accountTotals.resetPeriod
                          ? `Resets ${accountTotals.resetPeriod.toLowerCase()}`
                          : null,
                        accountTotals.resetPeriod?.toLowerCase() === "monthly" ? monthLabel : null,
                        accountTotals.expiresOn ? `Expires ${accountTotals.expiresOn}` : null,
                        "CLI account totals",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : gt(
                        "Account totals could not be read from the Elysia CLI. Use Refresh to try again.",
                      )}
                </p>
                {account.error ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    {accountTotals
                      ? gt("Account usage could not be refreshed. Showing the last CLI totals.")
                      : gt("Account usage could not be read. Use Refresh to try again.")}
                  </p>
                ) : null}
              </section>
              <section className="flex flex-col gap-4 rounded-xl border border-border/60 bg-card/40 p-5 shadow-xs/5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-medium">
                    <T>Usage</T>
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={resolution}
                      onValueChange={(value) => {
                        if (
                          value === "day" ||
                          value === "week" ||
                          value === "month" ||
                          value === "year"
                        )
                          setResolution(value);
                      }}
                    >
                      <SelectTrigger size="sm" aria-label={gt("Chart interval")}>
                        {
                          { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" }[
                            resolution
                          ]
                        }
                      </SelectTrigger>
                      <SelectPopup>
                        <SelectGroup>
                          {(["day", "week", "month", "year"] as const).map((value) => (
                            <SelectItem key={value} value={value}>
                              {
                                { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" }[
                                  value
                                ]
                              }
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectPopup>
                    </Select>
                  </div>
                </div>
                {scope === "current" && range === "custom" ? (
                  <div className="flex flex-wrap gap-3">
                    <label className="flex items-center gap-2 text-sm">
                      <T>From</T>
                      <Input
                        type="date"
                        value={dates.since}
                        max={dates.until}
                        onChange={(event) => setDates({ ...dates, since: event.target.value })}
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <T>To</T>
                      <Input
                        type="date"
                        value={dates.until}
                        min={dates.since}
                        max={today}
                        onChange={(event) => setDates({ ...dates, until: event.target.value })}
                      />
                    </label>
                  </div>
                ) : null}
                <dl>
                  <dt className="text-sm text-muted-foreground">
                    {metric === "tokens"
                      ? gt("Processed tokens")
                      : unpricedRecords
                        ? gt("Known usage cost")
                        : gt("Total usage cost")}{" "}
                    · {metric === "cost" ? gt("API estimate") : "Elysia"}
                  </dt>
                  <dd className="text-4xl font-semibold tabular-nums">
                    {metric === "tokens" && coverage
                      ? formatTokens(periods.reduce((sum, period) => sum + period.totalTokens, 0))
                      : coverage && (pricedRecords > 0 || buckets.length === 0)
                        ? savingsFormat.format(cost)
                        : missingUsageHistory
                          ? gt("No usage yet")
                          : gt("Unavailable")}
                  </dd>
                </dl>
                {periods.length && (metric === "tokens" || pricedRecords > 0) ? (
                  <UsageProviderChart
                    providerLabel="Elysia"
                    providers={["claude"]}
                    days={periods.map((period) => period.day)}
                    daily={periods}
                    hours={[]}
                    hourly={[]}
                    metric={metric}
                    referenceTime={summary?.readAt}
                    resolution="day"
                    timeZone={timeZone}
                    hour12={false}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {periods.length
                      ? gt(
                          "Cost estimates are unavailable for this range. Switch to Tokens to view usage.",
                        )
                      : missingUsageHistory
                        ? gt(
                            "No usage history for this Elysia profile yet. Start a chat, then refresh to see its usage.",
                          )
                        : gt("No dated Elysia usage records in this range.")}
                  </p>
                )}
                <div
                  className="flex items-center justify-center gap-2 text-sm"
                  aria-label={gt("Usage legend")}
                >
                  <span
                    aria-hidden
                    className="size-2 rounded-full"
                    style={{ backgroundColor: PROVIDER_PRESENTATION.claude.color }}
                  />
                  <ElysiaIcon className="size-4" />
                  Elysia
                </div>
                <p className="text-sm text-muted-foreground">
                  <T>
                    Estimates use Elysia CLI model rates; reported costs and custom prices take
                    precedence. Cache discounts are not included in model-rate estimates. Monthly
                    account spend above comes directly from Elysia. History covers retained CLI
                    records.
                  </T>
                </p>
                {unpricedRecords > 0 && summary?.pricing.status === "unavailable" ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    <T>
                      Elysia CLI model rates are unavailable. Check Elysia CLI in Providers, then
                      refresh these statistics.
                    </T>
                  </p>
                ) : null}
                {unpricedRecords > 0 ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    {numberFormat.format(unpricedRecords)}
                    <T>
                      {" "}
                      responses lack model rates or request details and are excluded from cost.
                    </T>
                  </p>
                ) : null}
                {usage.error ? (
                  <p role="status" className="text-sm text-muted-foreground">
                    {summary
                      ? gt(
                          "Usage could not be refreshed. Showing the last available records. Use Refresh to try again.",
                        )
                      : gt("Usage records could not be read. Use Refresh to try again.")}
                  </p>
                ) : null}
              </section>
              <section className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card/40 p-5 shadow-xs/5">
                <h2 className="text-base font-medium">
                  <T>Estimated cost by model</T>
                </h2>
                <dl className="flex flex-col gap-2">
                  {[...models]
                    .sort(([, a], [, b]) => b.cost - a.cost)
                    .map(([model, value]) => (
                      <div key={model} className="flex items-center justify-between gap-4">
                        <dt className="flex min-w-0 items-center gap-2 text-sm">
                          <ElysiaIcon aria-hidden className="size-4 shrink-0" />
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <span className="truncate">
                                  {elysiaUsageModelName(model, provider?.models)}
                                </span>
                              }
                            />
                            <TooltipPopup>{model}</TooltipPopup>
                          </Tooltip>
                        </dt>
                        <dd className="shrink-0 text-sm tabular-nums">
                          {value.records === value.unpriced
                            ? gt("Unpriced")
                            : savingsFormat.format(value.cost)}
                          {value.unpriced && value.records !== value.unpriced
                            ? gt(" · partial")
                            : ""}
                        </dd>
                      </div>
                    ))}
                </dl>
                {!models.size ? (
                  <p className="text-sm text-muted-foreground">
                    <T>No model usage in this range.</T>
                  </p>
                ) : null}
              </section>
            </div>
            <div className="flex flex-col gap-6 rounded-xl border border-border/60 bg-card/40 p-5 shadow-xs/5">
              {totals ? (
                <SavingsSummary
                  title={
                    scope === "lifetime"
                      ? gt("Lifetime compression")
                      : gt("Current compression session")
                  }
                  totals={totals}
                  {...(scope === "current" && snapshot?.status === "available"
                    ? { savingsPercent: snapshot.session.savingsPercent }
                    : {})}
                />
              ) : (
                <p role="status" className="text-sm text-muted-foreground">
                  {snapshot?.status === "unavailable"
                    ? unavailableMessages[snapshot.reason]
                    : gt("Compression statistics are unavailable.")}
                </p>
              )}
              {query.error && (
                <p role="status" className="text-sm text-muted-foreground">
                  <T>Compression statistics could not be refreshed. Use Refresh to try again.</T>
                </p>
              )}
              <p className="text-sm text-muted-foreground">
                <T>
                  Compression sessions are CLI activity windows, shared across chats. Savings are
                  independent of the usage range.
                </T>
              </p>
              {!provider ? (
                <Button render={<Link to="/settings/providers" />}>
                  <T>Open Providers</T>
                </Button>
              ) : null}
            </div>
          </div>
        </WorkspacePageContainer>
      </div>
    </SidebarInset>
  );
}
