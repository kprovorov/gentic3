import {
  GenticApp,
  GenticAppError,
  GenticAppId,
  type GenticAppListResult,
  type GenticAppOpenResult,
  type GenticAppSetAlwaysAllowedInput,
  type GenticAppSource,
  GenticAppSourcePath,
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
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import * as PayloadSigner from "../auth/PayloadSigner.ts";
import * as ServerConfig from "../config.ts";
import { rawAsset, rawAssetBytes } from "../rawAsset.ts";
import * as ServerSettings from "../serverSettings.ts";
import type { GenticAppApprovalResult } from "./GenticAppApprovals.ts";
import {
  buildGenticApp,
  formatBuildProblems,
  moduleExports,
  outputPath,
} from "./GenticAppBuild.ts";

/** With the source size cap, bounds what a looping agent can store; far more than anyone opens. */
const MAX_APPS = 100;
const MAX_SOURCE_BYTES = 1_000_000;
/** Older versions stay a while so a page still running one keeps loading its files. */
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
const isGenticAppError = Schema.is(GenticAppError);
const encodeApp = Schema.encodeEffect(Schema.fromJsonString(GenticApp));
const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest));
const encodeManifest = Schema.encodeEffect(Schema.fromJsonString(Manifest));

export class GenticApps extends Context.Service<
  GenticApps,
  {
    readonly list: () => Effect.Effect<GenticAppListResult, GenticAppError>;
    readonly subscribeList: () => Stream.Stream<GenticAppListResult, GenticAppError>;
    /** Creates the app without an `appId`, otherwise publishes its next version. */
    readonly publish: <E, R>(input: {
      readonly appId?: GenticAppId | undefined;
      readonly source: GenticAppSource;
      readonly threadId?: ThreadId | undefined;
      /**
       * Runs once the source has built and before anything is saved, with the app as it is stored,
       * or nothing for a new one. Its failure leaves the app unchanged.
       */
      readonly approve: (
        stored: GenticApp | undefined,
      ) => Effect.Effect<GenticAppApprovalResult, E, R>;
    }) => Effect.Effect<GenticApp, GenticAppError | E, R>;
    /** Whether agents may publish the app and change its data without asking the user. */
    readonly setAlwaysAllowed: (
      input: GenticAppSetAlwaysAllowedInput,
    ) => Effect.Effect<GenticApp, GenticAppError>;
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

  const readApp = (id: string) =>
    fs.readFileString(path.join(appDir(id), "app.json")).pipe(Effect.flatMap(decodeApp));

  const readStoredApps = Effect.gen(function* () {
    const ids = yield* fs
      .readDirectory(genticAppsDir)
      .pipe(Effect.catchTags({ PlatformError: () => Effect.succeed([] as ReadonlyArray<string>) }));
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

  const writeVersion = Effect.fn("GenticApps.writeVersion")(function* (
    id: string,
    version: number,
    source: GenticAppSource,
    modules: ReadonlyMap<string, string>,
  ) {
    const destination = versionDir(id, version);
    const staging = path.join(appDir(id), `.staging-${yield* random.uuidV4()}`);
    const write = Effect.gen(function* () {
      const manifest = yield* encodeManifest({
        name: source.name,
        icon: source.icon,
        entry: source.entry,
      });
      yield* fs.makeDirectory(staging, { recursive: true });
      yield* fs.writeFileString(path.join(staging, "manifest.json"), `${manifest}\n`);
      const files = [
        ...source.files.map((file) => ({ dir: "src", file: file.path, content: file.content })),
        ...[...modules].map(([file, content]) => ({ dir: "build", file, content })),
      ];
      for (const { dir, file, content } of files) {
        const target = path.join(staging, dir, file);
        yield* fs.makeDirectory(path.dirname(target), { recursive: true });
        yield* fs.writeFileString(target, content);
      }
      yield* fs.remove(destination, { recursive: true, force: true });
      yield* fs.rename(staging, destination);
    });
    yield* write.pipe(
      Effect.tapError(() =>
        fs.remove(staging, { recursive: true, force: true }).pipe(Effect.ignore),
      ),
    );
  });

  const pruneVersions = (id: string, current: number) =>
    fs.readDirectory(appDir(id)).pipe(
      Effect.flatMap((entries) =>
        Effect.forEach(
          entries.filter((entry) => {
            const match = /^v(\d+)$/.exec(entry);
            return match !== null && Number(match[1]) <= current - KEPT_VERSIONS;
          }),
          (entry) => fs.remove(path.join(appDir(id), entry), { recursive: true, force: true }),
          { discard: true },
        ),
      ),
      Effect.ignore,
    );

  const readKnownApp = (appId: GenticAppId) => {
    const missing = fail(`No Gentic App has id ${appId}. Call gentic_app_list.`, { appId });
    return APP_ID_PATTERN.test(appId)
      ? readApp(appId).pipe(Effect.mapError(() => missing))
      : Effect.fail(missing);
  };

  const writeApp = (app: GenticApp) =>
    encodeApp(app).pipe(
      Effect.flatMap((json) => writeAtomically(path.join(appDir(app.id), "app.json"), `${json}\n`)),
    );

  // Uninterruptible so a cancelled call cannot leave a change on disk without telling clients.
  const commit = <E extends { readonly _tag: string }>(save: Effect.Effect<GenticApp, E>) =>
    writes
      .withPermits(1)(save)
      .pipe(
        Effect.mapError((error): GenticAppError =>
          isGenticAppError(error)
            ? error
            : fail("Could not save the Gentic App.", { cause: error }),
        ),
        Effect.tap(() => PubSub.publish(changes, undefined)),
        Effect.uninterruptible,
      );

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

  const publish: GenticApps["Service"]["publish"] = Effect.fn("GenticApps.publish")(function* ({
    appId,
    source,
    threadId,
    approve,
  }) {
    yield* requireEnabled;
    const stored = appId === undefined ? undefined : yield* readKnownApp(appId);
    const size = source.files.reduce((total, file) => total + file.content.length, 0);
    if (size > MAX_SOURCE_BYTES) {
      return yield* fail("The app's files come to over 1 MB. Make it smaller.", { appId });
    }
    const built = buildGenticApp({ ...source, libraryExports });
    if (built._tag === "Failed") {
      return yield* fail(`The app did not build:\n${formatBuildProblems(built.problems)}`, {
        appId,
      });
    }
    const approval = yield* approve(stored);
    // The user may have taken a while to answer.
    yield* requireEnabled;
    const save = Effect.gen(function* () {
      const now = DateTime.formatIso(yield* DateTime.now);
      let previous: GenticApp | undefined;
      if (appId !== undefined) {
        previous = yield* readKnownApp(appId);
      } else {
        if ((yield* readStoredApps).length >= MAX_APPS) {
          return yield* fail(`There are already ${MAX_APPS} Gentic Apps. Update one instead.`);
        }
      }
      const id = previous?.id ?? GenticAppId.make(yield* random.uuidV4());
      const version = (previous?.version ?? 0) + 1;
      const threadLink = threadId ?? previous?.threadId;
      const app: GenticApp = {
        id,
        name: source.name,
        icon: source.icon,
        version,
        ...(threadLink === undefined ? {} : { threadId: threadLink }),
        ...(approval === "always" || previous?.alwaysAllowed === true
          ? { alwaysAllowed: true }
          : {}),
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
      };
      yield* fs.makeDirectory(appDir(id), { recursive: true });
      yield* writeVersion(id, version, source, built.modules);
      yield* writeApp(app);
      yield* pruneVersions(id, version);
      return app;
    });
    return yield* commit(save);
  });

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
    const manifest = yield* fs
      .readFileString(path.join(dir, "manifest.json"))
      .pipe(Effect.flatMap(decodeManifest), Effect.option);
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
    publish,
    setAlwaysAllowed,
    open,
    serve: serveRequest,
  });
});

export const layer = Layer.effect(GenticApps, make);
