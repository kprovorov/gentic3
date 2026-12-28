import {
  type GenticAppApproval,
  isRuntimeModeAbove,
  OrchestratorMcpFailure,
  type OrchestrationV2StoredEvent,
  type ProviderApprovalDecision,
  type ProviderApprovalOption,
  type RunId,
  RuntimeRequestId,
  type ThreadId,
} from "@gentic/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import { dispatchFailure, loadCaller, newCommandId, unavailable } from "../mcp/threadAccess.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";

/** Under the 65 minutes Claude and Codex wait for a Gentic tool. */
const ANSWER_TIMEOUT = Duration.minutes(60);
/** Restarts, wakes and delegations between a turn and what started it; far more than real chains. */
const MAX_ORIGIN_HOPS = 50;

/**
 * `stricter-modes` asks unless the thread has full access or the user always allows this app.
 * `every-time` asks even then, for what can't be undone; the user can't allow it for good.
 */
type GenticAppApprovalRule = "stricter-modes" | "every-time";

/** `always` when the user also chose to stop being asked about this app. */
export type GenticAppApprovalResult = "allowed" | "always";

type Threads = ThreadManagementService.ThreadManagementService["Service"];

const denied = (message: string) =>
  new OrchestratorMcpFailure({ code: "capability_denied", message });

const prompts = {
  publish: ({ name, isNew, renamedTo }: GenticAppApproval) =>
    isNew === true
      ? `Publish a new Gentic App, "${name}"?`
      : renamedTo === undefined
        ? `Publish a new version of the Gentic App "${name}"?`
        : `Publish a new version of the Gentic App "${name}" and rename it "${renamedTo}"?`,
  restore: ({ name, version, renamedTo }: GenticAppApproval) =>
    renamedTo === undefined
      ? `Restore version ${version} of the Gentic App "${name}"?`
      : `Restore version ${version} of the Gentic App "${name}" and rename it "${renamedTo}"?`,
};

/** The turn a thread was on when it sent something out, or left work running that later reported. */
const runAt = Effect.fnUntraced(function* (
  threads: Threads,
  threadId: ThreadId,
  at: DateTime.Utc,
  except: RunId,
) {
  const { runs } = yield* threads.getThreadRecords(threadId, ["runs"]);
  return runs
    .filter(
      ({ id, startedAt }) =>
        id !== except && startedAt !== null && DateTime.isLessThanOrEqualTo(startedAt, at),
    )
    .reduce<(typeof runs)[number] | undefined>(
      (latest, run) => (latest === undefined || run.ordinal > latest.ordinal ? run : latest),
      undefined,
    );
});

/**
 * Whether a scheduled task started this turn, directly or through what it set off: restarts, wakes,
 * delegated work, and threads its agent created or wrote to.
 */
const startedBySchedule = Effect.fn("GenticAppApprovals.startedBySchedule")(
  function* (threads: Threads, start: { readonly threadId: ThreadId; readonly runId: RunId }) {
    let { threadId, runId } = start;
    for (let hop = 0; hop < MAX_ORIGIN_HOPS; hop += 1) {
      const { thread, runs } = yield* threads.getThreadRecords(threadId, ["runs"], {
        runIds: [runId],
      });
      const run = runs.find((candidate) => candidate.id === runId);
      if (run === undefined) return false;
      const message = (yield* threads.getMessagesById(threadId, [run.userMessageId])).get(
        run.userMessageId,
      );
      if (message === undefined) return false;
      if (message.scheduledTaskId !== undefined) return true;
      const named =
        run.restartContinuationOfRunId ??
        run.usageLimitContinuationOfRunId ??
        message.notification?.sourceRunId ??
        message.delegatedCompletion?.parentRunId;
      if (named !== undefined) {
        runId = named;
        continue;
      }
      if (message.createdBy === "user") return false;
      const { lineage, launchedFrom } = thread;
      const creator =
        lineage.relationshipToParent === "subagent"
          ? lineage.parentThreadId
          : launchedFrom?.threadId;
      const sender: ThreadId =
        message.senderThreadId ?? (run.ordinal === 1 ? creator : undefined) ?? threadId;
      const earlier = yield* runAt(threads, sender, message.createdAt, runId);
      if (earlier === undefined) return false;
      threadId = sender;
      runId = earlier.id;
    }
    return false;
  },
  // The origin can be a deleted thread or on another machine. Asking is the safe answer then.
  Effect.catch((error) =>
    Effect.logWarning("Could not trace what started a turn", { error: error.message }).pipe(
      Effect.as(false),
    ),
  ),
);

/** The answer in a stored event, or `closed` when the turn that asked is over. */
const answerIn = (
  { event }: OrchestrationV2StoredEvent,
  asked: { readonly requestId: RuntimeRequestId; readonly run: { id: RunId; rootNodeId: string } },
): Option.Option<ProviderApprovalDecision | "closed"> => {
  if (event.type === "runtime-request.updated" && event.payload.id === asked.requestId) {
    if (event.payload.status === "pending") return Option.none();
    return Option.some(
      event.payload.status === "resolved" ? (event.payload.decision ?? "closed") : "closed",
    );
  }
  // A steer restarts the turn under a new root, and this call's answer no longer reaches it.
  return event.type === "run.updated" &&
    event.payload.id === asked.run.id &&
    (ThreadManagementService.isTerminalRunStatus(event.payload.status) ||
      event.payload.rootNodeId !== asked.run.rootNodeId)
    ? Option.some("closed")
    : Option.none();
};

