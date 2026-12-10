import { T } from "gt-react";
import { useGT } from "gt-react";
import { useMessages } from "gt-react";
import { ReadAloudButton } from "./ReadAloudButton";
import { toastReadAloudError } from "./ReadAloudButton";
import { clearReadAloudHover } from "../../speech/readAloudHighlight";
import { hoverReadAloudWord } from "../../speech/readAloudHighlight";
import { jumpReadAloudOnClick } from "../../speech/readAloudHighlight";
import { readAloudHighlightRoot } from "../../speech/readAloudHighlight";
import { useUiStateStore } from "~/uiStateStore";
import { shouldPreserveAssistantLineBreaks } from "@elysiatools/shared/assistantInsights";
import { MessageId, type TurnItemId, type RunId } from "@elysiatools/contracts";
import { canForkProjectedAssistantItem } from "@elysiatools/client-runtime/state/thread-workflows";
import { agentWorkingDirectories } from "@elysiatools/client-runtime/workspace-basename-lookup";

import { use, useState, memo } from "react";
import { type ChatMessage, type TurnDiffSummary } from "../../types";
import ChatMarkdown from "../ChatMarkdown";
import { GitForkIcon, ReplyIcon } from "~/icons";
import { captureAssistantMessageOpening } from "~/lib/assistantTextSelection";
import { responseContextRecord } from "~/lib/composerContextRecords";
import {
  ChannelReplyAction,
  MESSAGE_HEADING_LEVEL,
  MessageAuthorHeading,
} from "./TimelineRowParts";
import { WorkspaceItemContextChip } from "../WorkspaceItemContextChip";
import { AgentMessageBubble } from "../agents/AgentMessageBubble";
import { AgentAvatar } from "../agents/AgentAvatar";
import { scopeProjectRef, scopeThreadRef } from "@elysiatools/client-runtime/environment";
import { Button } from "../ui/button";
import { ProposedPlanCard } from "./ProposedPlanCard";
import { HtmlRenderFrame } from "./HtmlRenderFrame";
import { McpAppFrame } from "./McpAppFrame";
import { ChangedFilesCard } from "./ChangedFilesTree";
import { useFileContextMenuHandler } from "../../fileContextMenu";
import {
  useAssistantMessageText,
  useProject,
  useThreadShell,
  readResponseSubagents,
  readThreadTurnItems,
} from "../../state/entities";
import { MessageCopyButton } from "./MessageCopyButton";
import { AssistantCitationSource } from "./AssistantCitationSource";
import { resolveAssistantMessageCopyState } from "./MessagesTimeline.logic";
import { cn } from "~/lib/utils";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "../../timestampFormat";
import { useV2ItemSupport } from "../../state/v2ItemSupport";
import { TimelineRowCtx, TimelineRowActivityCtx, type TimelineRow } from "./timelineRowContext";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function AssistantTimelineRow({
  row,
}: {
  row: Extract<
    TimelineRow,
    {
      kind: "message";
    }
  >;
}) {
  const ctx = use(TimelineRowCtx);
  const sender = useThreadShell(
    row.message.senderThreadId && ctx.threadRef
      ? scopeThreadRef(ctx.threadRef.environmentId, row.message.senderThreadId)
      : null,
  );
  const channelAgentProjectId = ctx.channel
    ? ctx.runs.find((run) => run.id === row.message.runId)?.channelAgentProjectId
    : undefined;
  const senderProject = useProject(
    ctx.threadRef && (channelAgentProjectId || sender)
      ? scopeProjectRef(ctx.threadRef.environmentId, channelAgentProjectId ?? sender!.projectId)
      : null,
  );
  const senderProfile = senderProject?.agentProfile;
  const gt = useGT();
  // The timeline holds a streaming message's row while only its text grows.
  const liveText = useAssistantMessageText(
    row.message.streaming ? ctx.threadRef : null,
    row.projectedItem?.item.id,
  );
  const text = liveText ?? row.message.text;
  const readAloudId = `${ctx.routeThreadKey}:${row.message.id}`;
  const messageText =
    !row.message.streaming && !row.suppressEmptyResponse && text.trim().length === 0
      ? gt`(empty response)`
      : text;

  const taskSummary = ctx.agentAvatar && /^\*\*Task:\*\*\s*/i.test(messageText);
  return (
    <>
      <div className="relative min-w-0 px-1 py-0.5 [--chat-foreground:light-dark(#000,#fff)] text-chat-foreground">
        {!ctx.agentAvatar && !senderProfile && <MessageAuthorHeading>Elysia</MessageAuthorHeading>}
        <div
          data-thread-find-text="true"
          ref={readAloudHighlightRoot(readAloudId)}
          onMouseMove={(event) => hoverReadAloudWord(readAloudId, event.nativeEvent)}
          onMouseLeave={() => clearReadAloudHover(readAloudId)}
          onClick={(event) => {
            const reading = jumpReadAloudOnClick(readAloudId, text, event.nativeEvent);
            if (reading)
              void reading.then(() => toastReadAloudError(readAloudId, gt`Could not read aloud`));
          }}
        >
          <AssistantCitationSource
            messageId={row.message.id}
            {...(ctx.threadRef
              ? {
                  threadRef: ctx.threadRef,
                }
              : {})}
            itemKey={row.id}
            request={ctx.citationRequest}
            listRef={ctx.listRef}
          >
            {senderProfile && ctx.channel ? (
              <>
                <AgentAvatar
                  avatar={senderProfile.avatar}
                  working={row.message.streaming}
                  className="absolute right-full top-1 mr-4 size-3 sm:mr-5 sm:size-5"
                />
                <p className="mb-1 text-sm font-medium text-foreground">{senderProject.title}</p>
                <ChatMarkdown
                  previewMarkdownFences
                  renderInsights
                  agentDirectories={() =>
                    ctx.threadRef && row.projectedItem
                      ? agentWorkingDirectories(
                          readThreadTurnItems(ctx.threadRef),
                          row.projectedItem,
                        )
                      : []
                  }
                  streamingId={row.message.id}
                  text={messageText}
                  cwd={ctx.markdownCwd}
                  threadRef={ctx.threadRef ?? undefined}
                  isStreaming={Boolean(row.message.streaming)}
                  lineBreaks={shouldPreserveAssistantLineBreaks(messageText)}
                  headingLevelOffset={MESSAGE_HEADING_LEVEL}
                  onImageExpand={ctx.onImageExpand}
                />
              </>
            ) : senderProfile ? (
              <AgentMessageBubble avatar={senderProfile.avatar} bubble={false}>
                <p className="mb-1 text-sm font-medium text-foreground">{senderProject.title}</p>
                <ChatMarkdown
                  previewMarkdownFences
                  renderInsights
                  agentDirectories={() =>
                    ctx.threadRef && row.projectedItem
                      ? agentWorkingDirectories(
                          readThreadTurnItems(ctx.threadRef),
                          row.projectedItem,
                        )
                      : []
                  }
                  streamingId={row.message.id}
                  text={messageText}
                  cwd={ctx.markdownCwd}
                  threadRef={ctx.threadRef ?? undefined}
                  isStreaming={Boolean(row.message.streaming)}
                  lineBreaks={shouldPreserveAssistantLineBreaks(messageText)}
                  headingLevelOffset={MESSAGE_HEADING_LEVEL}
                  onImageExpand={ctx.onImageExpand}
                />
              </AgentMessageBubble>
            ) : taskSummary ? (
              <AgentMessageBubble avatar={ctx.agentAvatar} working={row.message.streaming}>
                <ChatMarkdown
                  previewMarkdownFences
                  text={messageText.replace(/^\*\*Task:\*\*\s*/i, "")}
                  cwd={ctx.markdownCwd}
                  threadRef={ctx.threadRef ?? undefined}
                  isStreaming={Boolean(row.message.streaming)}
                />
              </AgentMessageBubble>
            ) : (
              <ChatMarkdown
                previewMarkdownFences
                renderInsights
                agentDirectories={() =>
                  ctx.threadRef && row.projectedItem
                    ? agentWorkingDirectories(readThreadTurnItems(ctx.threadRef), row.projectedItem)
                    : []
                }
                streamingId={row.message.id}
                text={messageText}
                cwd={ctx.markdownCwd}
                threadRef={ctx.threadRef ?? undefined}
                isStreaming={Boolean(row.message.streaming)}
                lineBreaks={shouldPreserveAssistantLineBreaks(messageText)}
                skills={ctx.skills}
                headingLevelOffset={MESSAGE_HEADING_LEVEL}
                onUseArtifactTemplate={ctx.onUseArtifactTemplate}
                onRunShellCommand={ctx.onRunShellCommand}
                onImageExpand={ctx.onImageExpand}
              />
            )}
          </AssistantCitationSource>
        </div>
        {!row.message.streaming && (row.showAssistantMeta || ctx.channel)
          ? ctx.taskLinks.get(row.message.id)?.map((link) => (
              <div key={link.contextId} className="mt-3">
                <WorkspaceItemContextChip
                  id={link.contextId}
                  kind="task"
                  label={link.label}
                  environmentId={ctx.activeThreadEnvironmentId}
                />
              </div>
            ))
          : null}
        {ctx.onOpenTurnDiff ? (
          <AssistantChangedFilesSection
            turnSummary={row.assistantTurnDiffSummary}
            routeThreadKey={ctx.routeThreadKey}
            resolvedTheme={ctx.resolvedTheme}
            onOpenTurnDiff={ctx.onOpenTurnDiff}
          />
        ) : null}
        {row.showAssistantMeta || ctx.channel ? (
          <AssistantMessageMeta
            className="mt-1.5"
            projectedItem={row.projectedItem}
            message={row.message}
            showCopyButton={ctx.channel || row.showAssistantCopyButton}
            copyStreaming={row.assistantCopyStreaming}
          />
        ) : null}
      </div>
    </>
  );
}

