import { type DesktopBridge } from "@elysiatools/contracts/ipc";
import { getMessages, msg, type M } from "gt-react";
import { toastManager } from "./ui/toast";
type DesktopUpdateShell = Pick<DesktopBridge, "openExternal">;
export async function openDesktopUpdateReleaseNotes(
  shell: DesktopUpdateShell | undefined,
  releaseUrl: string,
): Promise<void> {
  try {
    if (shell && (await shell.openExternal(releaseUrl))) return;
  } catch {}
  toastManager.add({
    type: "error",
    title: (await getMessages())(msg("Unable to open release notes")),
  });
}
export function showDesktopUpdateDownloadedToast(m: M): void {
  toastManager.add({
    type: "success",
    title: m(msg("Update ready")),
    description: m(msg("Restart Elysia to install.")),
    data: { position: "bottom-right" },
  });
}
