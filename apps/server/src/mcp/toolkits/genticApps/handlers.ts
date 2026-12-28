import { OrchestratorMcpFailure, type GenticAppError } from "@gentic/contracts";
import * as Effect from "effect/Effect";
import { requireApproval } from "../../../genticApps/GenticAppApprovals.ts";
import * as GenticApps from "../../../genticApps/GenticApps.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { GenticAppToolkit } from "./tools.ts";

const NEXT =
  "Published. The user opens it from its card in this thread. An app already open reloads to this version by itself, or offers a reload if the user has been using it.";

const toFailure = (error: GenticAppError | OrchestratorMcpFailure) =>
  error._tag === "OrchestratorMcpFailure"
    ? error
    : new OrchestratorMcpFailure({ code: "invalid_request", message: error.message });

const linkedCallers = { refused: "change this environment's Gentic Apps" } as const;

/** Drafts are per thread; an outside MCP client has none, so its session stands in. */
const draftOwner = McpInvocationContext.pendingUploadOwner;

export const layer = McpToolAccess.toLayer(GenticAppToolkit, {
  gentic_app_draft: McpToolAccess.writes(
    (change) =>
      Effect.gen(function* () {
        const scope = yield* McpInvocationContext.McpInvocationContext;
        const apps = yield* GenticApps.GenticApps;
        return yield* apps
          .writeDraft({ ...change, owner: draftOwner(scope) })
          .pipe(Effect.mapError(toFailure));
      }),
    { linkedCallers },
  ),
  gentic_app_publish: McpToolAccess.writes(
    ({ appId, baseVersion }) =>
      Effect.gen(function* () {
        const scope = yield* McpInvocationContext.McpInvocationContext;
        const apps = yield* GenticApps.GenticApps;
        const genticApp = yield* apps
          .publish({
            owner: draftOwner(scope),
            appId,
            baseVersion,
            threadId: scope.thread?.threadId,
            approve: ({ stored, name }) =>
              requireApproval({
                approval: {
                  action: "publish",
                  name: stored?.name ?? name,
                  ...(stored === undefined ? { isNew: true } : {}),
                  ...(stored === undefined || stored.name === name ? {} : { renamedTo: name }),
                },
                alwaysAllowed: stored?.alwaysAllowed === true,
                rule: "stricter-modes",
              }),
          })
          .pipe(Effect.mapError(toFailure));
        return { genticApp, next: NEXT };
      }),
    { linkedCallers },
  ),
  gentic_app_read: McpToolAccess.reads(({ appId, paths, draft }) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const apps = yield* GenticApps.GenticApps;
      return yield* apps
        .read({ appId, paths, draftOwner: draft === true ? draftOwner(scope) : undefined })
        .pipe(Effect.mapError(toFailure));
    }),
  ),
  gentic_app_list: McpToolAccess.reads(() =>
    GenticApps.GenticApps.pipe(
      Effect.flatMap((apps) => apps.list()),
      Effect.map(({ apps }) => ({ apps })),
      Effect.mapError(toFailure),
    ),
  ),
});
