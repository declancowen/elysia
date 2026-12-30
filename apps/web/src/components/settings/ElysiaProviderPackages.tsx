import { getProviderVersionLabel } from "@elysiatools/client-runtime/provider-status";
import { getProviderVersionAdvisoryPresentation } from "@elysiatools/client-runtime/provider-update";
import type { ServerProvider } from "@elysiatools/contracts/server";
import { useGT, useMessages } from "gt-react";
import { DownloadIcon } from "~/icons";
import { ClaudeAI, ElysiaIcon } from "../Icons";
import { Button } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function ElysiaProviderPackages({
  provider,
  enabled,
  readOnly,
  isUpdating,
  isCheckingUpdates,
  onCheckUpdates,
  onRunCliUpdate,
  onRunRuntimeUpdate,
}: {
  readonly provider: ServerProvider | undefined;
  readonly enabled: boolean;
  readonly readOnly: boolean;
  readonly isUpdating: boolean;
  readonly isCheckingUpdates: boolean;
  readonly onCheckUpdates: (() => void) | undefined;
  readonly onRunCliUpdate: (() => void) | undefined;
  readonly onRunRuntimeUpdate: ((targetVersion: string | undefined) => void) | undefined;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const runtimeAdvisory = getProviderVersionAdvisoryPresentation(
    provider?.runtimeVersionAdvisory,
    provider?.compatibilityAdvisory,
    enabled,
    resolve,
  );
  const cliAdvisory = getProviderVersionAdvisoryPresentation(
    provider?.versionAdvisory,
    undefined,
    enabled,
    resolve,
  );
  const canUpdateRuntime =
    provider?.runtimeVersionAdvisory?.canUpdate &&
    (runtimeAdvisory?.targetVersion
      ? provider.runtimeVersionAdvisory.canInstallVersion
      : provider.compatibilityAdvisory?.latestVersionStatus !== "broken" &&
        provider.compatibilityAdvisory?.latestVersionStatus !== "unsupported");
  const disabled = readOnly || !enabled || isUpdating || isCheckingUpdates;

  return (
    <>
      <SettingsSection title="Claude Code" icon={<ClaudeAI className="size-4" />}>
        <SettingsRow
          title={gt`Version`}
          description={provider?.runtimeUpdateState?.message ?? runtimeAdvisory?.detail}
          control={
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
              <span className="text-xs text-muted-foreground">
                {getProviderVersionLabel(provider?.runtimeVersion) ?? gt`Not installed`}
              </span>
              {onCheckUpdates ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={disabled}
                  aria-label={gt`Check Claude Code for updates`}
                  aria-busy={isCheckingUpdates}
                  onClick={onCheckUpdates}
                >
                  <RefreshIcon refreshing={isCheckingUpdates} />
                  {isCheckingUpdates ? gt`Checking…` : gt`Check for updates`}
                </Button>
              ) : null}
              {onRunRuntimeUpdate && runtimeAdvisory && canUpdateRuntime ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => onRunRuntimeUpdate(runtimeAdvisory.targetVersion ?? undefined)}
                >
                  <DownloadIcon />
                  {runtimeAdvisory.targetVersion
                    ? gt`Install ${{ value: getProviderVersionLabel(runtimeAdvisory.targetVersion) }}`
                    : gt`Update runtime`}
                </Button>
              ) : null}
            </div>
          }
        />
      </SettingsSection>
      <SettingsSection title={gt`Elysia CLI`} icon={<ElysiaIcon className="size-4" />}>
        <SettingsRow
          title={gt`Version`}
          description={provider?.updateState?.message ?? cliAdvisory?.detail}
          control={
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
              <span className="text-xs text-muted-foreground">
                {getProviderVersionLabel(provider?.version) ?? gt`Not installed`}
              </span>
              {onCheckUpdates ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={disabled}
                  aria-label={gt`Check Elysia CLI for updates`}
                  aria-busy={isCheckingUpdates}
                  onClick={onCheckUpdates}
                >
                  <RefreshIcon refreshing={isCheckingUpdates} />
                  {isCheckingUpdates ? gt`Checking…` : gt`Check for updates`}
                </Button>
              ) : null}
              {onRunCliUpdate ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={disabled}
                  onClick={onRunCliUpdate}
                >
                  <DownloadIcon />
                  {isUpdating ? gt`Updating` : gt`Update CLI`}
                </Button>
              ) : null}
            </div>
          }
        />
      </SettingsSection>
    </>
  );
}
