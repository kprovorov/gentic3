import {
  GENTIC_APP_MAX_FILES,
  GenticApp,
  type GenticAppDraft,
  GenticAppError,
  GenticAppId,
  type GenticAppListResult,
  GenticAppManifest,
  type GenticAppOpenResult,
  type GenticAppRestoreInput,
  type GenticAppSetAlwaysAllowedInput,
  type GenticAppSource,
  type GenticAppSourceFile,
  GenticAppSourcePath,
  type GenticAppSourceResult,
  GenticAppVersion,
  type GenticAppVersionsResult,
  type ThreadId,
} from "@gentic/contracts";
import {
  GENTIC_APP_BOOT_FILE,
  GENTIC_APP_FONTS,
  GENTIC_APP_LIBRARIES,
  GENTIC_APP_ROUTE_PREFIX,
  type GenticAppResponse,
  genticAppBootScript,
  genticAppDocumentResponse,
  genticAppFontResponse,
  genticAppNotFoundResponse,
  genticAppScriptResponse,
  genticAppWrapperResponse,
} from "@gentic/shared/genticAppSandbox";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as Struct from "effect/Struct";

import * as PayloadSigner from "../auth/PayloadSigner.ts";
import * as ServerConfig from "../config.ts";
import { rawAsset, rawAssetBytes } from "../rawAsset.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import type { GenticAppApprovalResult } from "./GenticAppApprovals.ts";
import {
  buildGenticApp,
  formatBuildProblems,
  type GenticAppBuildProblem,
  moduleExports,
  outputPath,
} from "./GenticAppBuild.ts";
import {
  MAX_SOURCE_BYTES,
  readSourceFolder,
  TOO_LARGE,
  TOO_MANY_FILES,
  walkFolder,
} from "./GenticAppSourceFolder.ts";

/** With the source size cap, bounds what a looping agent can store; far more than anyone opens. */
const MAX_APPS = 100;
/** Across every thread and app. Bounds what a looping agent can store before cleanup runs. */
const MAX_DRAFTS = 200;
/** A draft nobody has edited for this long is abandoned. */
const DRAFT_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
/** Some providers cut long tool results, so a read stops here and names what it left out. */
const MAX_READ_LENGTH = 60_000;
/** The user can restore any of these, and a page still running one keeps loading its files. */
const KEPT_VERSIONS = 20;
/** An open app's files load with this; reopening the page mints a fresh one. */
const ACCESS_TTL_MS = 12 * 60 * 60 * 1000;

const APP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SERVED_SCRIPT_PATTERN = /^(?:[A-Za-z0-9_-]+\/){0,4}[A-Za-z0-9_-]+\.js$/;
const LIBRARY_FILES = new Set<string>(Object.values(GENTIC_APP_LIBRARIES));

const Manifest = Schema.Struct({
  name: Schema.String,
  icon: Schema.String,
  entry: GenticAppSourcePath,
});
const decodeApp = Schema.decodeUnknownEffect(Schema.fromJsonString(GenticApp));
const encodeApp = Schema.encodeEffect(Schema.fromJsonString(GenticApp));
const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest));
const encodeManifest = Schema.encodeEffect(Schema.fromJsonString(Manifest));
const decodePublishableManifest = Schema.decodeUnknownEffect(GenticAppManifest);

/** Kept beside the draft's files rather than among them, where an agent might edit it. */
const DraftRecord = Schema.Struct({ appId: GenticAppId, baseVersion: Schema.Int });
const decodeDraftRecord = Schema.decodeUnknownEffect(Schema.fromJsonString(DraftRecord));
const encodeDraftRecord = Schema.encodeEffect(Schema.fromJsonString(DraftRecord));

interface BuiltSource {
  readonly source: GenticAppSource;
  readonly modules: ReadonlyMap<string, string>;
}

/** Kept beside a version's source, so what is known about it goes when the version does. */
const VersionRecord = GenticAppVersion.mapFields(Struct.omit(["version"]));
type VersionRecord = typeof VersionRecord.Type;
const decodeVersionRecord = Schema.decodeUnknownEffect(Schema.fromJsonString(VersionRecord));
const encodeVersionRecord = Schema.encodeEffect(Schema.fromJsonString(VersionRecord));

