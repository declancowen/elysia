import { isEnabledProviderDriver } from "@elysiatools/contracts/forkPolicy";
import type { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { PROVIDER_DISPLAY_NAMES } from "@elysiatools/contracts/model";
import {
  defaultInstanceIdForDriver,
  type ProviderDriverKind,
  type ProviderInstanceId,
} from "@elysiatools/contracts/providerInstance";
import type { ServerProvider } from "@elysiatools/contracts/server";
import { type M, mSource, msg, part, plural } from "gt-i18n";

import { thrownErrorMessage } from "./errors/translatable.ts";
import {
  getProviderRestartNotice,
  isProviderUpdateActive,
  providerUpdateCheckFailed,
} from "./providerUpdate.ts";
import type { ProvidersEnvironment } from "./providersMatrix.ts";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "./state/runtime.ts";

export type ProviderUpdateSnapshot = ServerProvider & { readonly updateTarget?: "runtime" };

export function projectProviderUpdateTargets(
  providers: ReadonlyArray<ProviderUpdateSnapshot>,
): ProviderUpdateSnapshot[] {
  return providers.flatMap<ProviderUpdateSnapshot>((provider) => {
    if (provider.updateTarget === "runtime" || provider.runtimeVersion === undefined)
      return [provider];
    const {
      runtimeVersionAdvisory,
      runtimeUpdateState,
      compatibilityAdvisory,
      versionAdvisory,
      updateState,
      ...snapshot
    } = provider;
    const native = {
      ...snapshot,
      runtimeVersion: undefined,
      ...(versionAdvisory
        ? {
            versionAdvisory,
          }
        : {}),
      ...(updateState
        ? {
            updateState,
          }
        : {}),
    };
    if (!runtimeVersionAdvisory && !runtimeUpdateState) return [native];
    return [
      native,
      {
        ...snapshot,
        runtimeVersion: undefined,
        updateTarget: "runtime" as const,
        displayName: "Claude CLI",
        version: provider.runtimeVersion,
        installedVersion: provider.runtimeVersion,
        ...(compatibilityAdvisory
          ? {
              compatibilityAdvisory,
            }
          : {}),
        ...(runtimeVersionAdvisory
          ? {
              versionAdvisory: runtimeVersionAdvisory,
            }
          : {}),
        ...(runtimeUpdateState
          ? {
              updateState: runtimeUpdateState,
            }
          : {}),
      },
    ];
  });
}

export function providerUpdateKey(
  provider: Pick<ProviderUpdateSnapshot, "driver" | "updateTarget">,
): string {
  return `${provider.driver}${provider.updateTarget ? `:${provider.updateTarget}` : ""}`;
}

export function providerUpdateTargetName(
  provider: Pick<ProviderUpdateSnapshot, "driver" | "updateTarget">,
): string {
  return provider.updateTarget === "runtime"
    ? mSource(msg`${{ provider: "Claude" }} CLI`)
    : provider.driver === "claudeAgent"
      ? mSource(msg`${{ provider: "Elysia" }} CLI`)
      : (PROVIDER_DISPLAY_NAMES[provider.driver] ?? provider.driver);
}

export type ProviderUpdateCandidate = ProviderUpdateSnapshot & {
  readonly versionAdvisory: NonNullable<ProviderUpdateSnapshot["versionAdvisory"]> & {
    readonly status: "behind_latest";
    readonly latestVersion: string;
  };
};

export type ProviderSettingsUpdateCandidate = ProviderUpdateSnapshot & {
  readonly versionAdvisory: NonNullable<ProviderUpdateSnapshot["versionAdvisory"]> & {
    readonly canUpdate: true;
  };
};

function chooseRepresentativeProvider(
  current: ProviderUpdateSnapshot | undefined,
  candidate: ProviderUpdateSnapshot,
): ProviderUpdateSnapshot {
  if (!current) {
    return candidate;
  }
  const defaultInstanceId = defaultInstanceIdForDriver(candidate.driver);
  if (candidate.instanceId === defaultInstanceId) {
    return candidate;
  }
  if (current.instanceId === defaultInstanceId) {
    return current;
  }
  return candidate.checkedAt.localeCompare(current.checkedAt) >= 0 ? candidate : current;
}

export function dedupeProvidersByDriver<T extends ProviderUpdateSnapshot>(
  providers: ReadonlyArray<T>,
): T[] {
  const latestProviderByDriver = new Map<string, T>();

  for (const provider of providers) {
    if (!isEnabledProviderDriver(provider.driver)) continue;
    latestProviderByDriver.set(
      providerUpdateKey(provider),
      chooseRepresentativeProvider(
        latestProviderByDriver.get(providerUpdateKey(provider)),
        provider,
      ) as T,
    );
  }

  return [...latestProviderByDriver.values()];
}

export function isProviderUpdateCandidate(
  provider: ProviderUpdateSnapshot,
): provider is ProviderUpdateCandidate {
  return (
    isEnabledProviderDriver(provider.driver) &&
    provider.enabled &&
    provider.compatibilityAdvisory?.latestVersionStatus !== "broken" &&
    provider.compatibilityAdvisory?.latestVersionStatus !== "unsupported" &&
    provider.versionAdvisory?.status === "behind_latest" &&
    provider.versionAdvisory.latestVersion !== null
  );
}

export function collectProviderUpdateCandidates(
  providers: ReadonlyArray<ProviderUpdateSnapshot>,
): ProviderUpdateCandidate[] {
  return dedupeProvidersByDriver(
    projectProviderUpdateTargets(providers).filter(isProviderUpdateCandidate),
  );
}

function hasOneClickUpdateProviderCandidate(
  candidate: ProviderUpdateCandidate,
  providers: ReadonlyArray<ProviderUpdateSnapshot>,
): boolean {
  if (candidate.versionAdvisory.canUpdate !== true) {
    return false;
  }

  const driverProviders = projectProviderUpdateTargets(providers).filter(
    (provider) => providerUpdateKey(provider) === providerUpdateKey(candidate),
  );
  if (driverProviders.length === 0) {
    return false;
  }

  // A null command is an installer Elysia runs itself, such as a managed runtime.
  const updateCommands = new Set<string | null>();
  for (const provider of driverProviders) {
    if (!isProviderUpdateCandidate(provider)) {
      continue;
    }
    const advisory = provider.versionAdvisory;
    if (!advisory || advisory.canUpdate !== true) {
      return false;
    }
    updateCommands.add(advisory.updateCommand);
  }

  return updateCommands.size === 1;
}

export function canOneClickUpdateProviderCandidate(
  candidate: ProviderUpdateCandidate,
  providers: ReadonlyArray<ProviderUpdateSnapshot>,
): boolean {
  return (
    !isProviderUpdateActive(candidate) && hasOneClickUpdateProviderCandidate(candidate, providers)
  );
}

/** What "Update all" updates on one environment: each driver once, where Elysia can do it itself. */
export const providerUpdateTargets = (
  providers: ReadonlyArray<ProviderUpdateSnapshot>,
): ReadonlyArray<ProviderUpdateCandidate> =>
  collectProviderUpdateCandidates(providers).filter((candidate) =>
    canOneClickUpdateProviderCandidate(candidate, providers),
  );

export function isProviderSettingsUpdateCandidate(
  provider: ProviderUpdateSnapshot,
): provider is ProviderSettingsUpdateCandidate {
  return (
    isEnabledProviderDriver(provider.driver) &&
    provider.enabled &&
    provider.compatibilityAdvisory?.latestVersionStatus !== "broken" &&
    provider.compatibilityAdvisory?.latestVersionStatus !== "unsupported" &&
    provider.versionAdvisory?.status === "behind_latest" &&
    provider.versionAdvisory.canUpdate === true
  );
}

export function getProviderUpdatedDescription(providerCount: number, resolve: M = mSource): string {
  return providerCount === 1
    ? resolve(msg("New sessions will use the updated provider."))
    : resolve(msg("New sessions will use the updated providers."));
}

export interface ProviderUpdateRun {
  readonly environmentId: EnvironmentId;
  readonly machineLabel: string;
  readonly driver: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
  readonly updateTarget?: "runtime";
  readonly result: AtomCommandResult<
    { readonly providers: ReadonlyArray<ProviderUpdateSnapshot> },
    unknown
  >;
}

export type ProviderUpdateRunOutcome =
  | { readonly status: "interrupted" }
  | {
      readonly status: "updated";
      readonly driver: ProviderDriverKind;
      readonly updateTarget?: "runtime";
      readonly message: string | null;
    }
  | { readonly status: "failed"; readonly line: string };

export function getProviderUpdateRunOutcome(
  run: ProviderUpdateRun,
  resolve: M = mSource,
): ProviderUpdateRunOutcome {
  if (isAtomCommandInterrupted(run.result)) return { status: "interrupted" };
  const label = `${run.machineLabel} · ${providerUpdateTargetName(run)}`;
  if (run.result._tag === "Failure") {
    const error = squashAtomCommandFailure(run.result);
    return {
      status: "failed",
      line: `${label}: ${thrownErrorMessage(error, resolve) ?? resolve(msg("Provider update failed."))}`,
    };
  }
  const provider = projectProviderUpdateTargets(run.result.value.providers).find(
    (candidate) =>
      candidate.instanceId === run.instanceId && candidate.updateTarget === run.updateTarget,
  );
  const updateState = provider?.updateState;
  const restartNotice = provider ? getProviderRestartNotice(provider) : null;
  return updateState?.status === "succeeded"
    ? {
        status: "updated",
        driver: run.driver,
        ...(run.updateTarget ? { updateTarget: run.updateTarget } : {}),
        message: restartNotice ? `${label}: ${restartNotice}` : null,
      }
    : {
        status: "failed",
        line: `${label}: ${updateState?.message ?? resolve(msg("Provider update did not finish."))}`,
      };
}

export function countUpdatedProviders(outcomes: ReadonlyArray<ProviderUpdateRunOutcome>) {
  return new Set(
    outcomes.flatMap((outcome) =>
      outcome.status === "updated" ? [providerUpdateKey(outcome)] : [],
    ),
  ).size;
}

export function getProviderUpdateRunToastView(
  runs: ReadonlyArray<ProviderUpdateRun>,
  resolve: M = mSource,
): {
  readonly type: "success" | "error";
  readonly title: string;
  readonly description: string;
} | null {
  const settled = runs
    .map((run) => getProviderUpdateRunOutcome(run, resolve))
    .filter((outcome) => outcome.status !== "interrupted");
  if (settled.length === 0) {
    return null;
  }
  const failureLines = settled.flatMap((outcome) =>
    outcome.status === "failed" ? [outcome.line] : [],
  );
  const successMessages = [
    ...new Set(
      settled.flatMap((outcome) =>
        outcome.status === "updated" && outcome.message ? [outcome.message] : [],
      ),
    ),
  ];
  if (failureLines.length === 0) {
    const count = countUpdatedProviders(settled);
    return {
      type: "success",
      title:
        count === 1
          ? resolve(msg("Provider updated"))
          : resolve(
              msg`${plural(
                { count },
                {
                  one: part`${{ count }} providers updated`,
                  other: part`${{ count }} providers updated`,
                },
              )}`,
            ),
      description: successMessages.join("\n") || getProviderUpdatedDescription(count, resolve),
    };
  }
  return {
    type: "error",
    title:
      failureLines.length < settled.length
        ? resolve(
            msg`${plural(
              { total: settled.length },
              {
                one: part`${{ failed: failureLines.length }} of ${{ total: settled.length }} provider updates failed`,
                other: part`${{ failed: failureLines.length }} of ${{ total: settled.length }} provider updates failed`,
              },
            )}`,
          )
        : settled.length === 1
          ? resolve(msg("Provider update failed"))
          : resolve(msg("Provider updates failed")),
    description: [...failureLines, ...successMessages].join("\n"),
  };
}

export interface ProviderUpdateMachine {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly candidates: ReadonlyArray<
    Pick<ProviderUpdateSnapshot, "driver" | "instanceId" | "updateTarget">
  >;
}

/** The environments that "Update all" reaches, of those a page covers. */
export const providerUpdateMachines = (
  environments: ReadonlyArray<ProvidersEnvironment>,
): ReadonlyArray<ProviderUpdateMachine> =>
  environments.flatMap(({ environmentId, label, online, canManage, providers }) => {
    const candidates = online && canManage ? providerUpdateTargets(providers) : [];
    return candidates.length === 0 ? [] : [{ environmentId, label, candidates }];
  });

/** Names the providers Elysia could update here, but whose latest version it could not look up. */
export const uncheckedProviderNames = (
  providers: ReadonlyArray<ProviderUpdateSnapshot>,
): string => {
  const names = projectProviderUpdateTargets(providers)
    .filter(
      (provider) =>
        provider.enabled &&
        provider.versionAdvisory?.canUpdate === true &&
        providerUpdateCheckFailed(provider.versionAdvisory, provider.compatibilityAdvisory),
    )
    .map(providerUpdateTargetName);
  return Array.from(new Set(names)).join(", ");
};

/** Says which machines "Update all" may leave out because it could not check them, or null. */
export function uncheckedProvidersNote(
  machines: ReadonlyArray<{ readonly label: string; readonly names: string }>,
  resolve: M = mSource,
): string | null {
  const unchecked = machines.filter(({ names }) => names !== "");
  if (unchecked.length === 0) return null;
  const list = unchecked.map(({ label, names }) => `${label} (${names})`).join(", ");
  return resolve(msg`Could not check for provider updates: ${{ machines: list }}`);
}

/** What "Update all" says on a page: what it updates, if anything, then what it could not check. */
export function providerUpdateFooter(
  summary: string | null,
  environments: ReadonlyArray<ProvidersEnvironment>,
  resolve: M = mSource,
): string | null {
  const note = uncheckedProvidersNote(
    environments.flatMap(({ label, online, canManage, providers }) =>
      online && canManage ? [{ label, names: uncheckedProviderNames(providers) }] : [],
    ),
    resolve,
  );
  return [summary, note].filter((line) => line !== null).join("\n") || null;
}

/** Updates every machine's providers at once. */
export async function updateProvidersOn(
  machines: ReadonlyArray<ProviderUpdateMachine>,
  updateProvider: (target: {
    readonly environmentId: EnvironmentId;
    readonly input: {
      readonly provider: ProviderDriverKind;
      readonly instanceId: ProviderInstanceId;
      readonly updateTarget?: "runtime";
    };
  }) => Promise<ProviderUpdateRun["result"]>,
  onMachineFinished?: (
    environmentId: EnvironmentId,
    runs: ReadonlyArray<ProviderUpdateRun>,
  ) => void,
): Promise<ReadonlyArray<ProviderUpdateRun>> {
  const batches = await Promise.all(
    machines.map(async ({ environmentId, label, candidates }) => {
      const runs = await Promise.all(
        candidates.map(
          async ({ driver, instanceId, updateTarget }): Promise<ProviderUpdateRun> => ({
            environmentId,
            machineLabel: label,
            driver,
            instanceId,
            ...(updateTarget ? { updateTarget } : {}),
            result: await updateProvider({
              environmentId,
              input: { provider: driver, instanceId, ...(updateTarget ? { updateTarget } : {}) },
            }),
          }),
        ),
      );
      onMachineFinished?.(environmentId, runs);
      return runs;
    }),
  );
  return batches.flat();
}

/** One line on what "Update all" is about to update: "3 updates on Mac mini." */
export function providerUpdateSummary(
  machines: ReadonlyArray<ProviderUpdateMachine>,
  resolve: M = mSource,
): string {
  const count = machines.reduce((total, { candidates }) => total + candidates.length, 0);
  const [only] = machines;
  return resolve(
    machines.length === 1 && only !== undefined
      ? msg`${plural(
          { count },
          {
            one: part`${{ count }} update on ${{ environment: only.label }}.`,
            other: part`${{ count }} updates on ${{ environment: only.label }}.`,
          },
        )}`
      : msg`${plural(
          { count },
          {
            one: part`${{ count }} update on ${{ environments: machines.length }} environments.`,
            other: part`${{ count }} updates on ${{ environments: machines.length }} environments.`,
          },
        )}`,
  );
}
