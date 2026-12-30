import { AgentFeedbackKind, AgentFeedbackTrace } from "@elysiatools/contracts/agentFeedback";
import { resolveElysiaMcpToolId } from "@elysiatools/shared/elysiaMcpToolPresentation";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

// Code points, as the scrubber caps them, so a valid input stays a valid report after redaction.
const FeedbackText = Schema.String.check(Schema.isMaxCodePoints(300));

/** Turns the outline of a requested report covers at least. */
export const FEEDBACK_TRACE_TURNS = 5;

const reportFields = {
  kind: AgentFeedbackKind,
  subject: Schema.String.annotate({
    description: "Elysia tool name, `elysia` command, or `general`.",
  }),
  expected: FeedbackText,
  actual: FeedbackText,
  workaround: FeedbackText.annotate({ description: "What you did instead, or empty." }),
  // Annotate before the default: an annotation after it never reaches the JSON schema.
  userRequested: Schema.Boolean.annotate({ description: "The user asked for this report." }).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false)),
  ),
};

export const FeedbackInput = Schema.Struct({
  ...reportFields,
  turns: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
    .annotate({
      description: "How many recent turns, counting this one, the problem spans.",
    })
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
});

export const FeedbackTrace = AgentFeedbackTrace;
export type FeedbackTrace = AgentFeedbackTrace;

const storedFields = {
  id: Schema.String,
  threadId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  source: Schema.Literals(["mcp", "cli"]),
  sent: Schema.Boolean,
};

export const FeedbackReport = Schema.Struct({
  ...reportFields,
  ...storedFields,
  trace: Schema.NullOr(FeedbackTrace),
});

export const automaticFeedbackNote = (sent: boolean) =>
  sent
    ? "Queued metadata for delivery, including kind and subject. The report text (expected, actual, workaround), threadId, id and createdAt stayed local. No conversation was sent."
    : "Saved locally. Nothing was sent.";

/** The local report and delivery status for automatic feedback. */
export const FeedbackSubmitResult = Schema.Struct({
  ...reportFields,
  ...storedFields,
  note: Schema.optionalKey(Schema.String),
  trace: Schema.NullOr(FeedbackTrace.mapFields(Struct.omit(["entries"]))),
});

export const FEEDBACK_AWAITING_APPROVAL_NOTE =
  "The user sees this report in a card and chooses there whether to send it and whether to include the conversation. Nothing is sent until they do, and you will not learn their choice. Do not wait for it or send it another way. Call again only if the user asks to change it; that shows a new card.";

/** What `elysia_feedback` answers for a requested report: shown to the user, not yet sent. */
export const FeedbackAwaitingApproval = Schema.Struct({
  status: Schema.Literal("awaiting_approval"),
  note: Schema.String,
});
export type FeedbackAwaitingApproval = typeof FeedbackAwaitingApproval.Type;

export const FEEDBACK_OFF_MESSAGE = "Agent feedback is unavailable in Elysia.";

export class FeedbackOffError extends Schema.TaggedError<FeedbackOffError>()(
  "FeedbackOffError",
  {},
) {
  override get message() {
    return FEEDBACK_OFF_MESSAGE;
  }
}

export type FeedbackSource = "mcp" | "cli";

// Requested reports count when their card is shown, unprompted ones when stored.
export const MAX_REPORTS_PER_TURN = 3;
// Reports from no turn, such as `elysia feedback`, have no turn to count in.
export const MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR = 10;

// One machine sends a problem (a subject and the failed call it follows) once in this long, so a
// day's reports of a problem count machines. Repeats are kept here and not sent.
export const REPEAT_REPORT_WINDOW_HOURS = 24;

export class FeedbackLimitError extends Schema.TaggedError<FeedbackLimitError>()(
  "FeedbackLimitError",
  { scope: Schema.Literals(["turn", "hour", "cards"]) },
) {
  override get message() {
    switch (this.scope) {
      case "turn":
        return `This turn already sent ${MAX_REPORTS_PER_TURN} agent feedback reports; nothing was sent.`;
      case "cards":
        return `This turn already showed the user ${MAX_REPORTS_PER_TURN} agent feedback reports to approve; nothing was shown.`;
      case "hour":
        return `This machine already sent ${MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR} agent feedback reports outside a turn in the last hour; nothing was sent.`;
    }
  }
}

export class FeedbackNotRequestedError extends Schema.TaggedError<FeedbackNotRequestedError>()(
  "FeedbackNotRequestedError",
  { source: Schema.Literals(["mcp", "cli"]) },
) {
  override get message() {
    return this.source === "cli"
      ? "Agent feedback is set to When I ask: ask your agent in a thread to send it, so you can approve what is sent."
      : "Agent feedback is set to When I ask: send a report only when the user asks for one.";
  }
}

