import * as Schema from "effect/Schema";

import {
  ForwardCompatibleArray,
  GenticAppId,
  IsoDateTime,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

// Gentic Apps: tools an agent built, with their own screen, owned by an environment. Not MCP Apps,
// which live inside a thread. The app's code is untrusted; see docs/internals/19_gentic-apps.md.

export const GenticAppName = TrimmedNonEmptyString.check(Schema.isMaxLength(60));
export const GenticAppIcon = TrimmedNonEmptyString.check(
  Schema.isMaxLength(16),
  Schema.isPattern(/^\P{L}+$/u, { message: "Use one emoji, such as 🧮, not a word." }),
).annotate({ description: "One emoji, such as 🧮. Not a word." });

/** A path in the app's folder, such as `App.tsx` or `components/List.tsx`. */
export const GenticAppSourcePath = Schema.String.check(
  Schema.isPattern(/^(?:[A-Za-z0-9_-]+\/){0,4}[A-Za-z0-9_-]+\.(?:tsx|ts|jsx|js)$/),
  Schema.isMaxLength(200),
);

export const GenticAppSourceFile = Schema.Struct({
  path: GenticAppSourcePath,
  content: Schema.String.check(Schema.isMaxLength(200_000)),
});
export type GenticAppSourceFile = typeof GenticAppSourceFile.Type;

/** What an agent publishes: the manifest and every source file. */
export const GenticAppSource = Schema.Struct({
  name: GenticAppName,
  icon: GenticAppIcon,
  entry: GenticAppSourcePath.annotate({
    description: "The file whose default export is the app's root component.",
  }),
  files: Schema.Array(GenticAppSourceFile).check(Schema.isMinLength(1), Schema.isMaxLength(50)),
});
export type GenticAppSource = typeof GenticAppSource.Type;

export const GenticApp = Schema.Struct({
  id: GenticAppId,
  name: TrimmedNonEmptyString,
  icon: TrimmedNonEmptyString,
  /** Goes up by one with each publish; clients reload the app when it changes. */
  version: Schema.Int,
  /** The thread that last published it, kept only as a link. */
  threadId: Schema.optional(ThreadId),
  /** Agents may publish it and change its data without asking, in any mode. Never covers deletion. */
  alwaysAllowed: Schema.optionalKey(Schema.Boolean),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type GenticApp = typeof GenticApp.Type;

export const GenticAppListInput = Schema.Struct({});
export type GenticAppListInput = typeof GenticAppListInput.Type;

export const GenticAppListResult = Schema.Struct({
  apps: ForwardCompatibleArray(GenticApp),
});
export type GenticAppListResult = typeof GenticAppListResult.Type;

export const GenticAppOpenInput = Schema.Struct({ appId: GenticAppId });
export type GenticAppOpenInput = typeof GenticAppOpenInput.Type;

export const GenticAppOpenResult = Schema.Struct({
  /** The wrapper page, relative to the environment's HTTP origin. It carries its own access. */
  relativeUrl: Schema.String,
  version: Schema.Int,
  expiresAt: Schema.Number,
});
export type GenticAppOpenResult = typeof GenticAppOpenResult.Type;

export const GenticAppSetAlwaysAllowedInput = Schema.Struct({
  appId: GenticAppId,
  alwaysAllowed: Schema.Boolean,
});
export type GenticAppSetAlwaysAllowedInput = typeof GenticAppSetAlwaysAllowedInput.Type;

/**
 * What an agent asks to do to an app, so clients can word the question in the user's language.
 * They show the approval's own `prompt` for an action they don't know.
 */
export const GenticAppApproval = Schema.Struct({
  /** `publish` today. Open, so an older client still decodes the approval of a newer action. */
  action: Schema.String,
  name: Schema.String,
  /** The app does not exist yet. */
  isNew: Schema.optionalKey(Schema.Boolean),
  /** The name the app gets, when the publish renames it. */
  renamedTo: Schema.optionalKey(Schema.String),
});
export type GenticAppApproval = typeof GenticAppApproval.Type;

export class GenticAppError extends Schema.TaggedError<GenticAppError>()("GenticAppError", {
  message: Schema.String,
  appId: Schema.optional(GenticAppId),
  cause: Schema.optional(Schema.Defect()),
}) {}
