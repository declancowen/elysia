import type { ContextMenuItem, ContextMenuSource } from "@elysiatools/contracts/ipc";
import {
  type SourceControlDefinition,
  UNKNOWN_SOURCE_CONTROL_CLIENT,
} from "@elysiatools/client-runtime/source-control-clients";

import { type M, mSource, getMessages, msg } from "gt-react";

import { SINGLE_PROVIDER_UI } from "@elysiatools/contracts/forkPolicy";
import { showContextMenuFallback } from "../../contextMenuFallback";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import type { MessageResolver } from "~/i18n/messages";
import { readLocalApi } from "~/localApi";
import { toastManager } from "../ui/toast";

export type PullRequestLinkContextMenuAction = "copy-link" | "open-external" | "open-new-tab";

export const openOnHostLabel = (
  host: SourceControlDefinition,
  resolve: MessageResolver = mSource,
): string =>
  host === UNKNOWN_SOURCE_CONTROL_CLIENT
    ? resolve(msg("Open on host"))
    : resolve(msg`Open on ${{ host: host.label }}`);

function pullRequestLinkContextMenuItems(
  openLabel: string,
  openInNewTab: boolean,
  m: M,
): readonly ContextMenuItem<PullRequestLinkContextMenuAction>[] {
  return [
    ...(openInNewTab
      ? [{ id: "open-new-tab" as const, label: m(msg("Open in new tab")), icon: "open-new-tab" }]
      : []),
    { id: "copy-link", label: m(msg("Copy link")), icon: "copy", separatorBefore: openInNewTab },
    { id: "open-external", label: openLabel, icon: "open-new-tab" },
  ];
}

export async function showPullRequestLinkContextMenu({
  url,
  openLabel,
  position,
  onOpenInNewTab,
  source,
}: {
  readonly onOpenInNewTab?: () => void;
  readonly url: string;
  readonly openLabel: string;
  readonly position: { readonly x: number; readonly y: number };
  readonly source: ContextMenuSource;
}): Promise<void> {
  const m = await getMessages();
  const api = readLocalApi();
  if (!api) return;
  let action: PullRequestLinkContextMenuAction | null = null;
  try {
    const showMenu = SINGLE_PROVIDER_UI ? showContextMenuFallback : api.contextMenu.show;
    action = await showMenu(
      pullRequestLinkContextMenuItems(openLabel, Boolean(onOpenInNewTab), m),
      position,
      source,
    );
  } catch {
    return;
  }
  try {
    if (action === "open-new-tab") onOpenInNewTab?.();
    else if (action === "copy-link")
      await writeTextToClipboard(url, {
        target: "link",
        unavailableMessage: msg("Clipboard API is unavailable while copying link."),
        failureMessage: msg("Failed to copy link to the clipboard."),
      });
    else if (action === "open-external") await api.shell.openExternal(url);
  } catch {
    toastManager.add({
      type: "error",
      title:
        action === "copy-link"
          ? m(msg("Could not copy the link"))
          : m(msg("Could not open the link")),
    });
  }
}
