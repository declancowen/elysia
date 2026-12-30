import type { ScopedThreadRef } from "@elysiatools/contracts/environment";
import { offersLinkedEnvironments } from "@elysiatools/client-runtime/link-request";
import { createThreadHandoffEnvironmentAtoms } from "@elysiatools/client-runtime/state/peerLinks";
import type { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import { CONNECTIONS_ENABLED } from "@elysiatools/contracts/forkPolicy";

import { createThreadDialog } from "../components/chat/threadOverlayRetention";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentPresentations } from "./presentation";

export const threadHandoffEnvironment = createThreadHandoffEnvironmentAtoms(connectionAtomRuntime);

/** Whether `environmentId` offers links and this client may move its threads over one. */
export const canMoveThreadsAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(
    (get) =>
      CONNECTIONS_ENABLED &&
      offersLinkedEnvironments(
        get(environmentPresentations.serverConfigsAtom).get(environmentId),
      ) &&
      get(threadHandoffEnvironment.start.permissionAtom(environmentId)),
  ).pipe(Atom.withLabel(`thread-handoff:available:${environmentId}`)),
);

export function readCanMoveThreads(environmentId: EnvironmentId): boolean {
  return appAtomRegistry.get(canMoveThreadsAtom(environmentId));
}

export const threadHandoffDialog = createThreadDialog("thread-handoff:dialog-thread");
export function openThreadHandoffDialog(threadRef: ScopedThreadRef): void {
  if (readCanMoveThreads(threadRef.environmentId)) threadHandoffDialog.open(threadRef);
}

/** Failed moves this client closed, hidden until the environment clears them. */
export const dismissedThreadHandoffsAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(
  Atom.keepAlive,
  Atom.withLabel("thread-handoff:dismissed"),
);