export class GenticApps extends Context.Service<
  GenticApps,
  {
    readonly list: () => Effect.Effect<GenticAppListResult, GenticAppError>;
    readonly subscribeList: () => Stream.Stream<GenticAppListResult, GenticAppError>;
    /** The app's running source or, with a `draftOwner`, that owner's draft of it. */
    readonly read: (input: {
      readonly appId: GenticAppId;
      readonly draftOwner?: string | undefined;
      readonly paths?: ReadonlyArray<string> | undefined;
    }) => Effect.Effect<GenticAppSourceResult, GenticAppError>;
    /**
     * Changes the owner's draft: a new app without an `appId`, otherwise a copy of the version named
     * by `baseVersion`, which must be the current one. The running app is untouched.
     */
    readonly writeDraft: (input: {
      readonly owner: string;
      readonly appId?: GenticAppId | undefined;
      readonly baseVersion?: number | undefined;
      readonly name?: string | undefined;
      readonly icon?: string | undefined;
      readonly entry?: string | undefined;
      readonly files?: ReadonlyArray<GenticAppSourceFile> | undefined;
      readonly removeFiles?: ReadonlyArray<string> | undefined;
    }) => Effect.Effect<GenticAppDraft, GenticAppError>;
    /**
     * Builds the owner's draft and makes it the running version. Refused when the app has moved on
     * from the version the draft started from; a refusal or failed build changes nothing. A draft
     * edited while `approve` ran is kept, starting from the version just published.
     */
    readonly publish: <E, R>(input: {
      readonly owner: string;
      readonly appId: GenticAppId;
      readonly baseVersion: number;
      readonly threadId?: ThreadId | undefined;
      /**
       * Runs once the draft has built and before anything is saved, with the app as it is stored, or
       * nothing for a new one, and the name it would get. Its failure leaves the app unchanged.
       */
      readonly approve: (change: {
        readonly stored: GenticApp | undefined;
        readonly name: string;
      }) => Effect.Effect<GenticAppApprovalResult, E, R>;
    }) => Effect.Effect<
      { readonly app: GenticApp; readonly keptDraft: boolean },
      GenticAppError | E,
      R
    >;
    /** The versions that can still be restored, newest first. */
    readonly versions: (
      appId: GenticAppId,
    ) => Effect.Effect<GenticAppVersionsResult, GenticAppError>;
    /**
     * Publishes an earlier version's source as the next version, so the restore can be undone too.
     * Only code comes back: the app's data stays as it is. Refused when the app has moved on from
     * `baseVersion`.
     */
    readonly restore: <E, R>(
      input: GenticAppRestoreInput & {
        /** The thread whose agent asked; absent when the user restores it themselves. */
        readonly threadId?: ThreadId | undefined;
        /** As for `publish`. */
        readonly approve: (change: {
          readonly stored: GenticApp;
          readonly name: string;
        }) => Effect.Effect<GenticAppApprovalResult, E, R>;
      },
    ) => Effect.Effect<GenticApp, GenticAppError | E, R>;
    /** Whether agents may publish the app and change its data without asking the user. */
    readonly setAlwaysAllowed: (
      input: GenticAppSetAlwaysAllowedInput,
    ) => Effect.Effect<GenticApp, GenticAppError>;
    /** Removes drafts nobody has edited for a week. Runs daily by itself. */
    readonly removeAbandonedDrafts: Effect.Effect<void>;
    /** A URL to the app's newest version that loads without a session, for a short while. */
    readonly open: (appId: GenticAppId) => Effect.Effect<GenticAppOpenResult, GenticAppError>;
    /** Answers a request under the route prefix; `path` is what follows it. Never redirects. */
    readonly serve: (input: {
      readonly path: string;
      readonly origin: string;
    }) => Effect.Effect<GenticAppResponse<string | Uint8Array>>;
  }
>()("@kprovorov/gentic/genticApps/GenticApps") {}

const fail = (message: string, extra?: { appId?: GenticAppId | undefined; cause?: unknown }) =>
  new GenticAppError({ message, ...extra });

const unknownApp = (appId: GenticAppId, cause?: unknown) =>
  fail(`No Gentic App has id ${appId}. Call gentic_app_list.`, { appId, cause });

const movedOn = (appId: GenticAppId, current: number, base: number, hasDraft: boolean) =>
  fail(
    `The app is at version ${current} now, but your change started from version ${base}, so it would undo someone else's work. Nothing was published. Read version ${current} with gentic_app_read, then make your changes again with gentic_app_draft and baseVersion ${current}, which starts a fresh draft.${hasDraft ? " Until then gentic_app_read with draft: true still returns your old one." : ""}`,
    { appId },
  );

const notTheDraftsVersion = (appId: GenticAppId, base: number, named: number) =>
  fail(
    `Your draft started from version ${base}, not ${named}. Check it with gentic_app_read and draft: true, then pass baseVersion ${base}.`,
    { appId },
  );

/** Why a change naming version `named` can't go ahead, given the owner's draft if there is one. */
const wrongVersion = (
  appId: GenticAppId,
  current: number,
  named: number,
  draft: { readonly baseVersion: number } | undefined,
) =>
  draft?.baseVersion === current
    ? notTheDraftsVersion(appId, current, named)
    : movedOn(appId, current, named, draft !== undefined);

const doesNotBuild = (appId: GenticAppId, problems: ReadonlyArray<GenticAppBuildProblem>) =>
  fail(
    `The app did not build, so nothing was published. Fix these in the draft and publish again:\n${formatBuildProblems(problems)}`,
    { appId },
  );

/** Read by the user as well as by agents, so it names no tool. */
const movedOnSinceRestore = (appId: GenticAppId, current: number, base: number) =>
  fail(
    `The app is at version ${current} now, not ${base}, so nothing was restored. Look at its versions again before you restore one.`,
    { appId },
  );

const byteLength = (text: string) => Buffer.byteLength(text, "utf8");

