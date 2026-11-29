import { type DesktopBridge, type DesktopUpdateState } from "@elysiatools/contracts";
import { msg } from "gt-react";

import { m } from "../i18n/messages";
import { toastManager } from "./ui/toast";

type DesktopUpdateShell = Pick<DesktopBridge, "openExternal">;

export async function openDesktopUpdateReleaseNotes(
  shell: DesktopUpdateShell | undefined,
  releaseUrl: string,
): Promise<void> {
  try {
    if (shell && (await shell.openExternal(releaseUrl))) return;
  } catch {}
  toastManager.add({ type: "error", title: m(msg("Unable to open release notes")) });
}

export function showDesktopUpdateDownloadedToast(
  _shell?: DesktopUpdateShell,
  _state?: DesktopUpdateState,
): void {
  toastManager.add({
    type: "success",
    title: m(msg("Update ready")),
    description: m(msg("Restart Elysia to install.")),
    data: { position: "bottom-right" },
  });
}
