import { isEnabledProviderDriver } from "@elysiatools/contracts/forkPolicy";
import type { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import type { ExecutionEnvironmentPlatformOs } from "@elysiatools/contracts/environment";
import type {
  ProviderDriverKind,
  ProviderInstanceId,
} from "@elysiatools/contracts/providerInstance";
import type { ServerProvider } from "@elysiatools/contracts/server";
import { squashAtomCommandFailure } from "@elysiatools/client-runtime/state/runtime";
import {
  dedupeProvidersByDriver,
  getProviderUpdatedDescription,
  projectProviderUpdateTargets,
  providerUpdateTargetName,
  providerUpdateKey as updateKey,
  collectProviderUpdateCandidates,
  isProviderUpdateCandidate,
  canOneClickUpdateProviderCandidate,
  providerUpdateTargets,
  type ProviderUpdateSnapshot,
  type ProviderUpdateCandidate,
  type ProviderUpdateRun,
} from "@elysiatools/client-runtime/provider-update-all";
export {
  projectProviderUpdateTargets,
  providerUpdateTargetName,
  collectProviderUpdateCandidates,
  canOneClickUpdateProviderCandidate,
  getProviderUpdateRunOutcome,
  getProviderUpdateRunToastView,
  type ProviderUpdateSnapshot,
  type ProviderUpdateCandidate,
  type ProviderSettingsUpdateCandidate,
  type ProviderUpdateRun,
} from "@elysiatools/client-runtime/provider-update-all";
import {
  getProviderRestartNotice,
  isProviderUpdateActive,
} from "@elysiatools/client-runtime/provider-update";
import { formatConjunctionList } from "@elysiatools/client-runtime/list-format";
import { getLocale, mSource, msg, plural, part } from "gt-react";
import type { MessageResolver } from "../i18n/messages";
import { reuseProvidersIgnoringCheckedAt } from "../state/serverProviders.logic";

export type ProviderUpdateToastType = "warning" | "loading" | "error" | "success";
export type ProviderUpdateToastPhase = "initial" | "running" | "failed" | "unchanged" | "succeeded";

export interface ProviderUpdateToastView {
  readonly phase: ProviderUpdateToastPhase;
  readonly type: ProviderUpdateToastType;
  readonly title: string;
  readonly description: string;
  readonly dismissAfterVisibleMs?: number;
}

/** Retaining a non-terminal snapshot would pin an update row's spinner indefinitely. */
export function isTerminalProviderUpdatePhase(phase: ProviderUpdateToastPhase): boolean {
  return phase === "succeeded" || phase === "failed" || phase === "unchanged";
}

export type ProviderUpdateSidebarPillTone = "loading" | "warning" | "error" | "success";
export interface ProviderUpdateSidebarPillView {
  readonly key: string;
  readonly tone: ProviderUpdateSidebarPillTone;
  readonly title: string;
  readonly description: string;
  readonly dismissible?: boolean;
  readonly dismissAfterVisibleMs?: number;
  readonly dismissKeys?: ReadonlyArray<string>;
}
interface ProviderUpdateSidebarPillOptions {
  readonly visibleAfterIso?: string;
  readonly dismissedKeys?: ReadonlySet<string>;
}
const PROVIDER_UPDATE_SUCCESS_VISIBLE_MS = 3_000;
function formatVersion(value: string): string {
  return value.startsWith("v") ? value : `v${value}`;
}

function getProviderUpdatedTitle(
  provider: Pick<
    ProviderUpdateSnapshot,
    "driver" | "version" | "installedVersion" | "updateTarget"
  >,
  resolve: MessageResolver = mSource,
): string {
  const providerName = providerUpdateTargetName(provider);
  const version = provider.installedVersion ?? provider.version;
  return version
    ? resolve(msg`${{ provider: providerName }} updated: ${{ version: formatVersion(version) }}`)
    : resolve(msg`${{ provider: providerName }} updated`);
}

function getProviderFailedUpdateTitle(
  provider: Pick<ProviderUpdateSnapshot, "driver" | "versionAdvisory" | "updateTarget">,
  resolve: MessageResolver = mSource,
): string {
  const providerName = providerUpdateTargetName(provider);
  const attemptedVersion = provider.versionAdvisory?.latestVersion;
  return attemptedVersion
    ? resolve(
        msg`${{ provider: providerName }} ${{ version: formatVersion(attemptedVersion) }} update failed`,
      )
    : resolve(msg`${{ provider: providerName }} update failed`);
}

export function reuseProviderUpdateCandidates(
  previous: ReadonlyArray<ProviderUpdateCandidate> | null,
  providers: ReadonlyArray<ServerProvider>,
): ReadonlyArray<ProviderUpdateCandidate> {
  return reuseProvidersIgnoringCheckedAt(previous, providerUpdateTargets(providers), (provider) =>
    JSON.stringify([provider.instanceId, provider.updateTarget]),
  );
}

export function providerUpdateNotificationKey(
  providers: ReadonlyArray<ProviderUpdateCandidate>,
): string | null {
  const parts = dedupeProvidersByDriver(providers)
    .map((provider) => {
      const advisory = provider.versionAdvisory;
      return [updateKey(provider), advisory.latestVersion].join(":");
    })
    .toSorted();
  return parts.length > 0 ? parts.join("|") : null;
}

export interface ProviderUpdateCheck {
  readonly environmentId: EnvironmentId;
  readonly key: string;
}

export function matchesProviderUpdateCheck(
  check: ProviderUpdateCheck | null,
  handled: ProviderUpdateCheck | null,
  environmentId: EnvironmentId | undefined,
  key: string | null,
): boolean {
  return (
    check !== null &&
    check !== handled &&
    check.environmentId === environmentId &&
    check.key === key
  );
}

export function canOfferProviderUpdate(input: {
  readonly key: string | null;
  readonly manuallyChecked: boolean;
  readonly dismissedKeys: ReadonlySet<string>;
  readonly seenKeys: ReadonlySet<string>;
  readonly replaceExisting?: boolean;
}): boolean {
  return (
    input.key !== null &&
    (input.manuallyChecked ||
      (!input.dismissedKeys.has(input.key) &&
        (input.replaceExisting || !input.seenKeys.has(input.key))))
  );
}

function formatProviderList(
  providers: ReadonlyArray<Pick<ProviderUpdateSnapshot, "driver" | "updateTarget">>,
  resolve: MessageResolver = mSource,
) {
  return formatConjunctionList(providers.map(providerUpdateTargetName), getLocale(), resolve);
}

/**
 * Install and provider settings reach only installs the server can update.
 * The rest are updated by the app or tool that installed them, so they get
 * their own sentence whatever else the notice offers.
 */
function describeInitialUpdates(input: {
  readonly updateProviders: ReadonlyArray<ProviderUpdateCandidate>;
  readonly oneClickProviders: ReadonlyArray<ProviderUpdateCandidate>;
}): string {
  const fromSettings = input.updateProviders.filter(
    (provider) => provider.versionAdvisory.canUpdate,
  );
  const manual = input.updateProviders.filter((provider) => !provider.versionAdvisory.canUpdate);
  return [
    input.oneClickProviders.length > 0
      ? "Install the update now or review provider settings."
      : fromSettings.length > 0
        ? `${formatProviderList(fromSettings)} can be updated from provider settings.`
        : null,
    manual.length > 0
      ? `Update ${formatProviderList(manual)} with the app or tool that installed ${manual.length === 1 ? "it" : "them"}.`
      : null,
  ]
    .filter((sentence) => sentence !== null)
    .join(" ");
}
export function getProviderUpdateInitialToastView(input: {
  readonly updateProviders: ReadonlyArray<ProviderUpdateCandidate>;
  readonly oneClickProviders: ReadonlyArray<ProviderUpdateCandidate>;
}): ProviderUpdateToastView {
  const version =
    input.updateProviders.length === 1
      ? `${formatVersion(input.updateProviders[0]!.versionAdvisory.latestVersion)} is available.`
      : `${input.updateProviders.length} updates are available.`;
  return {
    phase: "initial",
    type: "warning",
    title: getProviderUpdateInitialToastTitle(input.updateProviders),
    description: input.updateProviders.some((provider) => !provider.versionAdvisory.canUpdate)
      ? describeInitialUpdates(input)
      : input.oneClickProviders.length > 0
        ? version
        : mSource(msg`${{ version }} Update in provider settings.`),
  };
}
function getProviderUpdateRunningToastView(providerCount: number): ProviderUpdateToastView {
  return {
    phase: "running",
    type: "loading",
    title:
      providerCount === 1 ? mSource(msg("Updating provider")) : mSource(msg("Updating providers")),
    description: mSource(msg("Running provider update command.")),
  };
}
function getProviderUpdateRejectedToastView(
  providerCount: number,
  message: string,
): ProviderUpdateToastView {
  return {
    phase: "failed",
    type: "error",
    title:
      providerCount === 1
        ? mSource(msg("Provider update failed"))
        : mSource(msg("Provider updates failed")),
    description: message,
  };
}
export function getProviderUpdateProgressToastView(input: {
  readonly providers: ReadonlyArray<ProviderUpdateSnapshot>;
  readonly providerCount: number;
}): ProviderUpdateToastView {
  const providers = dedupeProvidersByDriver(projectProviderUpdateTargets(input.providers));
  const failedProviders = providers.filter((provider) => provider.updateState?.status === "failed");
  if (failedProviders.length > 0) {
    return {
      phase: "failed",
      type: "error",
      title:
        failedProviders.length === 1
          ? mSource(msg("Provider update failed"))
          : mSource(msg("Provider updates failed")),
      description: getFailedProviderUpdateDescription(failedProviders),
    };
  }
  const unchangedProviders = providers.filter(
    (provider) => provider.updateState?.status === "unchanged",
  );
  if (unchangedProviders.length > 0) {
    return {
      phase: "unchanged",
      type: "warning",
      title:
        unchangedProviders.length === 1
          ? mSource(msg("Provider still needs an update"))
          : mSource(msg("Providers still need updates")),
      description: mSource(
        msg`${{ providers: formatProviderList(unchangedProviders) }} ${plural({ count: unchangedProviders.length }, { one: "still appears", other: "still appear" })} outdated. Check provider settings for details.`,
      ),
    };
  }
  if (providers.some(isProviderUpdateActive)) {
    return getProviderUpdateRunningToastView(input.providerCount);
  }
  const hasCompleteProviderSnapshots = providers.length >= input.providerCount;
  const allProvidersUpdated =
    hasCompleteProviderSnapshots &&
    providers.every(
      (provider) =>
        provider.updateState?.status === "succeeded" || !isProviderUpdateCandidate(provider),
    );
  if (allProvidersUpdated) {
    return {
      phase: "succeeded",
      type: "success",
      title:
        input.providerCount === 1
          ? mSource(msg("Provider updated"))
          : mSource(msg("Provider updates finished")),
      description: getProviderUpdatedDescription(input.providerCount),
      dismissAfterVisibleMs: PROVIDER_UPDATE_SUCCESS_VISIBLE_MS,
    };
  }
  return getProviderUpdateRunningToastView(input.providerCount);
}

export function getProviderUpdateCompletionToastView(
  runs: ReadonlyArray<{
    readonly provider: Pick<ProviderUpdateSnapshot, "instanceId" | "updateTarget">;
    readonly result: ProviderUpdateRun["result"];
  }>,
): ProviderUpdateToastView {
  const providers = [];
  for (const { provider, result } of runs) {
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      return getProviderUpdateRejectedToastView(
        runs.length,
        error instanceof Error ? error.message : "Provider update failed.",
      );
    }

    const updated = projectProviderUpdateTargets(result.value.providers).find(
      (snapshot) =>
        snapshot.instanceId === provider.instanceId &&
        snapshot.updateTarget === provider.updateTarget &&
        snapshot.updateState?.finishedAt != null,
    );
    if (updated) providers.push(updated);
  }

  const view = getProviderUpdateProgressToastView({ providers, providerCount: runs.length });
  return view.phase !== "running"
    ? view
    : getProviderUpdateRejectedToastView(
        runs.length,
        "The installed version could not be confirmed. Check provider settings.",
      );
}
function getUpdateFinishedAt(provider: ProviderUpdateSnapshot): string | null {
  return provider.updateState?.finishedAt ?? null;
}
function isRecentTerminalProvider(
  provider: ProviderUpdateSnapshot,
  visibleAfterIso: string | undefined,
): boolean {
  const status = provider.updateState?.status;
  if (status !== "failed" && status !== "unchanged" && status !== "succeeded") {
    return false;
  }
  if (visibleAfterIso === undefined) {
    return true;
  }
  const finishedAt = getUpdateFinishedAt(provider);
  return finishedAt !== null && finishedAt >= visibleAfterIso;
}
function latestFinishedAtForProviders(
  providers: ReadonlyArray<ProviderUpdateSnapshot>,
): string | null {
  return providers.reduce<string | null>((latest, provider) => {
    const finishedAt = getUpdateFinishedAt(provider);
    if (finishedAt === null) {
      return latest;
    }
    return latest === null || finishedAt > latest ? finishedAt : latest;
  }, null);
}