const OFF_MESSAGE = "Gentic Apps are off. The user can turn them on in Settings, under Labs.";

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const settings = yield* ServerSettings.ServerSettingsService;
  const { genticAppsDir } = yield* ServerConfig.ServerConfig;
  const signer = yield* PayloadSigner.make("gentic-apps-signing-key");
  const digest = yield* Digest.Digest;
  const writes = yield* Semaphore.make(1);
  const changes = yield* PubSub.sliding<void>(1);

  const libraries = new Map(
    [...LIBRARY_FILES].map((file) => [
      file,
      rawAsset(`genticApps/lib/${file.replace(/\.js$/, ".raw.js")}` as `${string}.raw.js`),
    ]),
  );
  const libraryHash = (yield* digest.digestHex(
    Digest.sha256,
    new TextEncoder().encode([...libraries.values()].join("\0")),
  )).slice(0, 16);

  const libraryExports = new Map(
    Object.entries(GENTIC_APP_LIBRARIES).map(([specifier, file]) => [
      specifier,
      moduleExports(libraries.get(file) ?? ""),
    ]),
  );
  const fonts = new Map(
    Object.keys(GENTIC_APP_FONTS).map((file) => [
      file,
      rawAssetBytes(`genticApps/lib/${file.slice("__gentic/".length, -".woff2".length)}.raw.woff2`),
    ]),
  );

  const requireEnabled = settings.getSettings.pipe(
    Effect.mapError((cause) => fail("Could not read settings.", { cause })),
    Effect.flatMap(({ genticAppsEnabled }) =>
      genticAppsEnabled ? Effect.void : Effect.fail(fail(OFF_MESSAGE)),
    ),
  );

  const appDir = (id: string) => path.join(genticAppsDir, id);
  const versionDir = (id: string, version: number) => path.join(appDir(id), `v${version}`);
  // Outside every app's folder, so no link to an app can reach a draft.
  const draftsDir = path.join(genticAppsDir, "drafts");
  const draftDir = (id: string, owner: string) =>
    digest
      .digestHex(Digest.sha256, new TextEncoder().encode(owner))
      .pipe(Effect.map((hash) => path.join(draftsDir, `${id}.${hash.slice(0, 32)}`)));

  const readApp = (id: string) =>
    fs.readFileString(path.join(appDir(id), "app.json")).pipe(Effect.flatMap(decodeApp));

  /** Empty while the folder does not exist yet. */
  const listFolder = (dir: string) =>
    fs
      .readDirectory(dir)
      .pipe(Effect.catchTags({ PlatformError: () => Effect.succeed([] as ReadonlyArray<string>) }));

  const readStoredApps = Effect.gen(function* () {
    const ids = yield* listFolder(genticAppsDir);
    const apps = yield* Effect.forEach(
      ids.filter((id) => APP_ID_PATTERN.test(id)),
      // One unreadable app must not hide the others.
      (id) => readApp(id).pipe(Effect.option),
      { concurrency: 8 },
    );
    return apps.flatMap((app) => (app._tag === "Some" ? [app.value] : []));
  });

  const list = Effect.fn("GenticApps.list")(function* () {
    yield* requireEnabled;
    const apps = yield* readStoredApps;
    return { apps: apps.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)) };
  });

  const subscribeList: GenticApps["Service"]["subscribeList"] = () =>
    Stream.unwrap(
      Effect.gen(function* () {
        // Subscribe before reading so a change between the two is not lost.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(list()),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => list())),
        );
      }),
    );

  const writeAtomically = Effect.fn("GenticApps.writeAtomically")(function* (
    destination: string,
    content: string,
  ) {
    const staging = `${destination}.${yield* random.uuidV4()}.tmp`;
    yield* fs.writeFileString(staging, content, { flag: "wx" }).pipe(
      Effect.andThen(fs.rename(staging, destination)),
      Effect.tapError(() => fs.remove(staging, { force: true }).pipe(Effect.ignore)),
    );
  });

  const readFolder = (dir: string) =>
    readSourceFolder(genticAppsDir, dir).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
    );

  /** The files to show or change; `readFolder` instead reports what is wrong with them. */
  const readUsableFolder = Effect.fn("GenticApps.readUsableFolder")(function* (
    appId: GenticAppId,
    dir: string,
  ) {
    const { files, problems } = yield* readFolder(dir);
    if (problems.length === 0) return files;
    return yield* fail(
      `Fix these files in the draft's folder first:\n${formatBuildProblems(problems)}`,
      { appId },
    );
  });

  const readManifest = (dir: string) =>
    fs.readFileString(path.join(dir, "manifest.json")).pipe(Effect.flatMap(decodeManifest));

  const writeManifest = (dir: string, { name, icon, entry }: typeof Manifest.Type) =>
    encodeManifest({ name, icon, entry }).pipe(
      Effect.flatMap((manifest) => writeAtomically(path.join(dir, "manifest.json"), manifest)),
    );

  const writeFiles = Effect.fn("GenticApps.writeFiles")(function* (
    dir: string,
    files: Iterable<readonly [file: string, content: string]>,
  ) {
    for (const [file, content] of files) {
      const target = path.join(dir, file);
      yield* fs.makeDirectory(path.dirname(target), { recursive: true });
      yield* fs.writeFileString(target, content);
    }
  });

  const writeSource = (dir: string, source: GenticAppSource) =>
    writeManifest(dir, source).pipe(
      Effect.andThen(
        writeFiles(
          path.join(dir, "src"),
          source.files.map((file) => [file.path, file.content] as const),
        ),
      ),
    );

  /** Fills a staging folder, then moves it into place, so a folder is there whole or not at all. */
  const writeFolder = Effect.fn("GenticApps.writeFolder")(function* <E, R>(
    destination: string,
    fill: (staging: string) => Effect.Effect<void, E, R>,
  ) {
    const staging = path.join(path.dirname(destination), `.staging-${yield* random.uuidV4()}`);
    yield* fs.makeDirectory(staging, { recursive: true }).pipe(
      Effect.andThen(fill(staging)),
      Effect.andThen(fs.remove(destination, { recursive: true, force: true })),
      Effect.andThen(fs.rename(staging, destination)),
      Effect.tapError(() =>
        fs.remove(staging, { recursive: true, force: true }).pipe(Effect.ignore),
      ),
    );
  });

  const writeVersion = Effect.fn("GenticApps.writeVersion")(function* (
    id: string,
    version: number,
    { source, modules }: BuiltSource,
    record: VersionRecord,
  ) {
    const about = yield* encodeVersionRecord(record);
    yield* writeFolder(versionDir(id, version), (staging) =>
      writeSource(staging, source).pipe(
        Effect.andThen(writeFiles(path.join(staging, "build"), modules)),
        Effect.andThen(fs.writeFileString(path.join(staging, "version.json"), about)),
      ),
    );
  });

  /** Every write to an app or a draft goes through here, one at a time. */
  const exclusively =
    (failure: string) =>
    <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E | GenticAppError, R>) =>
      writes
        .withPermits(1)(effect)
        .pipe(
          Effect.catchIf(
            (error): error is Exclude<E, GenticAppError> => error._tag !== "GenticAppError",
            (cause) => Effect.fail(fail(failure, { cause })),
          ),
        );

  const storedVersions = (id: string) =>
    listFolder(appDir(id)).pipe(
      Effect.map((entries) =>
        entries.flatMap((entry) => {
          const match = /^v(\d+)$/.exec(entry);
          return match === null ? [] : [Number(match[1])];
        }),
      ),
    );

  const pruneVersions = (id: string, current: number) =>
    storedVersions(id).pipe(
      Effect.flatMap((stored) =>
        Effect.forEach(
          stored.filter((version) => version <= current - KEPT_VERSIONS),
          (version) => fs.remove(versionDir(id, version), { recursive: true, force: true }),
          { discard: true },
        ),
      ),
      Effect.ignore,
    );

  /** Leaves out a folder newer than `current`, which a publish that failed halfway can leave. */
  const keptVersions = (id: string, current: number) =>
    storedVersions(id).pipe(
      Effect.map((stored) =>
        stored
          .filter((version) => version <= current && version > current - KEPT_VERSIONS)
          .toSorted((a, b) => b - a),
      ),
    );

  const readKnownApp = (appId: GenticAppId) =>
    APP_ID_PATTERN.test(appId)
      ? readApp(appId).pipe(Effect.mapError((cause) => unknownApp(appId, cause)))
      : Effect.fail(unknownApp(appId));

  const writeApp = (app: GenticApp) =>
    encodeApp(app).pipe(
      Effect.flatMap((json) => writeAtomically(path.join(appDir(app.id), "app.json"), `${json}\n`)),
    );

  // Uninterruptible so a cancelled call cannot leave a change on disk without telling clients.
  const commit = <A, E extends { readonly _tag: string }>(
    save: Effect.Effect<A, E | GenticAppError>,
  ) =>
    save.pipe(
      exclusively("Could not save the Gentic App."),
      Effect.tap(() => PubSub.publish(changes, undefined)),
      Effect.uninterruptible,
    );

  const versions = Effect.fn("GenticApps.versions")(function* (appId: GenticAppId) {
    yield* requireEnabled;
    const { version: current } = yield* readKnownApp(appId);
    const kept = yield* keptVersions(appId, current);
    return {
      versions: yield* Effect.forEach(
        kept,
        (version) =>
          fs.readFileString(path.join(versionDir(appId, version), "version.json")).pipe(
            Effect.flatMap(decodeVersionRecord),
            // Versions from before this was recorded have no file, and can be restored all the same.
            Effect.orElseSucceed((): VersionRecord => ({})),
            Effect.map((record): GenticAppVersion => ({ version, ...record })),
          ),
        { concurrency: 8 },
      ),
    };
  });

  /** Makes built source the running version, after `previous`. Runs inside `commit`. */
  const saveVersion = Effect.fn("GenticApps.saveVersion")(function* ({
    appId,
    previous,
    built,
    approval,
    threadId,
    restoredFrom,
  }: {
    readonly appId: GenticAppId;
    readonly previous: GenticApp | undefined;
    readonly built: BuiltSource;
    readonly approval: GenticAppApprovalResult;
    readonly threadId: ThreadId | undefined;
    readonly restoredFrom?: number;
  }) {
    const now = DateTime.formatIso(yield* DateTime.now);
    const version = (previous?.version ?? 0) + 1;
    const threadLink = threadId ?? previous?.threadId;
    const app: GenticApp = {
      id: appId,
      name: built.source.name,
      icon: built.source.icon,
      version,
      ...(threadLink === undefined ? {} : { threadId: threadLink }),
      ...(approval === "always" || previous?.alwaysAllowed === true ? { alwaysAllowed: true } : {}),
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    };
    yield* fs.makeDirectory(appDir(appId), { recursive: true });
    yield* writeVersion(appId, version, built, {
      publishedAt: now,
      ...(threadId === undefined ? {} : { threadId }),
      ...(restoredFrom === undefined ? {} : { restoredFrom }),
    });
    yield* writeApp(app);
    yield* pruneVersions(appId, version);
    return app;
  });

  const setAlwaysAllowed = Effect.fn("GenticApps.setAlwaysAllowed")(function* ({
    appId,
    alwaysAllowed,
  }: GenticAppSetAlwaysAllowedInput) {
    yield* requireEnabled;
    return yield* commit(
      Effect.gen(function* () {
        const app = { ...(yield* readKnownApp(appId)), alwaysAllowed };
        yield* writeApp(app);
        return app;
      }),
    );
  });

  const readDraft = Effect.fn("GenticApps.readDraft")(function* (id: string, owner: string) {
    const dir = yield* draftDir(id, owner);
    const record = yield* fs
      .readFileString(path.join(dir, "draft.json"))
      .pipe(Effect.flatMap(decodeDraftRecord), Effect.option);
    return record._tag === "Some" ? { dir, baseVersion: record.value.baseVersion } : undefined;
  });

  /** The app's version, or 0 while it exists only as this owner's draft. */
  const currentVersion = Effect.fn("GenticApps.currentVersion")(function* (
    appId: GenticAppId,
    draft: { readonly baseVersion: number } | undefined,
  ) {
    return yield* readKnownApp(appId).pipe(
      Effect.map(({ version }) => version),
      Effect.catch((error) => (draft?.baseVersion === 0 ? Effect.succeed(0) : Effect.fail(error))),
    );
  });

  const read = Effect.fn("GenticApps.read")(
    function* ({ appId, draftOwner, paths }: Parameters<GenticApps["Service"]["read"]>[0]) {
      yield* requireEnabled;
      if (!APP_ID_PATTERN.test(appId)) return yield* unknownApp(appId);
      const draft = draftOwner === undefined ? undefined : yield* readDraft(appId, draftOwner);
      if (draftOwner !== undefined && draft === undefined) {
        return yield* fail("This thread has no draft of that app.", { appId });
      }
      const baseVersion = draft?.baseVersion ?? (yield* readKnownApp(appId)).version;
      const dir = draft?.dir ?? versionDir(appId, baseVersion);
      const manifest = yield* readManifest(dir);
      const files = yield* readUsableFolder(appId, path.join(dir, "src"));
      const missing = paths?.filter((wanted) => !files.some((file) => file.path === wanted)) ?? [];
      if (missing.length > 0) {
        return yield* fail(`The app has no file ${missing.join(", ")}.`, { appId });
      }
      const wanted =
        paths === undefined ? files : files.filter((file) => paths.includes(file.path));
      const included: Array<GenticAppSourceFile> = [];
      const omitted: Array<string> = [];
      let length = 0;
      for (const file of wanted) {
        length += file.content.length;
        // The first file always fits, so asking for one file at a time reads any app.
        if (included.length > 0 && length > MAX_READ_LENGTH) omitted.push(file.path);
        else included.push(file);
      }
      return { appId, baseVersion, ...manifest, files: included, omitted };
    },
    Effect.catchIf(
      (error) => error._tag !== "GenticAppError",
      (cause) => Effect.fail(fail("Could not read the Gentic App.", { cause })),
    ),
  );

  /** A new draft holding `source`, replacing any older draft of the same app by the same owner. */
  const startDraft = Effect.fn("GenticApps.startDraft")(function* (
    dir: string,
    record: typeof DraftRecord.Type,
    source: GenticAppSource,
  ) {
    const drafts = yield* listFolder(draftsDir);
    if (drafts.length >= MAX_DRAFTS && !drafts.includes(path.basename(dir))) {
      return yield* fail(
        `There are already ${MAX_DRAFTS} drafts. Publish some; ones left alone for a week are removed.`,
      );
    }
    const draft = yield* encodeDraftRecord(record);
    yield* writeFolder(dir, (staging) =>
      writeSource(staging, source).pipe(
        Effect.andThen(fs.writeFileString(path.join(staging, "draft.json"), draft)),
      ),
    );
  });

  const applyDraftChange = Effect.fn("GenticApps.applyDraftChange")(function* ({
    owner,
    appId,
    baseVersion,
    name,
    icon,
    entry,
    files = [],
    removeFiles = [],
  }: Parameters<GenticApps["Service"]["writeDraft"]>[0]) {
    let id: GenticAppId;
    let base = 0;
    let draft: { readonly dir: string } | undefined;
    let replaced: number | undefined;
    let manifest: typeof Manifest.Type;
    let existing: ReadonlyArray<GenticAppSourceFile> = [];
    if (appId === undefined) {
      if (name === undefined || icon === undefined || entry === undefined || files.length === 0) {
        return yield* fail(
          "A new app needs name, icon, entry and files. To change an app, pass its appId.",
        );
      }
      id = GenticAppId.make(yield* random.uuidV4());
      manifest = { name, icon, entry };
    } else {
      id = appId;
      const own = yield* readDraft(id, owner);
      const current = yield* currentVersion(id, own);
      if (baseVersion === undefined) {
        return yield* fail(
          "To change an app, pass baseVersion: the version gentic_app_read or gentic_app_draft gave you.",
          { appId },
        );
      }
      if (baseVersion !== current) {
        return yield* wrongVersion(id, current, baseVersion, own);
      }
      base = baseVersion;
      // A draft of an older version can never be published, so it gives way to a fresh one.
      if (own?.baseVersion === base) draft = own;
      else replaced = own?.baseVersion;
      const from = draft?.dir ?? versionDir(id, base);
      const stored = yield* readManifest(from);
      manifest = {
        name: name ?? stored.name,
        icon: icon ?? stored.icon,
        entry: entry ?? stored.entry,
      };
      existing = yield* readUsableFolder(id, path.join(from, "src"));
    }
    const merged = new Map(existing.map((file) => [file.path, file.content]));
    for (const file of removeFiles) merged.delete(file);
    for (const file of files) merged.set(file.path, file.content);
    if (merged.size > GENTIC_APP_MAX_FILES) {
      return yield* fail(TOO_MANY_FILES, { appId });
    }
    const size = [...merged.values()].reduce((total, content) => total + byteLength(content), 0);
    if (size > MAX_SOURCE_BYTES) {
      return yield* fail(TOO_LARGE, { appId });
    }
    const dir = draft?.dir ?? (yield* draftDir(id, owner));
    const src = path.join(dir, "src");
    if (draft === undefined) {
      yield* startDraft(
        dir,
        { appId: id, baseVersion: base },
        { ...manifest, files: [...merged].map(([file, content]) => ({ path: file, content })) },
      );
    } else {
      // In place, so an agent also editing the folder directly keeps its other files.
      for (const file of removeFiles) {
        if (!merged.has(file)) yield* fs.remove(path.join(src, file), { force: true });
      }
      yield* writeFiles(
        src,
        files.map((file) => [file.path, file.content] as const),
      );
      yield* writeManifest(dir, manifest);
    }
    return {
      appId: id,
      baseVersion: base,
      ...manifest,
      dir: src,
      files: [...merged.keys()].toSorted(),
      ...(replaced === undefined
        ? {}
        : {
            replacedDraft: `This took the place of your unpublished draft from version ${replaced}. Its changes are gone, so make them again if they still matter.`,
          }),
    };
  });

  const writeDraft: GenticApps["Service"]["writeDraft"] = Effect.fn("GenticApps.writeDraft")(
    function* (input) {
      yield* requireEnabled;
      return yield* applyDraftChange(input).pipe(exclusively("Could not save the draft."));
    },
  );

  /** The owner's draft, built, once it is known to start from the running version. */
  const buildDraft = Effect.fn("GenticApps.buildDraft")(function* ({
    owner,
    appId,
    baseVersion,
  }: {
    readonly owner: string;
    readonly appId: GenticAppId;
    readonly baseVersion: number;
  }) {
    const draft = APP_ID_PATTERN.test(appId) ? yield* readDraft(appId, owner) : undefined;
    const current = yield* currentVersion(appId, draft);
    if (draft === undefined) {
      return yield* fail(
        "This thread has no draft of that app. Write one with gentic_app_draft first.",
        { appId },
      );
    }
    if (draft.baseVersion !== current) {
      return yield* movedOn(appId, current, draft.baseVersion, true);
    }
    if (baseVersion !== current) {
      return yield* notTheDraftsVersion(appId, current, baseVersion);
    }
    const { files, problems } = yield* readFolder(path.join(draft.dir, "src"));
    if (problems.length > 0) return yield* doesNotBuild(appId, problems);
    const manifest = yield* readManifest(draft.dir).pipe(
      Effect.flatMap(decodePublishableManifest),
      Effect.mapError((cause) =>
        fail("The draft's name, icon or entry is not valid. Set it with gentic_app_draft.", {
          appId,
          cause,
        }),
      ),
    );
    const source: GenticAppSource = { ...manifest, files };
    const built = buildGenticApp({ ...source, libraryExports });
    if (built._tag === "Failed") return yield* doesNotBuild(appId, built.problems);
    const stored = current === 0 ? undefined : yield* readApp(appId);
    return { built: { source, modules: built.modules }, stored };
  });

  /**
   * Clears away the draft `source` was published from. Edits made since then were made to that
   * source, so a draft that has any stays and now starts from `version`.
   */
  const settleDraft = Effect.fn("GenticApps.settleDraft")(function* (
    appId: GenticAppId,
    owner: string,
    source: GenticAppSource,
    version: number,
  ) {
    const draft = yield* readDraft(appId, owner);
    if (draft === undefined) return false;
    const isPublished = yield* Effect.gen(function* () {
      const { files, problems } = yield* readFolder(path.join(draft.dir, "src"));
      const manifest = yield* readManifest(draft.dir).pipe(
        Effect.flatMap(decodePublishableManifest),
      );
      return problems.length === 0 && Equal.equals({ ...manifest, files }, source);
      // What can't be read is not what was published.
    }).pipe(Effect.orElseSucceed(() => false));
    if (isPublished) {
      yield* fs.remove(draft.dir, { recursive: true, force: true });
      return false;
    }
    const record = yield* encodeDraftRecord({ appId, baseVersion: version });
    yield* writeAtomically(path.join(draft.dir, "draft.json"), record);
    return true;
  });

  const publish: GenticApps["Service"]["publish"] = Effect.fn("GenticApps.publish")(function* ({
    owner,
    appId,
    baseVersion,
    threadId,
    approve,
  }) {
    yield* requireEnabled;
    const { built, stored } = yield* buildDraft({ owner, appId, baseVersion }).pipe(
      exclusively("Could not read the draft."),
    );
    const approval = yield* approve({ stored, name: built.source.name });
    // The user may have taken a while to answer. What they approved is what was built above, whatever
    // the draft holds by now, but the app may have moved on.
    yield* requireEnabled;
    const save = Effect.gen(function* () {
      const current = yield* currentVersion(appId, { baseVersion });
      if (current !== baseVersion) {
        return yield* wrongVersion(appId, current, baseVersion, yield* readDraft(appId, owner));
      }
      const previous = current === 0 ? undefined : yield* readApp(appId);
      if (previous === undefined && (yield* readStoredApps).length >= MAX_APPS) {
        return yield* fail(`There are already ${MAX_APPS} Gentic Apps. Update one instead.`);
      }
      const app = yield* saveVersion({ appId, previous, built, approval, threadId });
      const keptDraft = yield* settleDraft(appId, owner, built.source, app.version).pipe(
        // The app is published by now, so this must not report otherwise.
        Effect.catch((cause) =>
          Effect.logWarning("Could not settle a published Gentic App draft.", { cause }).pipe(
            Effect.as(false),
          ),
        ),
      );
      return { app, keptDraft };
    });
    return yield* commit(save);
  });

  /** An earlier version's source, built again because the libraries may have changed since. */
  const buildVersion = Effect.fn("GenticApps.buildVersion")(function* ({
    appId,
    version,
    baseVersion,
  }: GenticAppRestoreInput) {
    const stored = yield* readKnownApp(appId);
    if (stored.version !== baseVersion) {
      return yield* movedOnSinceRestore(appId, stored.version, baseVersion);
    }
    if (version === stored.version) {
      return yield* fail(`Version ${version} is already the running one.`, { appId });
    }
    if (!(yield* keptVersions(appId, stored.version)).includes(version)) {
      return yield* fail(
        `Version ${version} is not kept. Only the last ${KEPT_VERSIONS} versions are.`,
        { appId },
      );
    }
    const dir = versionDir(appId, version);
    const manifest = yield* readManifest(dir);
    const { files, problems } = yield* readFolder(path.join(dir, "src"));
    const source: GenticAppSource = { ...manifest, files };
    const built =
      problems.length > 0
        ? { _tag: "Failed" as const, problems }
        : buildGenticApp({ ...source, libraryExports });
    if (built._tag === "Failed") {
      return yield* fail(
        `Version ${version} no longer builds, so nothing was restored:\n${formatBuildProblems(built.problems)}`,
        { appId },
      );
    }
    return { built: { source, modules: built.modules }, stored };
  });

  const restore: GenticApps["Service"]["restore"] = Effect.fn("GenticApps.restore")(function* ({
    appId,
    version,
    baseVersion,
    threadId,
    approve,
  }) {
    yield* requireEnabled;
    const { built, stored } = yield* buildVersion({ appId, version, baseVersion }).pipe(
      exclusively("Could not read that version."),
    );
    const approval = yield* approve({ stored, name: built.source.name });
    // As in `publish`: the answer may have taken a while.
    yield* requireEnabled;
    return yield* commit(
      Effect.gen(function* () {
        const previous = yield* readKnownApp(appId);
        if (previous.version !== baseVersion) {
          return yield* movedOnSinceRestore(appId, previous.version, baseVersion);
        }
        return yield* saveVersion({
          appId,
          previous,
          built,
          approval,
          threadId,
          restoredFrom: version,
        });
      }),
    );
  });

  /** Looks at every file, because editing one does not touch the folder. */
  const editedSince = Effect.fn("GenticApps.editedSince")(function* (dir: string, since: number) {
    const isRecent = ({ mtime }: FileSystem.File.Info) =>
      mtime._tag === "Some" && mtime.value.getTime() >= since;
    let edited = isRecent(yield* fs.stat(dir));
    yield* walkFolder(dir, ({ info }) => {
      edited ||= info !== undefined && isRecent(info);
      return Effect.succeed(!edited);
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
    );
    return edited;
  });

  const removeAbandonedDrafts = Effect.gen(function* () {
    const since = (yield* Clock.currentTimeMillis) - DRAFT_IDLE_MS;
    const drafts = yield* listFolder(draftsDir);
    yield* Effect.forEach(
      drafts.map((draft) => path.join(draftsDir, draft)),
      // One lock per draft, so a publish never waits for the whole sweep.
      (dir) =>
        editedSince(dir, since).pipe(
          Effect.flatMap((edited) =>
            edited ? Effect.void : fs.remove(dir, { recursive: true, force: true }),
          ),
          writes.withPermits(1),
          Effect.catch((cause) =>
            Effect.logWarning("Could not clean up a Gentic App draft.", { cause }),
          ),
        ),
      { discard: true },
    );
  }).pipe(Effect.withSpan("GenticApps.removeAbandonedDrafts"));
  yield* forkParked(removeAbandonedDrafts.pipe(Effect.repeat(Schedule.spaced("1 day"))));

  // A token names one version of one app and when it stops working; the signature makes it the
  // only way in, since an opaque-origin frame sends no cookies.
  const mintToken = (id: string, version: number, expiresAt: number) => {
    const payload = `${id}.${version}.${expiresAt}`;
    return signer.sign(payload).pipe(Effect.map((signature) => `${payload}.${signature}`));
  };

  const readToken = Effect.fn("GenticApps.readToken")(function* (token: string) {
    const match = /^([0-9a-f-]{36})\.(\d{1,9})\.(\d{1,15})\.([A-Za-z0-9_-]+)$/.exec(token);
    if (match === null) return undefined;
    const [, id = "", version = "", expiresAt = "", signature = ""] = match;
    if (!APP_ID_PATTERN.test(id)) return undefined;
    if (Number(expiresAt) < (yield* Clock.currentTimeMillis)) return undefined;
    const valid = yield* signer.verify(`${id}.${version}.${expiresAt}`, signature);
    return valid ? { id, version: Number(version) } : undefined;
  });

  const open = Effect.fn("GenticApps.open")(function* (appId: GenticAppId) {
    yield* requireEnabled;
    const missing = fail(`No Gentic App has id ${appId}.`, { appId });
    if (!APP_ID_PATTERN.test(appId)) return yield* missing;
    const app = yield* readApp(appId).pipe(Effect.mapError(() => missing));
    const expiresAt = (yield* Clock.currentTimeMillis) + ACCESS_TTL_MS;
    const token = yield* mintToken(app.id, app.version, expiresAt).pipe(
      Effect.mapError((cause) => fail("Could not open the Gentic App.", { appId, cause })),
    );
    return {
      relativeUrl: `${GENTIC_APP_ROUTE_PREFIX}/w/${token}`,
      version: app.version,
      expiresAt,
    };
  });

  const serveRequest = Effect.fn("GenticApps.serve")(function* ({
    path: requestPath,
    origin,
  }: {
    readonly path: string;
    readonly origin: string;
  }) {
    const notFound = genticAppNotFoundResponse();
    const enabled = yield* settings.getSettings.pipe(
      Effect.map((current) => current.genticAppsEnabled),
      Effect.orElseSucceed(() => false),
    );
    if (!enabled) return notFound;
    const [kind, key, ...rest] = requestPath.split("/");
    const file = rest.join("/");
    if (kind === "lib") {
      const library = libraries.get(file);
      if (key !== libraryHash || library === undefined) return notFound;
      return genticAppScriptResponse(library, "public, max-age=31536000, immutable");
    }
    if (key === undefined) return notFound;
    const access = yield* readToken(key).pipe(Effect.orElseSucceed(() => undefined));
    if (access === undefined) return notFound;
    const location = {
      appDir: `${origin}${GENTIC_APP_ROUTE_PREFIX}/s/${key}/`,
      libDir: `${origin}${GENTIC_APP_ROUTE_PREFIX}/lib/${libraryHash}/`,
    };
    if (kind === "w" && rest.length === 0) return genticAppWrapperResponse(location.appDir);
    if (kind !== "s") return notFound;
    const dir = versionDir(access.id, access.version);
    const manifest = yield* readManifest(dir).pipe(Effect.option);
    if (manifest._tag === "None") return notFound;
    if (file === "index.html")
      return yield* Effect.promise(() => genticAppDocumentResponse(location));
    const cache = "private, max-age=3600";
    if (file === GENTIC_APP_BOOT_FILE) {
      return genticAppScriptResponse(genticAppBootScript(outputPath(manifest.value.entry)), cache);
    }
    const font = fonts.get(file);
    if (font !== undefined) return genticAppFontResponse(font, cache);
    if (!SERVED_SCRIPT_PATTERN.test(file)) return notFound;
    const script = yield* fs.readFileString(path.join(dir, "build", file)).pipe(Effect.option);
    return script._tag === "Some" ? genticAppScriptResponse(script.value, cache) : notFound;
  });

  return GenticApps.of({
    list,
    subscribeList,
    read,
    writeDraft,
    publish,
    versions,
    restore,
    setAlwaysAllowed,
    removeAbandonedDrafts,
    open,
    serve: serveRequest,
  });
});

export const layer = Layer.effect(GenticApps, make);
