import { useServerConfigs } from "~/state/entities";
import { useManagedPolicy } from "../state/managedPolicy";
import { environmentPresentations } from "../state/presentation";
import { ManagedControl } from "./ManagedPolicy";
import { thrownErrorMessage } from "@elysiatools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import {
  AuthEnvironmentMaintainScope,
  sessionGrantsScope,
  type AuthSessionState,
} from "@elysiatools/contracts/auth";
import type { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import type {
  ServerInstallation,
  ServerSelfUpdateCapability,
} from "@elysiatools/contracts/environment";
import type { DesktopUpdateChannel } from "@elysiatools/contracts/ipc";
import { managedUpdatesDenial } from "@elysiatools/client-runtime/contract-labels";
import type * as AsyncResult from "effect/reactivity/AsyncResult";
import { environmentSession } from "~/state/session";
import {
  refusedUpdateReason,
  serverUpdateFailureText,
  splitMoreInfoLink,
  type ServerUpdateStage,
  type ServerUpdateState,
} from "@elysiatools/client-runtime/state/server";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@elysiatools/client-runtime/state/runtime";
import { CircleArrowUpIcon } from "~/icons";
import { type ComponentProps, useRef, useState, type ReactNode } from "react";
import { type M, mSource, msg, T, useGT, useMessages } from "gt-react";
import type { MessageResolver } from "../i18n/messages";

import { requestConfirmDialog } from "~/confirmDialog";
import { useOpenLink } from "~/browser/useOpenLink";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { serverEnvironment, updateOutdatedServer } from "~/state/server";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useAtomCommand } from "~/state/use-atom-command";
import { manualServerUpdateUrl } from "~/versionSkew";
import { crossesReleaseTrack } from "@elysiatools/shared/cliRelease";
import { Button } from "./ui/button";
import { toastManager } from "./ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

const UPDATE_STAGE_LABELS: Record<ServerUpdateStage, string> = {
  downloading: msg("Downloading…"),
  installing: msg("Downloading…"),
  resuming: msg("Restarting…"),
};
const pendingUpdateEnvironmentIds = new Set<EnvironmentId>();

export function serverUpdateStageLabel(
  stage: ServerUpdateStage,
  resolve: MessageResolver = mSource,
): string {
  return resolve(UPDATE_STAGE_LABELS[stage]);
}

/** Why the environment's policy refuses server updates, read outside render. */
function readUpdatesDenial(environmentId: EnvironmentId, m: M): string | undefined {
  return managedUpdatesDenial(
    appAtomRegistry.get(environmentPresentations.serverConfigsAtom).get(environmentId)
      ?.managedPolicy,
    m,
  );
}

/** Hosts refuse a Stable/Nightly crossing outside a track switch, which checks the database first. */
function refusedCrossing(
  target: {
    readonly selfUpdate: ServerSelfUpdateCapability | null;
    readonly targetVersion: string;
    readonly channel?: DesktopUpdateChannel | undefined;
  },
  serverVersion: string | undefined,
): boolean {
  return (
    target.channel === undefined &&
    target.selfUpdate !== null &&
    serverVersion !== undefined &&
    crossesReleaseTrack(serverVersion, target.targetVersion)
  );
}

function CrossTrackNote() {
  return (
    <span className="text-muted-foreground text-xs">
      <T>Switch tracks in About → Update track</T>
    </span>
  );
}

function updateFailureMessage(error: unknown, m: M): string {
  return thrownErrorMessage(error, m) ?? m(msg("Server update failed."));
}

/** Renders a server update error, turning a trailing `More info: https://...` into a link. */
export function ServerUpdateErrorText({ message }: { readonly message: string }) {
  const { text, moreInfoUrl } = splitMoreInfoLink(message);
  return (
    <>
      {text}
      {moreInfoUrl ? (
        <>
          {" "}
          <a
            href={moreInfoUrl}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            <T>More info</T>
          </a>
        </>
      ) : null}
    </>
  );
}

function serverUpdateErrorToast(title: string, message: string) {
  const { moreInfoUrl } = splitMoreInfoLink(message);
  return {
    type: "error" as const,
    title,
    description: moreInfoUrl ? <ServerUpdateErrorText message={message} /> : message,
    ...(moreInfoUrl ? { data: { copyText: message } } : {}),
  };
}

