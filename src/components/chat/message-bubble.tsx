"use client";

import * as React from "react";
import { Markdown } from "./markdown";
import { DocumentCard, isPrdDocument } from "./document-card";
import { ReasoningBlock } from "./reasoning-block";
import { type ToolCallPart } from "./tool-call";
import { ActivityTimeline } from "./activity/ActivityTimeline";
import { PullRequestCard } from "./pull-request-card";
import { extractPullRequest } from "./pull-request-summary";
import { parseReasoningSegments } from "@/lib/chat/parse-reasoning";
import { classifyMarkdownImageSrc } from "@/lib/safe-url";
import { cn } from "@/lib/utils";
import {
  Check,
  Copy,
  Loader2,
  RotateCcw,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";

export type MessageFeedback = {
  rating: "like" | "dislike";
  reason: string | null;
};

/**
 * The streaming cursor: a three-bar equalizer that pumps while the
 * assistant writes (see .stream-loader in globals.css). currentColor
 * follows the message text color in both themes.
 */
function StreamingBars() {
  return (
    <span
      aria-hidden
      className="stream-loader ml-1.5 inline-block -translate-y-0.5 align-middle text-foreground"
    />
  );
}

/** A subset of the AI SDK's UIMessagePart that the bubble cares about. */
export type AnyPart =
  | { type: "text"; text: string }
  | { type: "file"; mediaType: string; url: string; filename?: string }
  | ({ type: `tool-${string}` | "dynamic-tool" } & ToolCallPart);

export type MessageBubbleProps = {
  role: "user" | "assistant" | "system";
  /** When given, renders message parts in order (text + tool calls). Falls
   *  back to `content` for legacy / persisted messages. */
  parts?: AnyPart[];
  /** Plain string fallback. Used when only finalized text is available. */
  content?: string;
  /** when true, shows a subtle pulsing cursor at the end (streaming) */
  streaming?: boolean;
  /** Persisted turn duration (from message metadata) for "Completed in Xs". */
  durationMs?: number;
  /** AgentState taskType (from message metadata) — selects the timeline workflow. */
  taskType?: string;
  /** Callback to submit a tool action prompt. */
  onToolActionPrompt?: (text: string) => void;
  /** Ask-first mode: approve/deny a write tool waiting for confirmation. */
  onToolApproval?: (approvalId: string, approved: boolean) => void;
  /** Retry the preceding user request. */
  onRetry?: () => void;
  /** Persisted feedback for this assistant message. */
  feedback?: MessageFeedback | null;
  feedbackPending?: boolean;
  feedbackError?: string | null;
  onFeedback?: (
    rating: MessageFeedback["rating"] | null,
    reason?: string | null,
  ) => Promise<void>;
};

function isToolPart(part: AnyPart): part is AnyPart & ToolCallPart {
  return part.type === "dynamic-tool" || part.type.startsWith("tool-");
}

function AssistantParts({
  parts,
  streaming,
  durationMs,
  taskType,
  onToolActionPrompt,
  onToolApproval,
}: {
  parts: AnyPart[];
  streaming?: boolean;
  durationMs?: number;
  taskType?: string;
  onToolActionPrompt?: (text: string) => void;
  /** Ask-first mode: approve/deny a write tool waiting for confirmation. */
  onToolApproval?: (approvalId: string, approved: boolean) => void;
}) {
  const toolParts = parts.filter(isToolPart);
  const allTextParts = parts.filter(
    (part): part is Extract<AnyPart, { type: "text" }> =>
      part.type === "text" && Boolean(part.text.trim()),
  );
  // Agent models may emit conversational progress between tool calls. The
  // activity group already exposes real progress, so keep that narration out
  // of the transcript and reveal only the final text after the run completes.
  const textParts =
    toolParts.length > 0
      ? streaming
        ? []
        : allTextParts.slice(-1)
      : allTextParts;

  // The PR an agent turn opened is its payoff — surface it as a card between
  // the activity timeline and the closing text, not as a link lost in prose.
  const pullRequest = React.useMemo(
    () => (toolParts.length > 0 ? extractPullRequest(toolParts as ToolCallPart[]) : null),
    [toolParts],
  );

  return (
    <>
      {toolParts.length > 0 && (
        <ActivityTimeline
          parts={toolParts as ToolCallPart[]}
          streaming={Boolean(streaming)}
          durationMs={durationMs}
          taskType={taskType}
          onActionPrompt={onToolActionPrompt}
        />
      )}
      {/* Ask-first gate: any write tool waiting for user confirmation gets an
          approve/deny control right after the activity timeline. */}
      {toolParts
        .filter((p) => p.state === "approval-requested" && p.approval?.id)
        .map((p) => (
          <div
            key={p.toolCallId}
            className="my-2 flex items-center gap-3 rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2.5 text-sm"
          >
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">Jalankan {p.toolName ?? p.type.replace(/^tool-/, "")}?</span>
              <span className="ml-2 text-muted-foreground">mode Tanya dulu — aksi ini mengubah sesuatu</span>
            </span>
            <button
              type="button"
              onClick={() => onToolApproval?.(p.approval!.id, false)}
              className="h-8 shrink-0 rounded-lg border border-border px-3 text-xs font-medium hover:bg-accent"
            >
              Tolak
            </button>
            <button
              type="button"
              onClick={() => onToolApproval?.(p.approval!.id, true)}
              className="h-8 shrink-0 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90"
            >
              Setujui
            </button>
          </div>
        ))}
      {pullRequest && <PullRequestCard pr={pullRequest} />}
      {textParts.map((part, index) => {
        const segments = parseReasoningSegments(part.text || "");
        return (
          <React.Fragment key={`t-${index}`}>
            {segments.map((segment, segmentIndex) =>
              segment.type === "reasoning" ? (
                <ReasoningBlock
                  key={`r-${index}-${segmentIndex}`}
                  content={segment.content}
                  streaming={streaming}
                  inProgress={!segment.closed}
                />
              ) : segment.content ? (
                // A generated PRD renders as a compact document card (the
                // artifact pattern) instead of a wall of markdown — the full
                // text stays in the message and the model context untouched.
                isPrdDocument(segment.content) ? (
                  <DocumentCard
                    key={`d-${index}-${segmentIndex}`}
                    content={segment.content}
                    streaming={streaming}
                  />
                ) : (
                  <Markdown key={`m-${index}-${segmentIndex}`} streaming={streaming}>
                    {segment.content}
                  </Markdown>
                )
              ) : null,
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}

function MessageBubbleImpl({
  role,
  parts,
  content,
  streaming,
  durationMs,
  taskType,
  onToolActionPrompt,
  onToolApproval,
  onRetry,
  feedback,
  feedbackPending = false,
  feedbackError,
  onFeedback,
}: MessageBubbleProps) {
  const [copied, setCopied] = React.useState(false);
  const [showReason, setShowReason] = React.useState(false);
  const [reason, setReason] = React.useState(feedback?.reason ?? "");
  if (role === "system") return null;
  const isUser = role === "user";
  const plainText =
    content ?? parts?.map((part) => (part.type === "text" ? part.text : "")).join("") ?? "";

  async function copyMessage() {
    if (!plainText) return;
    await navigator.clipboard.writeText(plainText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  async function chooseLike() {
    if (!onFeedback || feedbackPending) return;
    setShowReason(false);
    await onFeedback(feedback?.rating === "like" ? null : "like");
  }

  async function chooseDislike() {
    if (!onFeedback || feedbackPending) return;
    if (feedback?.rating === "dislike") {
      setShowReason(false);
      await onFeedback(null);
      return;
    }
    setReason("");
    setShowReason(true);
  }

  async function submitDislike() {
    if (!onFeedback || feedbackPending) return;
    await onFeedback("dislike", reason.trim() || null);
    setShowReason(false);
  }

  return (
    <div
      className={cn(
        "flex w-full py-4 sm:py-5",
        isUser ? "justify-end" : "justify-start",
      )}
    >
      <div
        className={cn(
          isUser
            ? "max-w-[85%] rounded-3xl rounded-br-lg bg-secondary px-4 py-3 text-secondary-foreground sm:max-w-[70%]"
            : "w-full max-w-none text-foreground",
        )}
      >
        {isUser ? (
          <div className="flex flex-col gap-2">
            <Markdown className="text-secondary-foreground">
              {content ??
                parts
                  ?.map((p) => (p.type === "text" ? p.text : ""))
                  .join("") ??
                ""}
            </Markdown>
            {parts && parts.length > 0 && (
              <div className="flex flex-col gap-2 mt-1">
                {parts.map((p, idx) => {
                  if (p.type === "file" && p.mediaType?.startsWith("image/")) {
                    const imgCheck = classifyMarkdownImageSrc(p.url);
                    if (imgCheck.kind !== "inline") return null;
                    return (
                      <div key={idx} className="max-w-xs overflow-hidden rounded-lg border border-border">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={imgCheck.src}
                          alt={p.filename || "Uploaded image"}
                          referrerPolicy="no-referrer"
                          className="max-h-60 object-contain"
                        />
                      </div>
                    );
                  }
                  return null;
                })}
              </div>
            )}
          </div>
        ) : parts && parts.length > 0 ? (
          <>
            <AssistantParts
              parts={parts}
              streaming={streaming}
              durationMs={durationMs}
              taskType={taskType}
              onToolActionPrompt={onToolActionPrompt}
              onToolApproval={onToolApproval}
            />
            {streaming && <StreamingBars />}
          </>
        ) : (
          <>
            {parseReasoningSegments(content || "").map((seg, i) => {
              if (seg.type === "reasoning") {
                return (
                  <ReasoningBlock
                    key={i}
                    content={seg.content}
                    streaming={streaming}
                    inProgress={!seg.closed}
                  />
                );
              }
              return seg.content ? (
                <Markdown key={i} streaming={streaming}>
                  {seg.content}
                </Markdown>
              ) : null;
            })}
            {streaming && <StreamingBars />}
          </>
        )}
        {!isUser && !streaming && plainText && (
          <div className="mt-2 flex items-center gap-0.5 text-muted-foreground">
            <MessageAction label={copied ? "Copied" : "Copy"} onClick={copyMessage}>
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </MessageAction>
            {onRetry && (
              <MessageAction label="Retry" onClick={onRetry}>
                <RotateCcw className="size-3.5" />
              </MessageAction>
            )}
            {onFeedback && (
              <>
                <MessageAction
                  label="Respons membantu"
                  active={feedback?.rating === "like"}
                  disabled={feedbackPending}
                  onClick={() => void chooseLike()}
                >
                  <ThumbsUp className="size-3.5" />
                </MessageAction>
                <MessageAction
                  label="Respons kurang membantu"
                  active={feedback?.rating === "dislike"}
                  disabled={feedbackPending}
                  onClick={() => void chooseDislike()}
                >
                  {feedbackPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <ThumbsDown className="size-3.5" />
                  )}
                </MessageAction>
              </>
            )}
          </div>
        )}
        {!isUser && showReason && onFeedback && (
          <div className="mt-2 rounded-xl border border-border bg-muted/40 p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Apa yang perlu diperbaiki?
                </p>
                <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                  Alasan bersifat opsional dan membantu meningkatkan respons.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup form feedback"
                onClick={() => setShowReason(false)}
                className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            </div>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              rows={3}
              placeholder="Contoh: kurang akurat atau terlalu panjang"
              className="mt-3 w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                {reason.length}/500
              </span>
              <button
                type="button"
                onClick={() => void submitDislike()}
                disabled={feedbackPending}
                className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                Kirim feedback
              </button>
            </div>
          </div>
        )}
        {!isUser && feedbackError && (
          <p role="status" className="mt-2 text-xs text-destructive">
            {feedbackError}
          </p>
        )}
      </div>
    </div>
  );
}

function MessageAction({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex size-8 items-center justify-center rounded-lg transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50",
        active && "bg-muted text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/** Memoized — short-circuits when role/content/streaming/parts are unchanged. */
export const MessageBubble = React.memo(MessageBubbleImpl, (prev, next) => {
  if (prev.role !== next.role) return false;
  if (prev.streaming !== next.streaming) return false;
  if (prev.content !== next.content) return false;
  if (prev.durationMs !== next.durationMs) return false;
  if (prev.taskType !== next.taskType) return false;
  if (prev.onToolActionPrompt !== next.onToolActionPrompt) return false;
  if (prev.onRetry !== next.onRetry) return false;
  if (prev.onFeedback !== next.onFeedback) return false;
  if (prev.feedbackPending !== next.feedbackPending) return false;
  if (prev.feedbackError !== next.feedbackError) return false;
  if (prev.feedback?.rating !== next.feedback?.rating) return false;
  if (prev.feedback?.reason !== next.feedback?.reason) return false;
  // Compare parts shallowly via JSON for tool state changes.
  if ((prev.parts ? prev.parts.length : 0) !== (next.parts ? next.parts.length : 0)) {
    return false;
  }
  if (prev.parts && next.parts) {
    return JSON.stringify(prev.parts) === JSON.stringify(next.parts);
  }
  return true;
});
