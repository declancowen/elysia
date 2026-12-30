import { msg, useMessages } from "gt-react";

import { useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "@effect/atom-react";
import { useEffect, useRef, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useEnvironments } from "~/state/environments";
import { isDesktopLocalConnectionTarget } from "~/connection/desktopLocal";
import {
  providerUpdateCheckAtom,
  useDismissedProviderUpdateNotificationKeys,
} from "../providerUpdateDismissal";
import { ProviderUpdateEnvironmentRows } from "./ProviderUpdateEnvironmentRows";
import { useLocalEnvironmentUpdateGroups } from "./ProviderUpdateLaunchNotification.environments";
import {
  canOfferProviderUpdate,
  collectProviderUpdateCandidates,
  environmentGroupsWithUpdates,
  getProviderUpdateInitialToastView,
  localEnvironmentUpdateNotificationKey,
  matchesProviderUpdateCheck,
  providerUpdateNotificationKey,
} from "./ProviderUpdateLaunchNotification.logic";
import { ProviderUpdatePrimaryNotification } from "./ProviderUpdatePrimaryNotification";
import { ProviderUpdateToastIcon } from "./ProviderUpdateToastIcon";
import { stackedThreadToast, toastManager } from "./ui/toast";

function useHasLocalSecondaryEnvironment(): boolean {
  const { environments } = useEnvironments();
  return environments.some((environment) =>
    isDesktopLocalConnectionTarget(environment.entry.target),
  );
}

export function ProviderUpdateLaunchNotification() {
  const hasLocalSecondary = useHasLocalSecondaryEnvironment();

  return hasLocalSecondary ? (
    <ProviderUpdateEnvironmentsNotification />
  ) : (
    <ProviderUpdatePrimaryNotification />
  );
}

const seenProviderUpdateNotificationKeys = new Set<string>();
type ProviderUpdateToastId = ReturnType<typeof toastManager.add>;

// While a local backend (e.g. WSL) is still connecting, defer the popover so it
// reflects every environment. Cap the wait so a stuck or failed backend can't
// suppress the primary's updates indefinitely.
const SETTLING_GRACE_MS = 30_000;

function ProviderUpdateEnvironmentsNotification() {
  const m = useMessages();
  const navigate = useNavigate();
  const { groups, isAnySettling } = useLocalEnvironmentUpdateGroups();
  const { dismissedNotificationKeys, dismissNotificationKey } =
    useDismissedProviderUpdateNotificationKeys();
  const manualCheck = useAtomValue(providerUpdateCheckAtom);
  const handledCheck = useRef<typeof manualCheck>(null);

  const activeToastRef = useRef<{
    readonly toastId: ProviderUpdateToastId;
    readonly key: string;
  } | null>(null);
  // Whether the user has triggered an update from the current toast. Until they
  // do, the prompt is replaced when the available updates change; afterward it
  // is kept so in-progress rows are not torn down.
  const hasInteractedRef = useRef(false);

  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Close the imperative toast-manager resource when its React owner unmounts.
  useEffect(() => {
    return () => {
      if (activeToastRef.current !== null) {
        toastManager.close(activeToastRef.current.toastId);
        activeToastRef.current = null;
      }
    };
  }, []);

  const updateGroups = environmentGroupsWithUpdates(groups);
  const notificationKey = localEnvironmentUpdateNotificationKey(groups);
  const candidateUnion = collectProviderUpdateCandidates(
    updateGroups.flatMap((group) => group.candidates),
  );

  const [settleGraceElapsed, setSettleGraceElapsed] = useState(false);
  // The grace period restarts with the next settling phase.
  if (!isAnySettling && settleGraceElapsed) {
    setSettleGraceElapsed(false);
  }
  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Bound the external environment connection phase with a cancellable wall-clock timer.
  useEffect(() => {
    if (!isAnySettling) return;
    const timer = setTimeout(() => setSettleGraceElapsed(true), SETTLING_GRACE_MS);
    return () => clearTimeout(timer);
  }, [isAnySettling]);
  const isGated = isAnySettling && !settleGraceElapsed;

  const openProviderSettings = () => {
    const active = activeToastRef.current;
    if (active !== null) {
      toastManager.close(active.toastId);
      activeToastRef.current = null;
    }
    void navigate({ to: "/settings/providers" });
  };

  // The toast closes long after the effect that opened it, so it dismisses the key
  // the updates have moved to by then.
  const dismissPrompt = useStableCallback(() => {
    if (notificationKey) {
      dismissNotificationKey(notificationKey);
    }
    activeToastRef.current = null;
  });

  // oxlint-disable-next-line elysia/no-unreasoned-state-sync -- Reconcile server update snapshots and dismissal storage with the imperative toast manager.
  useEffect(() => {
    const checkedManually = updateGroups.some((group) =>
      matchesProviderUpdateCheck(
        manualCheck,
        handledCheck.current,
        group.environmentId,
        providerUpdateNotificationKey(group.candidates),
      ),
    );
    const active = activeToastRef.current;
    if (checkedManually && active?.key === notificationKey) handledCheck.current = manualCheck;
    const canShowPrompt =
      !isGated &&
      canOfferProviderUpdate({
        key: notificationKey,
        manuallyChecked: checkedManually,
        dismissedKeys: dismissedNotificationKeys,
        seenKeys: seenProviderUpdateNotificationKeys,
      });

    if (
      active &&
      active.key !== notificationKey &&
      !hasInteractedRef.current &&
      (notificationKey === null || !isGated)
    ) {
      toastManager.close(active.toastId);
      activeToastRef.current = null;
    }

    if (!notificationKey || !canShowPrompt || activeToastRef.current !== null) {
      return;
    }

    seenProviderUpdateNotificationKeys.add(notificationKey);
    if (checkedManually) handledCheck.current = manualCheck;
    hasInteractedRef.current = false;

    const toastId = toastManager.add(
      stackedThreadToast({
        type: "warning",
        title: getProviderUpdateInitialToastView({
          updateProviders: candidateUnion,
          oneClickProviders: candidateUnion,
        }).title,
        description: (
          <ProviderUpdateEnvironmentRows
            onInteract={() => {
              hasInteractedRef.current = true;
            }}
          />
        ),
        timeout: 0,
        actionProps: {
          children: m(msg("Settings")),
          onClick: openProviderSettings,
        },
        actionVariant: "outline",
        data: {
          position: "bottom-right",
          hideCopyButton: true,
          leadingIcon: <ProviderUpdateToastIcon providers={candidateUnion} />,
          onClose: dismissPrompt,
        },
      }),
    );
    activeToastRef.current = { toastId, key: notificationKey };
  }, [
    m,
    notificationKey,
    manualCheck,
    updateGroups,
    isGated,
    candidateUnion,
    dismissedNotificationKeys,
    dismissPrompt,
    openProviderSettings,
  ]);

  return null;
}
