import { useGT } from "gt-react";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CommandId, ThreadId, type ProjectId, type ScopedThreadRef } from "@elysiatools/contracts";
import { settlePromise, squashAtomCommandFailure } from "@elysiatools/client-runtime/state/runtime";
import { useAtomCommand } from "~/state/use-atom-command";
import { readLocalApi } from "~/localApi";
import { randomUUID } from "~/lib/utils";
import { projectEnvironment } from "~/state/projects";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useConversationTabsStore } from "~/conversationTabsStore";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Trash2Icon } from "~/icons";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import { toastManager } from "../ui/toast";
import { Button } from "../ui/button";

export interface AgentChatResetTarget {
  projectId: ProjectId;
  threadRef: ScopedThreadRef;
  name: string;
  channel: boolean;
}

export function ClearAgentChatButton({
  target,
  iconOnly = false,
  onCleared,
}: {
  target: AgentChatResetTarget;
  iconOnly?: boolean;
  onCleared?: () => void;
}) {
  const gt = useGT();
  const reset = useAtomCommand(projectEnvironment.resetAgent, { reportFailure: false });
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [request] = useState(() => ({
    commandId: CommandId.make(randomUUID()),
    threadId: ThreadId.make(`agent-${randomUUID()}`),
  }));
  const clear = async () => {
    const api = readLocalApi();
    if (!api || pending) return;
    setPending(true);
    await settlePromise(async () => {
      const confirmed = await api.dialogs.confirm(
        gt(
          "Reset {value} {name}?\n\nThis removes the {valueValue}''s conversation and saved memory and starts it over. This cannot be undone.{valueValueValue}",
          {
            value: target.channel ? "channel" : "agent",
            name: target.name,
            valueValue: target.channel ? "channel" : "agent",
            valueValueValue: target.channel
              ? " Member agents keep their separate chats and memories."
              : "",
          },
        ),
        { variant: "destructive" },
      );
      if (!confirmed) return;
      const result = await reset({
        environmentId: target.threadRef.environmentId,
        input: {
          ...request,
          projectId: target.projectId,
          previousThreadId: target.threadRef.threadId,
        },
      });
      if (result._tag === "Failure")
        throw new Error("Could not reset the conversation. Try again.");
      const nextRef = {
        environmentId: target.threadRef.environmentId,
        threadId: result.value.threadId,
      };
      useComposerDraftStore.getState().clearDraftThread(target.threadRef);
      useConversationTabsStore
        .getState()
        .retarget(
          { kind: "server", threadRef: target.threadRef },
          { kind: "server", threadRef: nextRef },
        );
      if (onCleared) onCleared();
      else
        await navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(nextRef),
        });
    })
      .then((result) => {
        if (result._tag === "Failure") {
          const error = squashAtomCommandFailure(result);
          toastManager.add({
            type: "error",
            title: gt("Could not reset {value}", { value: target.channel ? "channel" : "agent" }),
            description: error instanceof Error ? error.message : gt("Try again."),
          });
        }
      })
      .finally(() => {
        setPending(false);
      });
  };
  const label = target.channel ? "Reset channel" : "Reset agent";
  const button = (
    <Button
      variant="ghost"
      size={iconOnly ? "icon-xs" : "sm"}
      aria-label={label}
      disabled={pending}
      onClick={() => void clear()}
    >
      <Trash2Icon className="size-4" />
      {iconOnly ? null : pending ? gt("Resetting…") : label}
    </Button>
  );
  return iconOnly ? (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  ) : (
    button
  );
}
