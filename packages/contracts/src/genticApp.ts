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

/** The most characters one source file can have. */
export const GENTIC_APP_MAX_FILE_LENGTH = 200_000;

export const GenticAppSourceFile = Schema.Struct({
  path: GenticAppSourcePath,
  content: Schema.String.check(Schema.isMaxLength(GENTIC_APP_MAX_FILE_LENGTH)),
});
export type GenticAppSourceFile = typeof GenticAppSourceFile.Type;

export const GenticAppManifest = Schema.Struct({
  name: GenticAppName,
  icon: GenticAppIcon,
  entry: GenticAppSourcePath.annotate({
    description: "The file whose default export is the app's root component.",
  }),
});
export type GenticAppManifest = typeof GenticAppManifest.Type;

/** The most files one app can have. */
export const GENTIC_APP_MAX_FILES = 50;

/** Everything a version is built from: the manifest and every source file. */
export interface GenticAppSource extends GenticAppManifest {
  readonly files: ReadonlyArray<GenticAppSourceFile>;
}

/** An app's source as an agent reads it. */
export const GenticAppSourceResult = Schema.Struct({
  appId: GenticAppId,
  /** The version this source is, or for a draft, started from. A change to it names this version. */
  baseVersion: Schema.Int,
  name: Schema.String,
  icon: Schema.String,
  entry: Schema.String,
  files: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })),
  /** Files left out to keep the result short; ask for them by path. */
  omitted: Schema.Array(Schema.String),
});
export type GenticAppSourceResult = typeof GenticAppSourceResult.Type;

/** One thread's private copy of an app, before it is published. */
export const GenticAppDraft = Schema.Struct({
  appId: GenticAppId,
  /** The published version the draft started from; 0 for an app not published yet. */
  baseVersion: Schema.Int,
  name: Schema.String,
  icon: Schema.String,
  entry: Schema.String,
  /** The folder holding the draft's files, on the environment's machine. */
  dir: Schema.String,
  files: Schema.Array(Schema.String),
  /** Set when this took the place of unpublished work, so the agent knows to redo it. */
  replacedDraft: Schema.optionalKey(Schema.String),
});
export type GenticAppDraft = typeof GenticAppDraft.Type;

export const GenticApp = Schema.Struct({
  id: GenticAppId,
  name: TrimmedNonEmptyString,
  icon: TrimmedNonEmptyString,
  /** Goes up by one with each publish; clients with the app open reload it or offer to. */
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

/** One published state of an app's code. */
export const GenticAppVersion = Schema.Struct({
  version: Schema.Int,
  /** Absent for a version published before servers recorded it. */
  publishedAt: Schema.optionalKey(IsoDateTime),
  /** The thread whose agent published it, kept only as a link. Absent when the user restored it. */
  threadId: Schema.optionalKey(ThreadId),
  /** The version whose code this one brought back. */
  restoredFrom: Schema.optionalKey(Schema.Int),
});
export type GenticAppVersion = typeof GenticAppVersion.Type;

export const GenticAppVersionsInput = Schema.Struct({ appId: GenticAppId });
export type GenticAppVersionsInput = typeof GenticAppVersionsInput.Type;

export const GenticAppVersionsResult = Schema.Struct({
  /** Newest first, starting with the running one. */
  versions: Schema.Array(GenticAppVersion),
});
export type GenticAppVersionsResult = typeof GenticAppVersionsResult.Type;

export const GenticAppRestoreInput = Schema.Struct({
  appId: GenticAppId,
  version: Schema.Int.annotate({ description: "The version to bring back." }),
  /** As the caller saw it: a restore is refused when the app has moved on. */
  baseVersion: Schema.Int.annotate({ description: "The running version." }),
});
export type GenticAppRestoreInput = typeof GenticAppRestoreInput.Type;

/**
 * What an agent asks to do to an app, so clients can word the question in the user's language.
 * They show the approval's own `prompt` for an action they don't know.
 */
export const GenticAppApproval = Schema.Struct({
  /** `publish` or `restore`. Open, so an older client still decodes the approval of a newer action. */
  action: Schema.String,
  name: Schema.String,
  /** The app does not exist yet. */
  isNew: Schema.optionalKey(Schema.Boolean),
  /** The name the app gets, when the action renames it. */
  renamedTo: Schema.optionalKey(Schema.String),
  /** The version a `restore` brings back. */
  version: Schema.optionalKey(Schema.Int),
});
export type GenticAppApproval = typeof GenticAppApproval.Type;

export class GenticAppError extends Schema.TaggedError<GenticAppError>()("GenticAppError", {
  message: Schema.String,
  appId: Schema.optional(GenticAppId),
  cause: Schema.optional(Schema.Defect()),
}) {}
