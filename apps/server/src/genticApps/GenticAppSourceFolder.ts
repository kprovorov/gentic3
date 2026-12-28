import {
  GENTIC_APP_MAX_FILE_LENGTH,
  GENTIC_APP_MAX_FILES,
  type GenticAppSourceFile,
  GenticAppSourcePath,
} from "@gentic/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import type { GenticAppBuildProblem } from "./GenticAppBuild.ts";

export const MAX_SOURCE_BYTES = 1_000_000;
export const TOO_MANY_FILES = `An app can have at most ${GENTIC_APP_MAX_FILES} files.`;
export const TOO_LARGE = "The app's files come to over 1 MB. Make it smaller.";
const NO_LINKS = "Links can't be part of an app. Copy the file instead.";
/** Enough to fix; a stray `node_modules` would otherwise list thousands. */
const MAX_PROBLEMS = 10;

const isSourcePath = Schema.is(GenticAppSourcePath);

interface FolderEntry {
  /** Relative to the folder, with `/` on every platform. */
  readonly file: string;
  readonly full: string;
  /** Undefined for a link, which is never followed. */
  readonly info: FileSystem.File.Info | undefined;
}

/**
 * Visits what is in a folder, in name order, until `visit` returns false. Never enters a link: a
 * recursive `readDirectory` does, and links that point back at the folder make it list almost
 * without end. Dotfiles such as .DS_Store appear on their own, so they are skipped.
 */
export const walkFolder = Effect.fn("GenticApps.walkFolder")(function* <E, R>(
  root: string,
  visit: (entry: FolderEntry) => Effect.Effect<boolean, E, R>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const pending = [""];
  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    const folders: Array<string> = [];
    for (const name of (yield* fs.readDirectory(path.join(root, folder))).toSorted()) {
      if (name.startsWith(".")) continue;
      const file = folder === "" ? name : `${folder}/${name}`;
      const full = path.join(root, file);
      const link = yield* fs.readLink(full).pipe(Effect.option);
      const info = link._tag === "Some" ? undefined : yield* fs.stat(full);
      if (!(yield* visit({ file, full, info }))) return;
      if (info?.type === "Directory") folders.push(file);
    }
    pending.push(...folders.toReversed());
  }
});

/**
 * Reads an app's source files from `root`, a folder somewhere under `trusted`. An agent may have
 * edited a draft's folder directly, so nothing in it is taken on trust: links are refused because
 * the server would read whatever they point at.
 */
export const readSourceFolder = Effect.fn("GenticApps.readSourceFolder")(function* (
  trusted: string,
  root: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files: Array<GenticAppSourceFile> = [];
  const problems: Array<GenticAppBuildProblem> = [];
  const expected = path.join(yield* fs.realPath(trusted), path.relative(trusted, root));
  if ((yield* fs.realPath(root)) !== expected) {
    return { files, problems: [{ file: path.basename(root), message: NO_LINKS }] };
  }
  let bytes = 0;
  yield* walkFolder(
    root,
    Effect.fnUntraced(function* ({ file, full, info }) {
      if (info?.type === "Directory") return true;
      if (info === undefined) {
        problems.push({ file, message: NO_LINKS });
      } else if (info.type !== "File" || !isSourcePath(file)) {
        problems.push({
          file,
          message:
            "Apps can hold only .tsx, .ts, .jsx and .js files, named with letters, digits, - and _.",
        });
      } else if (files.length >= GENTIC_APP_MAX_FILES) {
        problems.push({ file, message: TOO_MANY_FILES });
        return false;
      } else if ((bytes += Number(info.size)) > MAX_SOURCE_BYTES) {
        problems.push({ file, message: TOO_LARGE });
        return false;
      } else {
        const content = yield* fs.readFileString(full);
        if (content.length > GENTIC_APP_MAX_FILE_LENGTH) {
          problems.push({ file, message: "This file is too long. Split it into several." });
        } else files.push({ path: file, content });
      }
      return problems.length < MAX_PROBLEMS;
    }),
  );
  return { files, problems };
});
