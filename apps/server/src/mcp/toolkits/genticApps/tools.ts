import { GenticApp, GenticAppId, GenticAppSource, OrchestratorMcpFailure } from "@gentic/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import * as GenticApps from "../../../genticApps/GenticApps.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    GenticApps.GenticApps,
    SecureRandom.SecureRandom,
  ],
};

const AppPublishTool = Tool.make("gentic_app_publish", {
  ...shared,
  description:
    "Publish a Gentic App: a small React tool with its own full-screen view that the user keeps in Gentic and opens again later. Use it when the user asks for an app or tool for themselves; never for their project's code. Without `appId`, creates one; with `appId`, publishes its next version, replacing every file. Write TSX; `entry` default-exports the root component. Imports: only `react`, `react/jsx-runtime`, `react-dom/client` and the app's own files. No CSS files: use style props or a <style> element. The app runs sandboxed: no web requests, no storage, no access to the user's files or Gentic, so put the data it needs in the source.",
  parameters: Schema.Struct({
    appId: Schema.optionalKey(
      GenticAppId.annotate({ description: "Publish a new version of this app." }),
    ),
    ...GenticAppSource.fields,
  }),
  success: Schema.Struct({ genticApp: GenticApp, next: Schema.String }),
})
  .annotate(Tool.Title, "Publish Gentic App")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileGenticAppsOff);

const AppListTool = Tool.make("gentic_app_list", {
  ...shared,
  description: "List this environment's Gentic Apps with their ids, names and versions.",
  success: Schema.Struct({ apps: Schema.Array(GenticApp) }),
})
  .annotate(Tool.Title, "List Gentic Apps")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileGenticAppsOff);

export const GenticAppToolkit = Toolkit.make(AppPublishTool, AppListTool);
