import * as Schema from "effect/Schema";
import { msg, type M } from "gt-i18n";
import { relayRequestFailureDetail } from "./errorPresentation.ts";
import * as ManagedRelay from "./managedRelay.ts";
const isRequestFailed = Schema.is(ManagedRelay.ManagedRelayRequestFailedError);
const isRequestTimeout = Schema.is(ManagedRelay.ManagedRelayRequestTimeoutError);
/** One short line for an error toast saying why a Connections request failed. */
export function relayFailureReason(cause: unknown, m: M): string | null {
  for (let current = cause, depth = 0; current instanceof Error && depth < 4; depth += 1) {
    if (isRequestTimeout(current)) return m(msg("Connections timed out. Try again."));
    if (isRequestFailed(current)) {
      if (current.transportFailed)
        return m(msg("Could not reach Connections. Check your network."));
      if (current.relayError) {
        return current.relayError._tag === "RelayInternalError"
          ? m(msg("Connections is unavailable. Try again."))
          : relayRequestFailureDetail(current, m);
      }
      if (current.status === 504) return m(msg("Connections timed out. Try again."));
      if ((current.status ?? 0) >= 500) return m(msg("Connections is unavailable. Try again."));
      return relayRequestFailureDetail(current, m);
    }
    current = current.cause;
  }
  return null;
}
