import { Spinner } from "~/components/ui/spinner";
import { threadSyncLabel } from "../../threadSync";
import type { ThreadSyncPhase } from "@elysiatools/client-runtime/state/threads";
import { useMessages } from "gt-react";
import { ComposerBanner } from "./ComposerBanner";

export function ComposerActivityRow({ phase }: { readonly phase: ThreadSyncPhase }) {
  const m = useMessages();
  return (
    <ComposerBanner.Row>
      <ComposerBanner.Icon>
        <Spinner />
      </ComposerBanner.Icon>
      <ComposerBanner.Content>
        <span
          className="shrink-0 whitespace-nowrap text-muted-foreground"
          data-composer-sync-status={phase}
          role="status"
        >
          {threadSyncLabel(phase, m)}
        </span>
      </ComposerBanner.Content>
    </ComposerBanner.Row>
  );
}
