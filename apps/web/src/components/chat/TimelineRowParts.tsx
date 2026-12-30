import { useGT, useMessages } from "gt-react";
import { createContext, type ReactNode, use } from "react";
import { cn } from "~/lib/utils";
import { type TimestampFormat } from "@elysiatools/contracts/settings";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "../../timestampFormat";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { TimelineRowCtx } from "./timelineRowContext";
import { type ChatMessage } from "../../types";
import { MessageCircleIcon } from "~/icons";
import { Button } from "../ui/button";

export const MESSAGE_HEADING_LEVEL = 3;

/** How headings name the thread owner's messages. Unset, the reader is the owner: "You". */
export const OwnerMessageAuthorContext = createContext<string | undefined>(undefined);

export function MessageAuthorHeading({ children }: { children: string }) {
  return <h3 className="sr-only select-none">{children}</h3>;
}

export function TimelineRowTimestamp({
  createdAt,
  timestampFormat,
  className,
  alwaysVisible = false,
}: {
  createdAt: string;
  timestampFormat: TimestampFormat;
  className?: string;
  alwaysVisible?: boolean;
}) {
  const m = useMessages();
  return (
    <SharedTooltipTrigger
      holdPositionOnExit={!alwaysVisible}
      render={
        <span
          className={cn(
            "pointer-events-none absolute me-1 shrink-0 whitespace-nowrap rounded-md text-muted-foreground text-xs tabular-nums opacity-0 group-hover/timeline-row:pointer-events-auto group-hover/timeline-row:static group-hover/timeline-row:opacity-100 group-focus-within/timeline-row:pointer-events-auto group-focus-within/timeline-row:static group-focus-within/timeline-row:opacity-100",
            alwaysVisible && "pointer-events-auto static opacity-100",
            className,
          )}
        />
      }
      label={formatChatTimestampTooltip(createdAt, timestampFormat, m)}
    >
      {formatDayAwareTimestamp(createdAt, timestampFormat, undefined, undefined, m)}
    </SharedTooltipTrigger>
  );
}

export function ActivityShimmerOverlay({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className="live-activity-focus pointer-events-none absolute inset-y-0 select-none"
    >
      <span className="live-activity-focus-counter block">
        <span className={cn("live-activity-focus-aligned block text-foreground", className)}>
          {children}
        </span>
      </span>
    </span>
  );
}

export const ChannelTopicExpansionCtx = createContext<(() => void) | null>(null);
export function ChannelReplyAction({ message }: { message: ChatMessage }) {
  const gt = useGT();
  const ctx = use(TimelineRowCtx);
  const expandTopic = use(ChannelTopicExpansionCtx);
  if (!ctx.onReply || message.streaming) return null;
  return (
    <Button
      variant="ghost-muted"
      size="icon-xs"
      aria-label={gt`Reply to message`}
      onClick={() => {
        expandTopic?.();
        ctx.onReply?.(message);
      }}
    >
      <MessageCircleIcon className="size-3" />
    </Button>
  );
}