/**
 * Asks the user before an agent changes a Gentic App, when the calling thread's mode calls for it.
 * Every tool that changes an app or its data goes through here: Gentic's tools are pre-approved in
 * some providers, so their own prompts can't be relied on. Fails, with the reason for the agent,
 * when the answer is no or there is nobody to ask.
 */
export const requireApproval = Effect.fn("GenticAppApprovals.requireApproval")(function* (input: {
  readonly approval: GenticAppApproval & { readonly action: keyof typeof prompts };
  readonly alwaysAllowed: boolean;
  readonly rule: GenticAppApprovalRule;
}) {
  const { approval, rule } = input;
  const { scope, threads, limits } = yield* loadCaller();
  const mode = isRuntimeModeAbove(limits.runtimeMode, scope.runtimeModeCeiling)
    ? scope.runtimeModeCeiling
    : limits.runtimeMode;
  if (rule === "stricter-modes" && (mode === "full-access" || input.alwaysAllowed)) {
    return "allowed" as const satisfies GenticAppApprovalResult;
  }
  const nothingChanged = `Nothing changed in "${approval.name}".`;
  const allowHint =
    rule === "every-time"
      ? ""
      : approval.isNew === true
        ? " Ask the user to have you publish it from a thread they are in."
        : ' The user can turn on "Always allow agents" on the app\'s page in Gentic.';

  const { thread } = scope;
  if (thread === undefined) {
    return yield* denied(
      `This needs the user's approval, and only an agent in a Gentic thread can ask for it. ${nothingChanged}${allowHint}`,
    );
  }
  const { threadId } = thread;
  const { runs } = yield* threads
    .getThreadRecords(threadId, ["runs"], {
      runStatuses: ThreadManagementService.ACTIVE_RUN_STATUSES,
    })
    .pipe(Effect.mapError(unavailable));
  const run = ThreadManagementService.latestActiveRun({ runs });
  if (
    run === undefined ||
    run.rootNodeId === null ||
    run.providerInstanceId !== thread.providerInstanceId
  ) {
    return yield* denied(
      `This needs the user's approval, which can only be asked for during a running turn. ${nothingChanged} Try again in the thread's next turn.${allowHint}`,
    );
  }
  if (yield* startedBySchedule(threads, { threadId, runId: run.id })) {
    return yield* denied(
      `This needs the user's approval, and a scheduled task has nobody to ask. ${nothingChanged}${allowHint}`,
    );
  }

  const random = yield* SecureRandom.SecureRandom;
  const requestId = RuntimeRequestId.make(`runtime-request:gentic-app:${yield* random.uuidV4()}`);
  const { id: runId, rootNodeId } = run;
  const options: ReadonlyArray<ProviderApprovalOption> = [
    { decision: "decline", label: "Decline" },
    ...(rule === "every-time"
      ? []
      : [{ decision: "acceptAlways" as const, label: "Always allow for this app" }]),
    { decision: "accept", label: "Allow once" },
  ];
  const requestCommandId = yield* newCommandId();
  const cancelCommandId = yield* newCommandId();
  // Only this call can act on the answer, so the card must not outlive it.
  const closeCard = threads
    .dispatch({
      type: "gentic_app.approval.cancel",
      commandId: cancelCommandId,
      threadId,
      requestId,
    })
    .pipe(
      Effect.catch((error) =>
        Effect.logWarning("Could not close a Gentic App approval", { error: error.message }),
      ),
    );
  const decision = yield* Effect.acquireUseRelease(
    threads
      .dispatch({
        type: "gentic_app.approval.request",
        commandId: requestCommandId,
        threadId,
        runId,
        nodeId: rootNodeId,
        requestId,
        prompt: prompts[approval.action](approval),
        genticApp: approval,
        options,
      })
      .pipe(Effect.mapError(dispatchFailure)),
    ({ sequence }) =>
      Stream.mergeAll(
        (["runtime-request.updated", "run.updated"] as const).map((eventType) =>
          threads.streamStoredEventsFrom({ threadId, afterSequence: sequence, eventType }),
        ),
        { concurrency: "unbounded" },
      ).pipe(
        Stream.map((stored) => answerIn(stored, { requestId, run: { id: runId, rootNodeId } })),
        Stream.filter(Option.isSome),
        Stream.runHead,
        Effect.map((head) => Option.getOrElse(Option.flatten(head), () => "closed" as const)),
        Effect.mapError(unavailable),
        Effect.timeoutOrElse({
          duration: ANSWER_TIMEOUT,
          orElse: () => Effect.succeed("timed-out" as const),
        }),
      ),
    (_, exit) =>
      Exit.isSuccess(exit) && exit.value !== "closed" && exit.value !== "timed-out"
        ? Effect.void
        : closeCard,
  );
  yield* Effect.annotateCurrentSpan({ "gentic_app.approval": decision });
  switch (decision) {
    case "accept":
    case "acceptForSession":
      return "allowed" as const satisfies GenticAppApprovalResult;
    case "acceptAlways":
      return rule === "every-time" ? ("allowed" as const) : ("always" as const);
    case "decline":
    case "cancel":
      return yield* denied(
        `The user declined. ${nothingChanged} Don't try again unless they ask you to.`,
      );
    case "timed-out":
      return yield* denied(
        `The user didn't answer in time. ${nothingChanged} Tell them it is waiting for their approval, and try again when they are back.`,
      );
    case "closed":
      return yield* denied(
        `The turn ended or changed before the user answered. ${nothingChanged} Try again if it is still wanted.`,
      );
  }
});