/** Text an agent sent with `send_to_user`, shown as its own words. */
export function SentMessageTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "sent-message" }>;
}) {
  const ctx = use(TimelineRowCtx);

  return (
    <div className="min-w-0 px-1 py-0.5">
      <MessageAuthorHeading>Elysia</MessageAuthorHeading>
      {/* Sent messages have no message id; citations name their turn item instead. */}
      <AssistantCitationSource
        messageId={MessageId.make(row.id)}
        {...(ctx.threadRef ? { threadRef: ctx.threadRef } : {})}
        itemKey={row.id}
        request={ctx.citationRequest}
        listRef={ctx.listRef}
      >
        <ChatMarkdown
          text={row.text}
          previewMarkdownFences
          cwd={ctx.markdownCwd}
          threadRef={ctx.threadRef ?? undefined}
          lineBreaks={shouldPreserveAssistantLineBreaks(row.text)}
          skills={ctx.skills}
          headingLevelOffset={MESSAGE_HEADING_LEVEL}
          onUseArtifactTemplate={ctx.onUseArtifactTemplate}
          onRunShellCommand={ctx.onRunShellCommand}
          onImageExpand={ctx.onImageExpand}
        />
      </AssistantCitationSource>
    </div>
  );
}

function AssistantForkButton({
  projectedItem,
}: {
  readonly projectedItem: NonNullable<
    Extract<
      TimelineRow,
      {
        kind: "message";
      }
    >["projectedItem"]
  >;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const support = useV2ItemSupport({
    environmentId: ctx.activeThreadEnvironmentId,
    sourceThreadId: projectedItem.sourceThreadId,
    sourceItemId: projectedItem.sourceItemId,
  });
  const source = useThreadShell(
    scopeThreadRef(ctx.activeThreadEnvironmentId, projectedItem.sourceThreadId),
  );
  const project = useProject(
    source ? scopeProjectRef(ctx.activeThreadEnvironmentId, source.projectId) : null,
  );
  const canFork = canForkProjectedAssistantItem({
    projectedItem,
    capabilities: support.providerSession?.capabilities,
    isAgentThread: Boolean(ctx.agentAvatar || project?.agentProfile),
  });
  const onForkFromRun = ctx.onForkFromRun;
  if (!canFork || onForkFromRun === undefined || projectedItem.item.runId === null) return null;
  const runId = projectedItem.item.runId;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onForkFromRun({ sourceThreadId: projectedItem.sourceThreadId, runId }).finally(
              () => setBusy(false),
            );
          }}
          aria-label={gt`Fork from this response`}
        />
      }
      label={
        <>
          <T>Fork from this response</T>
        </>
      }
    >
      <GitForkIcon className={cn("size-3", busy && "motion-safe:animate-pulse")} />
    </SharedTooltipTrigger>
  );
}

