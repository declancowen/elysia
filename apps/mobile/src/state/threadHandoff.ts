import { useAtomValue } from "@effect/atom-react";
import { offersLinkedEnvironments } from "@elysiatools/client-runtime/link-request";
import { createThreadHandoffEnvironmentAtoms } from "@elysiatools/client-runtime/state/peerLinks";
import { CONNECTIONS_ENABLED, type EnvironmentId } from "@elysiatools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { environmentServerConfigsAtom } from "./server";

export const threadHandoffEnvironment = createThreadHandoffEnvironmentAtoms(connectionAtomRuntime);

/** Whether `environmentId` offers links and this app may move its threads over one. */
export function useCanMoveThreads(environmentId: EnvironmentId | null): boolean {
  const permitted = useAtomValue(threadHandoffEnvironment.start.permissionAtom(environmentId));
  return useAtomValue(
    environmentServerConfigsAtom,
    (configs) =>
      CONNECTIONS_ENABLED &&
      permitted &&
      offersLinkedEnvironments(environmentId === null ? undefined : configs.get(environmentId)),
  );
}
