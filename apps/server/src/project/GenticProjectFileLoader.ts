import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { GENTIC_PROJECT_FILE_NAME, type GenticProjectFile } from "@gentic/contracts";
import { GenticProjectFileFromJson } from "@gentic/shared/genticProjectFile";

const decodeGenticProjectFileJson = Schema.decodeEffect(GenticProjectFileFromJson);

export class GenticProjectFileLoadError extends Schema.TaggedError<GenticProjectFileLoadError>()(
  "GenticProjectFileLoadError",
  {
    operation: Schema.Literals(["read", "decode"]),
    workspaceRoot: Schema.String,
    filePath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to ${this.operation} ${GENTIC_PROJECT_FILE_NAME} at ${this.filePath}.`;
  }
}

export class GenticProjectFileLoader extends Context.Service<
  GenticProjectFileLoader,
  {
    /** Never fails; missing/unreadable/invalid files return none, with warnings for invalid files. */
    readonly load: (workspaceRoot: string) => Effect.Effect<Option.Option<GenticProjectFile>>;
  }
>()("@kprovorov/gentic/project/GenticProjectFileLoader") {}

const logGenticProjectFileLoadError = (error: GenticProjectFileLoadError) =>
  Effect.logWarning(error).pipe(
    Effect.annotateLogs({
      operation: error.operation,
      workspaceRoot: error.workspaceRoot,
      filePath: error.filePath,
      errorTag: error._tag,
    }),
  );

/** @public */
export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const load: GenticProjectFileLoader["Service"]["load"] = Effect.fn(
    "GenticProjectFileLoader.load",
  )(function* (workspaceRoot) {
    const filePath = path.join(workspaceRoot, GENTIC_PROJECT_FILE_NAME);
    const raw = yield* fileSystem.readFileString(filePath).pipe(
      Effect.asSome,
      Effect.catchTags({
        PlatformError: (error) =>
          error.reason._tag === "NotFound"
            ? Effect.succeed(Option.none<string>())
            : logGenticProjectFileLoadError(
                new GenticProjectFileLoadError({
                  operation: "read",
                  workspaceRoot,
                  filePath,
                  cause: error,
                }),
              ).pipe(Effect.as(Option.none<string>())),
      }),
    );
    if (Option.isNone(raw)) {
      return Option.none<GenticProjectFile>();
    }
    return yield* decodeGenticProjectFileJson(raw.value).pipe(
      Effect.asSome,
      Effect.catchTags({
        SchemaError: (error) =>
          logGenticProjectFileLoadError(
            new GenticProjectFileLoadError({
              operation: "decode",
              workspaceRoot,
              filePath,
              cause: error,
            }),
          ).pipe(Effect.as(Option.none<GenticProjectFile>())),
      }),
    );
  });

  return GenticProjectFileLoader.of({ load });
});

export const layer = Layer.effect(GenticProjectFileLoader, make);