export function AssistantMetaTimelineRow({
  row,
}: {
  row: Extract<
    TimelineRow,
    {
      kind: "assistant-meta";
    }
  >;
}) {
  const ctx = use(TimelineRowCtx);
  if (ctx.channel) return null;
  return (
    <div className="px-1">
      <AssistantMessageMeta
        className="mt-0.5"
        projectedItem={row.projectedItem}
        message={row.message}
        showCopyButton={row.showAssistantCopyButton}
        copyStreaming={row.assistantCopyStreaming}
        alwaysVisible
      />
    </div>
  );
}

function AssistantMessageMeta({
  className,
  projectedItem,
  message,
  showCopyButton,
  copyStreaming,
  alwaysVisible = false,
}: {
  className?: string;
  projectedItem?: Extract<
    TimelineRow,
    {
      kind: "message";
    }
  >["projectedItem"];
  message: ChatMessage;
  showCopyButton: boolean;
  copyStreaming: boolean;
  alwaysVisible?: boolean;
}) {
  const ctx = use(TimelineRowCtx);
  const m = useMessages();

  return (
    <div
      className={cn(
        "flex items-center gap-2 text-xs tabular-nums transition-opacity duration-200",
        alwaysVisible
          ? "opacity-100"
          : "opacity-0 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/assistant:opacity-100",
        className,
      )}
    >
      {ctx.channel ? <ChannelReplyAction message={message} /> : null}
      {projectedItem && projectedItem.item.status !== "completed" ? (
        <AssistantStatusBadge status={projectedItem.item.status} />
      ) : null}
      <AssistantCopyButton
        message={message}
        showCopyButton={showCopyButton}
        streaming={copyStreaming}
      />
      {projectedItem?.item.type === "assistant_message" ? (
        <AssistantForkButton projectedItem={projectedItem} />
      ) : null}
      {!message.streaming && projectedItem ? (
        <AssistantReplyButton message={message} itemId={projectedItem.sourceItemId} />
      ) : null}
      {!copyStreaming && message.text?.trim() && (
        <ReadAloudButton id={`${ctx.routeThreadKey}:${message.id}`} text={message.text} />
      )}
      {!message.streaming && (
        <SharedTooltipTrigger
          render={<p className="text-muted-foreground text-xs tabular-nums" />}
          label={formatChatTimestampTooltip(message.updatedAt, ctx.timestampFormat, m)}
        >
          {formatDayAwareTimestamp(message.updatedAt, ctx.timestampFormat, undefined, undefined, m)}
        </SharedTooltipTrigger>
      )}
    </div>
  );
}