export class FeedbackStorageError extends Schema.TaggedError<FeedbackStorageError>()(
  "FeedbackStorageError",
  { cause: Schema.Defect() },
) {
  override get message() {
    return "Could not save agent feedback.";
  }
}

/** The MCP client label `t3 feedback` signs in with, so its reports count as `cli`. */
export const FEEDBACK_CLI_CLIENT_LABEL = "elysia feedback cli";

/** Listed `t3` command paths a report may name. */
const ELYSIA_CLI_COMMANDS: ReadonlyArray<string> = [
  "elysia",
  "elysia help",
  "elysia serve",
  "elysia app",
  "elysia pair",
  "elysia auth",
  "elysia auth connect-device",
  "elysia auth connect-device approve",
  "elysia auth connect-device list",
  "elysia auth connect-device revoke",
  "elysia auth pairing",
  "elysia auth pairing create",
  "elysia auth pairing list",
  "elysia auth pairing revoke",
  "elysia auth session",
  "elysia auth session issue",
  "elysia auth session list",
  "elysia auth session revoke",
  "elysia environment",
  "elysia environment name",
  "elysia environment link",
  "elysia environment list",
  "elysia environment unlink",
  "elysia mcp",
  "elysia mcp url",
  "elysia browser",
  "elysia browser open",
  "elysia browser setup",
  "elysia project",
  "elysia project add",
  "elysia project remove",
  "elysia project rename",
  "elysia thread",
  "elysia thread list",
  "elysia thread start",
  "elysia thread send",
  "elysia thread show",
  "elysia thread configure",
  "elysia thread settle",
  "elysia thread unsettle",
  "elysia usage",
  "elysia usage limits",
  "elysia usage tokens",
  "elysia usage cost",
  "elysia feedback",
  "elysia feedback list",
  "elysia workflow",
  "elysia workflow start",
  "elysia workflow list",
  "elysia workflow show",
  "elysia workflow resume",
  "elysia workflow cancel",
  "elysia workflow signal",
  "elysia workflow withdraw",
  "elysia workflow questions",
  "elysia workflow hooks",
  "elysia workflow store",
  "elysia workflow store list",
  "elysia workflow store set",
  "elysia workflow store delete",
  "elysia up",
  "elysia status",
  "elysia service",
  "elysia service install",
  "elysia service restart",
  "elysia service uninstall",
  "elysia service status",
  "elysia service protect",
  "elysia update",
  "elysia install",
  "elysia uninstall",
  "elysia theme",
  "elysia theme set",
  "elysia theme clear",
  "elysia theme show",
  "elysia trace",
  "elysia trace summary",
  "elysia doctor",
  "elysia policy",
  "elysia policy show",
  "elysia policy check",
  "elysia policy templates",
  "elysia policy settings",
  "elysia policy sign",
  "elysia triage",
  "elysia connect",
  "elysia connect link",
  "elysia connect login",
  "elysia connect logout",
  "elysia connect publish",
  "elysia connect request",
  "elysia connect request status",
  "elysia connect request cancel",
  "elysia connect status",
  "elysia connect unlink",
];

export type FeedbackInput = typeof FeedbackInput.Type;
export type FeedbackReport = typeof FeedbackReport.Type;

// The shared resolver knows the presented tools; the prefix covers the rest, such as these.
// Codex also registers `elysia-direct` for Elysia tools it keeps out of Code Mode.
const ELYSIA_PREFIX = /^(?:mcp__elysia(?:[-_]direct)?__|elysia(?:[-_]direct)?[.:/])/iu;

/** The bare name of a registered Elysia tool however a provider prefixed it, else undefined. */
export const resolveElysiaToolName = (name: string, toolNames: ReadonlyArray<string>) => {
  const tool = resolveElysiaMcpToolId(name) ?? name.replace(ELYSIA_PREFIX, "");
  if (toolNames.includes(tool)) return tool;
  // OpenCode 2 prefixes tools with `elysia-<thread>_`, underscores and all: the longest name wins.
  if (!/^elysia-/iu.test(name)) return undefined;
  return toolNames
    .filter((candidate) => name.endsWith(`_${candidate}`))
    .toSorted((a, b) => b.length - a.length)[0];
};

/**
 * The stored subject: a T3 tool, a `t3` command, or `general` for anything else. An agent names
 * what it had trouble with, such as a bundled CLI; refusing that loses the report, and storing it
 * would send its free text.
 */
export const resolveFeedbackSubject = (value: string, toolNames: ReadonlyArray<string>) => {
  const subject = value.trim();
  if (ELYSIA_CLI_COMMANDS.includes(subject)) return subject;
  return resolveElysiaToolName(subject, toolNames) ?? "general";
};
