import {
  GenticApp,
  GenticAppDraft,
  GenticAppId,
  GenticAppManifest,
  GenticAppSourceFile,
  GenticAppSourcePath,
  GenticAppSourceResult,
  GenticAppVersionsResult,
  OrchestratorMcpFailure,
} from "@gentic/contracts";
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

const AppDraftTool = Tool.make("gentic_app_draft", {
  ...shared,
  description:
    "Write a Gentic App: a small React tool the user keeps in Gentic and opens again. Use it when the user asks for an app or tool for themselves, or for a change to one; never for their project's code. It writes your thread's draft; `gentic_app_publish` makes that live. A new app needs `name`, `icon`, `entry` and `files`. To change one, read it, then pass `appId`, `baseVersion` and only the files that change, or edit files in the returned `dir`. Write TSX with `gentic/ui` (Page, Card, Stack, Row, Button, Input, DateInput, List, Progress, Dialog...) and `gentic/charts` (LineChart, DonutChart, <BarChart label data x y>), in the user's theme. Import nothing else but `react` and its own files. No CSS files: use style props or <style>. Sandboxed: no web requests, storage or access to the user's files or Gentic, so put its data in the source.",
  parameters: Schema.Struct({
    appId: Schema.optionalKey(GenticAppId),
    baseVersion: Schema.optionalKey(Schema.Int.annotate({ description: "The version you read." })),
    name: Schema.optionalKey(GenticAppManifest.fields.name),
    icon: Schema.optionalKey(GenticAppManifest.fields.icon),
    entry: Schema.optionalKey(GenticAppManifest.fields.entry),
    files: Schema.optionalKey(Schema.Array(GenticAppSourceFile)),
    removeFiles: Schema.optionalKey(Schema.Array(GenticAppSourcePath)),
  }),
  success: GenticAppDraft,
})
  .annotate(Tool.Title, "Draft Gentic App")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileGenticAppsOff);

const AppPublishTool = Tool.make("gentic_app_publish", {
  ...shared,
  description: "Publish your thread's draft of a Gentic App.",
  parameters: Schema.Struct({
    appId: GenticAppId,
    baseVersion: Schema.Int.annotate({ description: "From gentic_app_draft." }),
  }),
  success: Schema.Struct({ genticApp: GenticApp, next: Schema.String }),
})
  .annotate(Tool.Title, "Publish Gentic App")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileGenticAppsOff);

const AppReadTool = Tool.make("gentic_app_read", {
  ...shared,
  description: "Read a Gentic App's source. Ask for `omitted` files with `paths`.",
  parameters: Schema.Struct({
    appId: GenticAppId,
    paths: Schema.optionalKey(Schema.Array(GenticAppSourcePath)),
    draft: Schema.optionalKey(Schema.Boolean.annotate({ description: "Your draft instead." })),
  }),
  success: GenticAppSourceResult,
})
  .annotate(Tool.Title, "Read Gentic App")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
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

const AppVersionsTool = Tool.make("gentic_app_versions", {
  ...shared,
  description: "List a Gentic App's versions: when and from which thread each was published.",
  parameters: Schema.Struct({ appId: GenticAppId }),
  success: GenticAppVersionsResult,
})
  .annotate(Tool.Title, "List Gentic App versions")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileGenticAppsOff);

const AppRestoreTool = Tool.make("gentic_app_restore", {
  ...shared,
  description:
    "Publish an earlier version of a Gentic App again, as a new version. The app's data stays as it is.",
  parameters: Schema.Struct({
    appId: GenticAppId,
    version: Schema.Int.annotate({ description: "The version to bring back." }),
    baseVersion: Schema.Int.annotate({ description: "The running version." }),
  }),
  success: Schema.Struct({ genticApp: GenticApp, next: Schema.String }),
})
  .annotate(Tool.Title, "Restore Gentic App version")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileGenticAppsOff);

export const GenticAppToolkit = Toolkit.make(
  AppDraftTool,
  AppPublishTool,
  AppReadTool,
  AppListTool,
  AppVersionsTool,
  AppRestoreTool,
);