function AssistantReplyButton({ message, itemId }: { message: ChatMessage; itemId: TurnItemId }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const { threadRef, onReplyToResponse } = ctx;
  if (!threadRef || !onReplyToResponse || !message.text.trim()) return null;

  const reply = () => {
    // The meta row can sit below trailing tool rows, so the message may be virtualized away.
    const source = [
      ...document.querySelectorAll<HTMLElement>("[data-assistant-citation-source]"),
    ].find(
      (element) =>
        element.dataset.assistantCitationSource === message.id &&
        element.dataset.assistantCitationThread === threadRef.threadId &&
        element.dataset.assistantCitationEnvironment === threadRef.environmentId,
    );
    const opening = captureAssistantMessageOpening(source ?? null, message.text);
    if (!opening) return;
    onReplyToResponse(
      responseContextRecord({
        citation: { version: 1, ...threadRef, messageId: message.id, ...opening },
        itemId,
        subagents: readResponseSubagents(threadRef, itemId),
      }),
    );
  };

  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="xs"
          variant="ghost-muted"
          onClick={reply}
          aria-label={gt`Reply to this response`}
        />
      }
      label={
        <>
          <T>Reply to this response</T>
        </>
      }
    >
      <ReplyIcon className="size-3" />
    </SharedTooltipTrigger>
  );
}