export interface ServerUpdateTarget {
  readonly environmentId: EnvironmentId;
  readonly serverLabel: string;
  readonly selfUpdate: ServerSelfUpdateCapability | null;
  readonly installation?: ServerInstallation | undefined;
  readonly desktopAppUpdate?: boolean;
  readonly threadContinuation?: boolean | undefined;
  readonly targetVersion: string;
  readonly channel?: DesktopUpdateChannel;
  readonly targetDatabaseMigration?: number;
  readonly trackOnly?: boolean;
  readonly continueThreadsAfterServerUpdate?: boolean;
}
export type PendingServerUpdate = Omit<ServerUpdateTarget, "continueThreadsAfterServerUpdate"> & {
  readonly serverVersion: string;
};
export interface ServerUpdateControl {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}

type UpdateButtonProps = Pick<ComponentProps<typeof Button>, "variant" | "size" | "className"> & {
  readonly label?: string;
  readonly appearance?: "button" | "icon";
};
export type ServerUpdateOutcome =
  | {
      readonly status: "updated" | "skipped";
    }
  | {
      readonly status: "failed";
      readonly message: string;
    };

/** Toasts its success or failure unless `quiet`; never rejects. */
export function useServerUpdate() {
  const m = useMessages();
  const updateServer = useAtomCommand(serverEnvironment.updateServer, { reportFailure: false });
  return async (
    target: ServerUpdateTarget,
    {
      quiet = false,
    }: {
      readonly quiet?: boolean;
    } = {},
  ): Promise<ServerUpdateOutcome> => {
    const { environmentId, serverLabel, selfUpdate, targetVersion } = target;
    const denial = readUpdatesDenial(environmentId, m);
    if (denial !== undefined) {
      if (!quiet)
        toastManager.add({
          type: "error",
          title: m(msg`${{ serverLabel }} not updated`),
          description: denial,
        });
      return { status: "failed", message: denial };
    }
    if (
      !canUpdateServer(appAtomRegistry.get(environmentSession.sessionStateAtom(environmentId))) ||
      pendingUpdateEnvironmentIds.has(environmentId)
    )
      return {
        status: "skipped",
      };
    pendingUpdateEnvironmentIds.add(environmentId);
    const result = await updateServer({
      environmentId,
      input: {
        targetVersion,
        ...(target.channel === undefined ? {} : { channel: target.channel }),
        ...(target.targetDatabaseMigration === undefined
          ? {}
          : { targetDatabaseMigration: target.targetDatabaseMigration }),
        ...(target.threadContinuation && target.continueThreadsAfterServerUpdate
          ? {
              continueRunningThreads: true,
            }
          : {}),
      },
    });
    pendingUpdateEnvironmentIds.delete(environmentId);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return { status: "skipped" };
      const message = updateFailureMessage(squashAtomCommandFailure(result), m);
      if (!quiet) {
        toastManager.add(serverUpdateErrorToast(m(msg`${{ serverLabel }} update failed`), message));
      }
      return {
        status: "failed",
        message,
      };
    }
    if (!quiet) {
      toastManager.add({
        type: "success",
        title: m(msg`${{ serverLabel }} updated`),
        description:
          selfUpdate === "desktop-managed"
            ? m(msg`Desktop app relaunched on ${{ version: result.value.targetVersion }}.`)
            : m(msg`Reconnected on Elysia ${{ version: result.value.targetVersion }}.`),
      });
    }
    return {
      status: "updated",
    };
  };
}
export function ServerUpdatesAction({
  targets,
  label,
  variant = "outline",
  size = "xs",
  className,
}: UpdateButtonProps & {
  readonly targets: ReadonlyArray<ServerUpdateTarget>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const serverConfigs = useAtomValue(environmentPresentations.serverConfigsAtom);
  const update = useServerUpdate();
  const pending = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const eligible = targets.filter(
    (target) =>
      target.selfUpdate !== null &&
      (target.selfUpdate !== "desktop-managed" || target.desktopAppUpdate) &&
      managedUpdatesDenial(serverConfigs.get(target.environmentId)?.managedPolicy, messages) ===
        undefined &&
      refusedUpdateReason(serverConfigs.get(target.environmentId), target.targetVersion) === null &&
      !refusedCrossing(target, serverConfigs.get(target.environmentId)?.environment.serverVersion),
  );
  const handleUpdate = async () => {
    if (pending.current) return;
    pending.current = true;
    setIsPending(true);
    await settlePromise(async () => {
      const available = eligible.filter(
        (target) => !pendingUpdateEnvironmentIds.has(target.environmentId),
      );
      const desktopTargets = available.filter((target) => target.selfUpdate === "desktop-managed");
      if (desktopTargets.length > 0) {
        const confirmed =
          (await requestConfirmDialog(
            gt`Update the Elysia desktop apps on ${{ servers: desktopTargets.map((target) => target.serverLabel).join(", ") }}? They will close and relaunch on those machines.`,
            { initialFocus: "confirm" },
          )) ?? true;
        if (!confirmed) return;
      }
      await Promise.all(available.map((target) => update(target)));
    });
    pending.current = false;
    setIsPending(false);
  };
  return (
    <Button
      size={size}
      variant={variant}
      className={className}
      disabled={isPending || eligible.length === 0}
      onClick={() => void handleUpdate()}
    >
      {label ?? gt`Update all`}
    </Button>
  );
}
export function canUpdateServer(
  result: AsyncResult.AsyncResult<AuthSessionState, unknown>,
): boolean {
  if (result._tag !== "Success" || !result.value.authenticated) return false;
  return sessionGrantsScope(result.value, AuthEnvironmentMaintainScope);
}
export function ServerUpdateProgress({
  state,
}: {
  readonly state: Exclude<
    ServerUpdateState,
    {
      status: "idle";
    }
  >;
}) {
  const messages = useMessages();
  if (state.status === "failed") {
    const { text, moreInfoUrl } = splitMoreInfoLink(serverUpdateFailureText(state, messages));
    return (
      <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-destructive" role="alert">
        <span className="size-1.5 shrink-0 rounded-full bg-destructive" aria-hidden="true" />
        <SharedTooltipTrigger
          render={<span className="min-w-0 truncate">{text}</span>}
          label={text}
        />
        {moreInfoUrl ? (
          <a
            href={moreInfoUrl}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 underline underline-offset-2"
          >
            <T>More info</T>
          </a>
        ) : null}
      </div>
    );
  }
  return (
    <div className="mt-1 flex items-center gap-2 text-xs font-medium text-foreground">
      <span className="size-1.5 shrink-0 rounded-full bg-foreground" aria-hidden="true" />
      <span>{serverUpdateStageLabel(state.stage, messages)}</span>
    </div>
  );
}

/** client-runtime owns self-updates so unmounting during reconnect preserves operation state. */
export function ServerUpdateAction({
  environmentId,
  serverLabel,
  selfUpdate,
  desktopAppUpdate = false,
  threadContinuation = false,
  targetVersion,
  channel,
  targetDatabaseMigration,
  trackOnly,
  label,
  variant = "outline",
  size = "xs",
  className,
  appearance = "button",
  render,
}: Omit<ServerUpdateTarget, "continueThreadsAfterServerUpdate"> &
  UpdateButtonProps & {
    readonly render?: (control: ServerUpdateControl) => ReactNode;
  }) {
  const gt = useGT();
  const messages = useMessages();
  const isDesktopAppUpdate = selfUpdate === "desktop-managed";
  const unsupportedDesktopUpdate = isDesktopAppUpdate && !desktopAppUpdate;
  const serverConfig = useServerConfigs().get(environmentId);
  const serverVersion = serverConfig?.environment.serverVersion;
  const refusal = refusedUpdateReason(serverConfig, targetVersion);
  const sessionStateAtom = environmentSession.sessionStateAtom(environmentId);
  const canUpdate = useAtomValue(sessionStateAtom, canUpdateServer);
  const updatesDenial = managedUpdatesDenial(useManagedPolicy(environmentId), messages);
  const continueThreadsAfterServerUpdate = useEnvironmentSettings(
    environmentId,
    (settings) => settings.continueThreadsAfterServerUpdate,
  );
  const update = useServerUpdate();
  const openLink = useOpenLink(null);
  const handleUpdate = async () => {
    if (
      unsupportedDesktopUpdate ||
      !canUpdateServer(appAtomRegistry.get(sessionStateAtom)) ||
      pendingUpdateEnvironmentIds.has(environmentId)
    ) {
      return;
    }
    if (isDesktopAppUpdate) {
      const confirmed =
        (await requestConfirmDialog(
          gt`Update the Elysia desktop app that runs the ${{ serverLabel }}? It will close and relaunch on that machine.`,
          { initialFocus: "confirm" },
        )) ?? true;
      if (!confirmed) {
        return;
      }
    }
    if (!canUpdateServer(appAtomRegistry.get(sessionStateAtom))) return;
    await update({
      environmentId,
      serverLabel,
      selfUpdate,
      desktopAppUpdate,
      threadContinuation,
      targetVersion,
      continueThreadsAfterServerUpdate,
      ...(channel === undefined ? {} : { channel }),
      ...(targetDatabaseMigration === undefined ? {} : { targetDatabaseMigration }),
      ...(trackOnly === undefined ? {} : { trackOnly }),
    });
  };
  const manualUrl = selfUpdate === null ? manualServerUpdateUrl(targetVersion) : null;
  const actionLabel = unsupportedDesktopUpdate
    ? "Update the desktop app on"
    : manualUrl !== null
      ? "Download Elysia update"
      : (label ?? gt({ context: "verb, updates the server" })`Update`);
  const onClick =
    manualUrl !== null
      ? () =>
          void openLink(manualUrl).catch((error) =>
            toastManager.add({
              type: "error",
              title: gt`Could not open Elysia release`,
              description: updateFailureMessage(error, messages),
            }),
          )
      : () => void handleUpdate();
  const disabled =
    updatesDenial !== undefined ||
    refusal !== null ||
    unsupportedDesktopUpdate ||
    (manualUrl === null && !canUpdate);
  if (render)
    return render({
      label: actionLabel,
      disabled,
      onClick,
    });

  if (updatesDenial !== undefined) {
    return appearance === "icon" ? (
      <ManagedControl reason={updatesDenial}>
        <Button size="icon-xs" variant="ghost-muted" aria-label={updatesDenial} disabled>
          <CircleArrowUpIcon className="size-3.5" />
        </Button>
      </ManagedControl>
    ) : (
      <span className="text-muted-foreground text-xs">{updatesDenial}</span>
    );
  }

  if (refusal !== null) {
    const { text } = splitMoreInfoLink(refusal);
    return appearance === "icon" ? (
      <ManagedControl reason={text}>
        <Button size="icon-xs" variant="ghost-muted" aria-label={text} disabled>
          <CircleArrowUpIcon className="size-3.5" />
        </Button>
      </ManagedControl>
    ) : (
      <span className="text-muted-foreground text-xs">
        <ServerUpdateErrorText message={refusal} />
      </span>
    );
  }

  if (selfUpdate === "desktop-managed" && !desktopAppUpdate) {
    return (
      <span className="text-muted-foreground text-xs">
        <T>Update the desktop app on that machine to update this server.</T>
      </span>
    );
  }
  if (refusedCrossing({ selfUpdate, targetVersion, channel }, serverVersion)) {
    return <CrossTrackNote />;
  }

  if (appearance === "icon") {
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              className={className}
              aria-label={`${actionLabel} for ${serverLabel}`}
              disabled={disabled}
              onClick={onClick}
            />
          }
        >
          <CircleArrowUpIcon className="size-3.5" />
        </TooltipTrigger>
        <TooltipPopup side="top">{updatesDenial ?? actionLabel}</TooltipPopup>
      </Tooltip>
    );
  }
  return (
    <ManagedControl reason={updatesDenial}>
      <Button
        size={size}
        variant={variant}
        className={className}
        disabled={disabled}
        onClick={onClick}
      >
        {actionLabel}
      </Button>
    </ManagedControl>
  );
}

