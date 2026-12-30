import * as Workspace from "@elysiatools/client-runtime/state/workspace";

import { mSource } from "gt-react-native";
import type { WorkspaceState } from "../../state/workspaceModel";

export type { WorkspaceConnectionStatusPresentation } from "@elysiatools/client-runtime/state/workspace";

export function workspaceConnectionStatusPresentation(
  state: WorkspaceState,
  resolve = mSource,
  syncingRows = false,
  quietSync = false,
) {
  return Workspace.workspaceConnectionStatusPresentation(state, resolve, syncingRows, quietSync);
}