function AssistantStatusBadge({ status }: { status: string }) {
  return (
    <span className="rounded-full border border-border/70 px-1.5 py-0.5 font-mono text-3xs text-muted-foreground">
      {status}
    </span>
  );
}

function AssistantCopyButton({
  message,
  showCopyButton,
  streaming,
}: {
  message: ChatMessage;
  showCopyButton: boolean;
  streaming: boolean;
}) {
  const assistantCopyState = resolveAssistantMessageCopyState({
    text: message.text ?? null,
    showCopyButton,
    streaming,
  });

  if (!assistantCopyState.visible) {
    return null;
  }

  return <MessageCopyButton text={assistantCopyState.text ?? ""} variant="ghost" />;
}

export function ProposedPlanTimelineRow({
  row,
}: {
  row: Extract<
    TimelineRow,
    {
      kind: "proposed-plan";
    }
  >;
}) {
  const ctx = use(TimelineRowCtx);
  return (
    <div className="min-w-0 px-1 py-0.5">
      <ProposedPlanCard
        planMarkdown={row.proposedPlan.planMarkdown}
        environmentId={ctx.activeThreadEnvironmentId}
        threadRef={ctx.threadRef ?? undefined}
        cwd={ctx.markdownCwd}
        workspaceRoot={ctx.workspaceRoot}
        findActive={ctx.findActive}
        citationSource={{
          messageId: MessageId.make(row.id),
          ...(ctx.threadRef ? { threadRef: ctx.threadRef } : {}),
          itemKey: row.id,
          request: ctx.citationRequest,
          listRef: ctx.listRef,
        }}
      />
    </div>
  );
}

export function HtmlRenderTimelineRow({
  row,
}: {
  row: Extract<
    TimelineRow,
    {
      kind: "html-render";
    }
  >;
}) {
  const ctx = use(TimelineRowCtx);
  const { onAppFullscreenChange } = ctx;
  const onFullscreenChange = (fullscreen: boolean) => onAppFullscreenChange(row.id, fullscreen);
  if (ctx.renderHtmlRender) {
    return <div className="min-w-0 px-1">{ctx.renderHtmlRender(row)}</div>;
  }
  return (
    <div className="html-preview-lane min-w-0 px-1">
      <HtmlRenderFrame
        key={row.htmlRender.attachmentId}
        environmentId={ctx.activeThreadEnvironmentId}
        htmlRender={row.htmlRender}
        threadRef={ctx.threadRef ?? undefined}
        onFullscreenChange={onFullscreenChange}
      />
    </div>
  );
}