/** Read the host descriptor's version because the host never delivers server config. */
export function OutdatedServerUpdateAction({
  environmentId,
  serverLabel,
  fromVersion,
  targetVersion,
  switchedOn,
  label,
}: {
  readonly environmentId: EnvironmentId;
  readonly serverLabel: string;
  readonly fromVersion: string | undefined;
  readonly targetVersion: string;
  readonly switchedOn: boolean;
  readonly label?: string;
}) {
  const m = useMessages();
  const gt = useGT();
  const update = useAtomCommand(updateOutdatedServer, { reportFailure: false });
  const handleUpdate = async () => {
    if (pendingUpdateEnvironmentIds.has(environmentId)) return;
    pendingUpdateEnvironmentIds.add(environmentId);
    const result = await update({
      environmentId,
      input: {
        targetVersion,
      },
      ...(fromVersion === undefined
        ? {}
        : {
            fromVersion,
          }),
    });
    pendingUpdateEnvironmentIds.delete(environmentId);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      toastManager.add(
        serverUpdateErrorToast(
          m(msg`${{ serverLabel }} update failed`),
          updateFailureMessage(squashAtomCommandFailure(result), m),
        ),
      );
      return;
    }
    toastManager.add({
      type: "success",
      title: m(msg`${{ serverLabel }} updated`),
      ...(switchedOn
        ? { description: m(msg`Reconnected on Elysia ${{ version: result.value.targetVersion }}.`) }
        : {}),
    });
  };
  return (
    <Button size="xs" variant="outline" onClick={() => void handleUpdate()}>
      {label ?? gt({ context: "verb, updates the server" })`Update`}
    </Button>
  );
}
