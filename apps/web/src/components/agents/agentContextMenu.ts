import { getMessages, msg } from "gt-react";

import { SINGLE_PROVIDER_UI } from "@elysiatools/contracts/forkPolicy";
import type { ScopedProjectRef } from "@elysiatools/contracts/environment";
import { showContextMenuFallback } from "../../contextMenuFallback";
import { readLocalApi } from "../../localApi";
import { toastManager } from "../ui/toast";
import { openAgentDialog } from "./agentDialogStore";

export async function showAgentContextMenu(
  projectRef: ScopedProjectRef,
  position: { x: number; y: number },
  channel = false,
  onOpenInNewTab?: () => Promise<boolean>,
) {
  const m = await getMessages();
  const api = readLocalApi();
  if (!api) return false;
  try {
    const show = SINGLE_PROVIDER_UI ? showContextMenuFallback : api.contextMenu.show;
    const action = await show(
      [
        ...(SINGLE_PROVIDER_UI && onOpenInNewTab
          ? [{ id: "open-new-tab", label: m(msg("Open in new tab")), icon: "open-new-tab" }]
          : []),
        {
          id: "edit-agent",
          label: channel ? m(msg("Edit channel")) : m(msg("Edit agent")),
          icon: "edit-03",
        },
      ],
      position,
    );
    if (action === "open-new-tab") return (await onOpenInNewTab?.()) ?? false;
    if (action === "edit-agent") {
      openAgentDialog(projectRef);
      return true;
    }
  } catch {
    toastManager.add({
      type: "error",
      title: m(msg("Could not open agent actions")),
      description: m(msg("Try again.")),
    });
  }
  return false;
}