export function McpAppTimelineRow({
  row,
}: {
  row: Extract<
    TimelineRow,
    {
      kind: "mcp-app";
    }
  >;
}) {
  const ctx = use(TimelineRowCtx);
  const { awaitingUser } = use(TimelineRowActivityCtx);
  return (
    <div className="min-w-0 px-1">
      <McpAppFrame
        key={row.mcpApp.attachmentId}
        environmentId={ctx.activeThreadEnvironmentId}
        threadId={row.sourceThreadId}
        conversationThreadId={ctx.threadRef?.threadId ?? row.sourceThreadId}
        itemId={row.itemId}
        revision={row.revision}
        app={row.mcpApp}
        onSendMessage={ctx.onSendAppMessage}
        awaitingUser={awaitingUser}
        onFullscreenChange={(fullscreen) => ctx.onAppFullscreenChange(row.id, fullscreen)}
      />
    </div>
  );
}

/** Subscribes directly to the UI state store for expand/collapse state,
 *  so toggling re-renders only this component — not the entire list. */
const AssistantChangedFilesSection = memo(function AssistantChangedFilesSection({
  turnSummary,
  routeThreadKey,
  resolvedTheme,
  onOpenTurnDiff,
}: {
  turnSummary: TurnDiffSummary | undefined;
  routeThreadKey: string;
  resolvedTheme: "light" | "dark";
  displayThreadKey?: string;
  onOpenTurnDiff: (runId: RunId, filePath?: string) => void;
}) {
  if (!turnSummary) return null;
  const checkpointFiles = turnSummary.files;
  if (checkpointFiles.length === 0) return null;

  return (
    <AssistantChangedFilesSectionInner
      turnSummary={turnSummary}
      checkpointFiles={checkpointFiles}
      routeThreadKey={routeThreadKey}
      resolvedTheme={resolvedTheme}
      onOpenTurnDiff={onOpenTurnDiff}
    />
  );
});

function AssistantChangedFilesSectionInner({
  turnSummary,
  checkpointFiles,
  routeThreadKey,
  resolvedTheme,
  onOpenTurnDiff,
}: {
  turnSummary: TurnDiffSummary;
  checkpointFiles: TurnDiffSummary["files"];
  routeThreadKey: string;
  resolvedTheme: "light" | "dark";
  displayThreadKey?: string;
  onOpenTurnDiff: (runId: RunId, filePath?: string) => void;
}) {
  const ctx = use(TimelineRowCtx);
  const persistedExpanded = useUiStateStore(
    (store) => store.threadChangedFilesExpandedById[routeThreadKey]?.[turnSummary.runId],
  );
  const setExpanded = useUiStateStore((store) => store.setThreadChangedFilesExpanded);
  const allDirectoriesExpanded = persistedExpanded ?? false;
  const thread = useThreadShell(ctx.threadRef);
  const activeProject = useProject(
    thread && thread.projectId
      ? {
          environmentId: thread.environmentId,
          projectId: thread.projectId,
        }
      : null,
  );
  const onFileContextMenu = useFileContextMenuHandler(ctx.activeThreadEnvironmentId);
  return (
    <ChangedFilesCard
      runId={turnSummary.runId}
      files={checkpointFiles}
      totals={
        turnSummary.filesTotal ?? {
          count: turnSummary.files.length,
          additions: turnSummary.files.reduce((sum, file) => sum + file.additions, 0),
          deletions: turnSummary.files.reduce((sum, file) => sum + file.deletions, 0),
        }
      }
      allDirectoriesExpanded={allDirectoriesExpanded}
      resolvedTheme={resolvedTheme}
      onToggleAllDirectories={() =>
        setExpanded(routeThreadKey, turnSummary.runId, !allDirectoriesExpanded)
      }
      onOpenTurnDiff={onOpenTurnDiff}
      onFileContextMenu={(filePath, event) =>
        onFileContextMenu(
          {
            environmentId: ctx.activeThreadEnvironmentId,
            filePath,
            workspaceRoot: ctx.workspaceRoot,
            repositoryRoot:
              thread?.worktreePath == null
                ? activeProject?.repositoryIdentity?.rootPath
                : undefined,
          },
          event,
        )
      }
    />
  );
}
