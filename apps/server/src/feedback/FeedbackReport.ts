import { AgentFeedbackKind, AgentFeedbackTrace } from "@gentic/contracts";
import { resolveGenticMcpToolId } from "@gentic/shared/genticMcpToolPresentation";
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
    description: "Gentic tool name, `gentic` command, or `general`.",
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

/** What `gentic_feedback` answers for a requested report: shown to the user, not yet sent. */
export const FeedbackAwaitingApproval = Schema.Struct({
  status: Schema.Literal("awaiting_approval"),
  note: Schema.String,
});
export type FeedbackAwaitingApproval = typeof FeedbackAwaitingApproval.Type;

export const FEEDBACK_OFF_MESSAGE =
  "Agent feedback is off. Turn it on in Gentic under Settings > Maintenance, then try again.";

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
// Reports from no turn, such as `gentic feedback`, have no turn to count in.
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

/** The MCP client label `gentic feedback` signs in with, so its reports count as `cli`. */
export const FEEDBACK_CLI_CLIENT_LABEL = "gentic feedback cli";

/** Listed `gentic` command paths a report may name. */
const GENTIC_CLI_COMMANDS: ReadonlyArray<string> = [
  "gentic",
  "gentic help",
  "gentic serve",
  "gentic app",
  "gentic pair",
  "gentic auth",
  "gentic auth connect-device",
  "gentic auth connect-device approve",
  "gentic auth connect-device list",
  "gentic auth connect-device revoke",
  "gentic auth pairing",
  "gentic auth pairing create",
  "gentic auth pairing list",
  "gentic auth pairing revoke",
  "gentic auth session",
  "gentic auth session issue",
  "gentic auth session list",
  "gentic auth session revoke",
  "gentic environment",
  "gentic environment name",
  "gentic environment link",
  "gentic environment list",
  "gentic environment unlink",
  "gentic mcp",
  "gentic mcp url",
  "gentic browser",
  "gentic browser open",
  "gentic browser setup",
  "gentic project",
  "gentic project add",
  "gentic project remove",
  "gentic project rename",
  "gentic thread",
  "gentic thread list",
  "gentic thread start",
  "gentic thread send",
  "gentic thread show",
  "gentic thread configure",
  "gentic usage",
  "gentic usage limits",
  "gentic usage tokens",
  "gentic usage cost",
  "gentic feedback",
  "gentic feedback list",
  "gentic workflow",
  "gentic workflow start",
  "gentic workflow list",
  "gentic workflow show",
  "gentic workflow resume",
  "gentic workflow cancel",
  "gentic workflow signal",
  "gentic workflow withdraw",
  "gentic workflow questions",
  "gentic workflow hooks",
  "gentic workflow store",
  "gentic workflow store list",
  "gentic workflow store set",
  "gentic workflow store delete",
  "gentic up",
  "gentic status",
  "gentic service",
  "gentic service install",
  "gentic service restart",
  "gentic service uninstall",
  "gentic service status",
  "gentic service protect",
  "gentic update",
  "gentic install",
  "gentic uninstall",
  "gentic theme",
  "gentic theme set",
  "gentic theme clear",
  "gentic theme show",
  "gentic trace",
  "gentic trace summary",
  "gentic doctor",
  "gentic policy",
  "gentic policy show",
  "gentic policy check",
  "gentic policy templates",
  "gentic policy settings",
  "gentic triage",
  "gentic connect",
  "gentic connect link",
  "gentic connect login",
  "gentic connect logout",
  "gentic connect publish",
  "gentic connect request",
  "gentic connect request status",
  "gentic connect request cancel",
  "gentic connect status",
  "gentic connect unlink",
];

export type FeedbackInput = typeof FeedbackInput.Type;
export type FeedbackReport = typeof FeedbackReport.Type;

// The shared resolver knows the presented tools; the prefix covers the rest, such as these.
// Codex also registers `gentic-app-direct` for Gentic tools it keeps out of Code Mode.
const GENTIC_PREFIX = /^(?:mcp[-_]{1,2})?gentic[-_ ]?app(?:[-_]direct)?(?:_{1,2}|[.:/])/iu;

/** The bare name of a registered Gentic tool however a provider prefixed it, else undefined. */
export const resolveGenticToolName = (name: string, toolNames: ReadonlyArray<string>) => {
  const tool = resolveGenticMcpToolId(name) ?? name.replace(GENTIC_PREFIX, "");
  if (toolNames.includes(tool)) return tool;
  // OpenCode 2 prefixes tools with `gentic-app-<thread>_`, underscores and all: the longest name wins.
  if (!/^gentic-app-/iu.test(name)) return undefined;
  return toolNames
    .filter((candidate) => name.endsWith(`_${candidate}`))
    .toSorted((a, b) => b.length - a.length)[0];
};

/**
 * The stored subject: a Gentic tool, a `gentic` command, or `general` for anything else. An agent names
 * what it had trouble with, such as a bundled CLI; refusing that loses the report, and storing it
 * would send its free text.
 */
export const resolveFeedbackSubject = (value: string, toolNames: ReadonlyArray<string>) => {
  const subject = value.trim();
  if (GENTIC_CLI_COMMANDS.includes(subject)) return subject;
  return resolveGenticToolName(subject, toolNames) ?? "general";
};
