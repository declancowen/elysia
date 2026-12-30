import { toServerClock } from "@elysiatools/client-runtime/clock";
import type { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { formatWholeSecondsDuration } from "@elysiatools/shared/orchestrationTimingCopy";
import type { M } from "gt-react";

export function formatWorkingTimerNow(
  startIso: string,
  environmentId: EnvironmentId,
  m: M,
): string {
  const startedAtMs = Date.parse(startIso);
  return formatWholeSecondsDuration(toServerClock(environmentId, Date.now()) - startedAtMs, m);
}
