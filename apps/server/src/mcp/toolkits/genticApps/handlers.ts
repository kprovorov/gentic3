import { OrchestratorMcpFailure, type GenticAppError } from "@gentic/contracts";
import * as Effect from "effect/Effect";
import { requireApproval } from "../../../genticApps/GenticAppApprovals.ts";
import * as GenticApps from "../../../genticApps/GenticApps.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { GenticAppToolkit } from "./tools.ts";

const NEXT =
  "Published. The user opens it from its card in this thread; an open app reloads to this version.";

const toFailure = (error: GenticAppError | OrchestratorMcpFailure) =>
  error._tag === "OrchestratorMcpFailure"
    ? error
    : new OrchestratorMcpFailure({ code: "invalid_request", message: error.message });

const linkedCallers = { refused: "publish this environment's Gentic Apps" } as const;

export const layer = McpToolAccess.toLayer(GenticAppToolkit, {
  gentic_app_publish: McpToolAccess.writes(
    ({ appId, name, icon, entry, files }) =>
      Effect.gen(function* () {
        const scope = yield* McpInvocationContext.McpInvocationContext;
        const apps = yield* GenticApps.GenticApps;
        const genticApp = yield* apps
          .publish({
            appId,
            source: { name, icon, entry, files },
            threadId: scope.thread?.threadId,
            approve: (stored) =>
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
  gentic_app_list: McpToolAccess.reads(() =>
    GenticApps.GenticApps.pipe(
      Effect.flatMap((apps) => apps.list()),
      Effect.map(({ apps }) => ({ apps })),
      Effect.mapError(toFailure),
    ),
  ),
});