function terminalUpdateKey(provider: ProviderUpdateSnapshot): string {
  return `${provider.updateState?.status}:${updateKey(provider)}:${provider.updateState?.finishedAt ?? "pending"}:${provider.updateState?.message ?? ""}`;
}

function terminalPillIdentity(providers: ReadonlyArray<ProviderUpdateSnapshot>) {
  const dismissKeys = providers.map(terminalUpdateKey).toSorted();
  return { key: dismissKeys.join("|"), dismissKeys };
}

/** Use each driver's latest finished instance so an older default-instance result cannot hide it. */
function latestTerminalProvidersByDriver(providers: ReadonlyArray<ProviderUpdateSnapshot>) {
  const latestProviderByDriver = new Map<string, ProviderUpdateSnapshot>();

  for (const provider of providers) {
    if (!isEnabledProviderDriver(provider.driver)) continue;
    const current = latestProviderByDriver.get(updateKey(provider));
    if (!current || (getUpdateFinishedAt(provider) ?? "") >= (getUpdateFinishedAt(current) ?? "")) {
      latestProviderByDriver.set(updateKey(provider), provider);
    }
  }
  return [...latestProviderByDriver.values()];
}
export function getProviderUpdateSidebarPillView(
  providers: ReadonlyArray<ProviderUpdateSnapshot>,
  options?: ProviderUpdateSidebarPillOptions,
  resolve: MessageResolver = mSource,
): ProviderUpdateSidebarPillView | null {
  const projectedProviders = projectProviderUpdateTargets(providers);
  // State belongs to an instance; an idle primary must not hide another instance's update.
  const activeProviders = dedupeProvidersByDriver(
    projectedProviders.filter(isProviderUpdateActive),
  );
  if (activeProviders.length > 0) {
    const activeProvider = activeProviders[0]!;
    const activeProviderName = providerUpdateTargetName(activeProvider);
    return {
      key: `loading:${activeProviders
        .map((provider) => `${updateKey(provider)}:${provider.updateState?.status ?? "idle"}`)
        .toSorted()
        .join("|")}`,
      tone: "loading",
      title:
        activeProviders.length === 1
          ? resolve(msg`Updating ${{ provider: activeProviderName }}`)
          : resolve(
              msg`${plural(
                { count: activeProviders.length },
                {
                  one: part`Updating ${{ count: activeProviders.length }} providers`,
                  other: part`Updating ${{ count: activeProviders.length }} providers`,
                },
              )}`,
            ),
      description:
        activeProviders.length === 1
          ? resolve(
              msg`${{ providers: formatProviderList(activeProviders, resolve) }} update in progress.`,
            )
          : resolve(
              msg`${{ providers: formatProviderList(activeProviders, resolve) }} updates are in progress.`,
            ),
    };
  }
  const recentTerminalProviders = latestTerminalProvidersByDriver(
    projectedProviders.filter((provider) =>
      isRecentTerminalProvider(provider, options?.visibleAfterIso),
    ),
  ).filter((provider) => !options?.dismissedKeys?.has(terminalUpdateKey(provider)));
  const terminalCandidates: ProviderUpdateSidebarPillView[] = [];
  const failedProviders = recentTerminalProviders.filter(
    (provider) => provider.updateState?.status === "failed",
  );
  if (failedProviders.length > 0) {
    const failedProvider = failedProviders[0]!;
    terminalCandidates.push({
      ...terminalPillIdentity(failedProviders),
      tone: "error",
      title:
        failedProviders.length === 1
          ? getProviderFailedUpdateTitle(failedProvider, resolve)
          : resolve(
              msg`${plural(
                { count: failedProviders.length },
                {
                  one: part`${{ count: failedProviders.length }} provider updates failed`,
                  other: part`${{ count: failedProviders.length }} provider updates failed`,
                },
              )}`,
            ),
      description: getFailedProviderUpdateDescription(failedProviders, resolve),
      dismissible: true,
    });
  }
  const unchangedProviders = recentTerminalProviders.filter(
    (provider) => provider.updateState?.status === "unchanged",
  );
  if (unchangedProviders.length > 0) {
    const unchangedProvider = unchangedProviders[0]!;
    const unchangedProviderName = providerUpdateTargetName(unchangedProvider);
    terminalCandidates.push({
      ...terminalPillIdentity(unchangedProviders),
      tone: "warning",
      title:
        unchangedProviders.length === 1
          ? resolve(msg`${{ provider: unchangedProviderName }} still needs an update`)
          : resolve(
              msg`${plural(
                { count: unchangedProviders.length },
                {
                  one: part`${{ count: unchangedProviders.length }} providers still need updates`,
                  other: part`${{ count: unchangedProviders.length }} providers still need updates`,
                },
              )}`,
            ),
      description:
        unchangedProviders.length === 1
          ? resolve(
              msg`${{ providers: formatProviderList(unchangedProviders, resolve) }} still appears outdated. Review provider settings for details.`,
            )
          : resolve(
              msg`${{ providers: formatProviderList(unchangedProviders, resolve) }} still appear outdated. Review provider settings for details.`,
            ),
      dismissible: true,
    });
  }
  const succeededProviders = recentTerminalProviders.filter(
    (provider) => provider.updateState?.status === "succeeded",
  );
  if (succeededProviders.length > 0) {
    const succeededProvider = succeededProviders[0]!;
    terminalCandidates.push({
      ...terminalPillIdentity(succeededProviders),
      tone: "success",
      title:
        succeededProviders.length === 1
          ? getProviderUpdatedTitle(succeededProvider, resolve)
          : resolve(
              msg`${plural(
                { count: succeededProviders.length },
                {
                  one: part`${{ count: succeededProviders.length }} providers updated`,
                  other: part`${{ count: succeededProviders.length }} providers updated`,
                },
              )}`,
            ),
      description:
        [...new Set(succeededProviders.map(getProviderRestartNotice).filter(Boolean))].join("\n") ||
        getProviderUpdatedDescription(succeededProviders.length, resolve),
      dismissAfterVisibleMs: PROVIDER_UPDATE_SUCCESS_VISIBLE_MS,
    });
  }
  return (
    terminalCandidates
      .toSorted((left, right) => {
        const leftProviders =
          left.tone === "error"
            ? failedProviders
            : left.tone === "warning"
              ? unchangedProviders
              : succeededProviders;
        const rightProviders =
          right.tone === "error"
            ? failedProviders
            : right.tone === "warning"
              ? unchangedProviders
              : succeededProviders;
        const leftFinishedAt = latestFinishedAtForProviders(leftProviders) ?? "";
        const rightFinishedAt = latestFinishedAtForProviders(rightProviders) ?? "";
        return rightFinishedAt.localeCompare(leftFinishedAt);
      })
      .at(0) ?? null
  );
}
function getProviderUpdateInitialToastTitle(
  providers: ReadonlyArray<ProviderUpdateCandidate>,
): string {
  if (providers.length === 1) {
    const provider = providers[0]!;
    const providerName = providerUpdateTargetName(provider);
    return `${providerName} update`;
  }
  return mSource(msg("Updates available"));
}
function getFailedProviderUpdateDescription(
  providers: ReadonlyArray<ProviderUpdateSnapshot>,
  resolve: MessageResolver = mSource,
): string {
  if (providers.length === 1) {
    const provider = providers[0]!;
    if (provider.updateState?.message) {
      return provider.updateState.message;
    }
  }
  return resolve(
    msg`${{ providers: formatProviderList(providers, resolve) }} failed to update. Check provider settings for details.`,
  );
}
export interface LocalProviderUpdateOutcome {
  readonly environmentId: EnvironmentId;
  readonly isPrimary: boolean;
  readonly driver: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
  readonly provider: ProviderUpdateSnapshot | null;
}
const PROVIDER_UPDATE_STATUS_SEVERITY: Record<string, number> = {
  succeeded: 1,
  queued: 2,
  running: 2,
  unchanged: 3,
  failed: 4,
};
function providerUpdateOutcomeSeverity(provider: ProviderUpdateSnapshot): number {
  return PROVIDER_UPDATE_STATUS_SEVERITY[provider.updateState?.status ?? ""] ?? 0;
}
export function firstRejectedProviderUpdateMessage(
  results: ReadonlyArray<PromiseSettledResult<unknown>>,
): string | null {
  const rejected = results.find((result) => result.status === "rejected");
  if (!rejected) {
    return null;
  }
  return rejected.reason instanceof Error
    ? rejected.reason.message
    : mSource(msg("Provider update failed."));
}
export function collectProviderUpdateOutcomeSnapshots(
  results: ReadonlyArray<PromiseSettledResult<LocalProviderUpdateOutcome>>,
): ProviderUpdateSnapshot[] {
  const worstByDriver = new Map<string, ProviderUpdateSnapshot>();
  for (const result of results) {
    if (result.status !== "fulfilled" || result.value.provider === null) {
      continue;
    }
    const provider = result.value.provider;
    const current = worstByDriver.get(updateKey(provider));
    if (
      !current ||
      providerUpdateOutcomeSeverity(provider) > providerUpdateOutcomeSeverity(current)
    ) {
      worstByDriver.set(updateKey(provider), provider);
    }
  }
  return [...worstByDriver.values()];
}
export function deriveEnvironmentDisplayLabel(input: {
  readonly isWsl: boolean;
  readonly wslDistro: string | null;
  readonly platformOs: ExecutionEnvironmentPlatformOs | undefined;
  readonly fallbackLabel: string;
}): string {
  if (input.isWsl) {
    return input.wslDistro ? `WSL · ${input.wslDistro}` : "WSL";
  }
  switch (input.platformOs) {
    case "windows":
      return "Windows";
    case "darwin":
      return "macOS";
    case "linux":
      return "Linux";
    default:
      return input.fallbackLabel;
  }
}
export type EnvironmentUpdateConnectionState = "connecting" | "ready" | "disconnected" | "error";
export interface LocalEnvironmentProvidersInput {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly isPrimary: boolean;
  readonly connectionState: EnvironmentUpdateConnectionState;
  readonly providers: ReadonlyArray<ProviderUpdateSnapshot>;
}
export interface LocalEnvironmentUpdateGroup {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly isPrimary: boolean;
  readonly isSettling: boolean;
  readonly candidates: ProviderUpdateCandidate[];
  /** Full provider list for this environment, used to derive live update progress. */
  readonly providers: ReadonlyArray<ProviderUpdateSnapshot>;
}
export function buildLocalEnvironmentUpdateGroups(
  environments: ReadonlyArray<LocalEnvironmentProvidersInput>,
): {
  groups: LocalEnvironmentUpdateGroup[];
  isAnySettling: boolean;
} {
  const groups = environments.map((environment) => ({
    environmentId: environment.environmentId,
    label: environment.label,
    isPrimary: environment.isPrimary,
    isSettling: environment.connectionState === "connecting",
    candidates: collectProviderUpdateCandidates(environment.providers).filter((candidate) =>
      canOneClickUpdateProviderCandidate(candidate, environment.providers),
    ),
    providers: environment.providers,
  }));
  const isAnySettling = environments.some(
    (environment) => environment.connectionState === "connecting",
  );
  return {
    groups,
    isAnySettling,
  };
}
export function environmentGroupsWithUpdates(
  groups: ReadonlyArray<LocalEnvironmentUpdateGroup>,
): LocalEnvironmentUpdateGroup[] {
  return groups.filter((group) => group.candidates.length > 0);
}
export function localEnvironmentUpdateNotificationKey(
  groups: ReadonlyArray<LocalEnvironmentUpdateGroup>,
): string | null {
  const parts = environmentGroupsWithUpdates(groups)
    .map((group) => {
      const providerParts = group.candidates
        .map((candidate) => `${updateKey(candidate)}:${candidate.versionAdvisory.latestVersion}`)
        .toSorted()
        .join(",");
      return `${group.environmentId}=${providerParts}`;
    })
    .toSorted();
  return parts.length > 0 ? parts.join("|") : null;
}
export type ProviderUpdateRowStatusKind = "idle" | "loading" | "success" | "failed" | "unchanged";
export interface ProviderUpdateRowStatus {
  readonly kind: ProviderUpdateRowStatusKind;
  readonly text: string;
}
function environmentProviderNames(group: LocalEnvironmentUpdateGroup): string {
  return group.candidates.map(providerUpdateTargetName).join(", ");
}
export function resolveEnvironmentUpdateRowStatus(
  input: {
    readonly group: LocalEnvironmentUpdateGroup;
    readonly error: string | undefined;
    readonly result: ProviderUpdateToastView | undefined;
    readonly pill: ProviderUpdateSidebarPillView | null;
    readonly isPending: boolean;
  },
  resolve: MessageResolver = mSource,
): ProviderUpdateRowStatus {
  if (input.error) {
    return {
      kind: "failed",
      text: input.error,
    };
  }
  if (input.result) {
    switch (input.result.phase) {
      case "succeeded":
        return {
          kind: "success",
          text: resolve(msg("Updated")),
        };
      case "failed":
        return {
          kind: "failed",
          text: input.result.description,
        };
      case "unchanged":
        return {
          kind: "unchanged",
          text: input.result.description,
        };
    }
  }
  if (input.pill) {
    switch (input.pill.tone) {
      case "success":
        return {
          kind: "success",
          text: resolve(msg("Updated")),
        };
      case "error":
        return {
          kind: "failed",
          text: input.pill.description,
        };
      case "warning":
        return {
          kind: "unchanged",
          text: input.pill.description,
        };
      default:
        return {
          kind: "loading",
          text: resolve(msg("Updating…")),
        };
    }
  }
  if (input.result || input.isPending) {
    return {
      kind: "loading",
      text: resolve(msg("Updating…")),
    };
  }
  return {
    kind: "idle",
    text: environmentProviderNames(input.group),
  };
}
