import type { GenticAppSourceFile } from "@gentic/contracts";
import { GENTIC_APP_BOOT_FILE, GENTIC_APP_LIBRARIES } from "@gentic/shared/genticAppSandbox";
import { parse as parseModule } from "es-module-lexer/js";
import { transform, type Transform } from "sucrase";

// Pure JavaScript, so the shipped server needs no bundler, install step or native binary. Sucrase
// strips types and compiles JSX without type checking; each file stays its own module.

export interface GenticAppBuildProblem {
  readonly file: string;
  readonly line?: number;
  readonly column?: number;
  readonly message: string;
}

export type GenticAppBuildResult =
  | { readonly _tag: "Built"; readonly modules: ReadonlyMap<string, string> }
  | { readonly _tag: "Failed"; readonly problems: ReadonlyArray<GenticAppBuildProblem> };

const SUPPORTED = Object.keys(GENTIC_APP_LIBRARIES);
const SUPPORTED_TEXT = SUPPORTED.join(", ");
// Gentic serves its own files from here, so an app file there would never load.
const RESERVED_FOLDER = GENTIC_APP_BOOT_FILE.slice(0, GENTIC_APP_BOOT_FILE.indexOf("/") + 1);
const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js"] as const;

const transformsFor = (path: string): Array<Transform> =>
  path.endsWith(".tsx") ? ["typescript", "jsx"] : path.endsWith(".ts") ? ["typescript"] : ["jsx"];

/** `components/List.tsx` is served as `components/List.js`. */
export const outputPath = (path: string) => path.replace(/\.(?:tsx|ts|jsx|js)$/, ".js");

const dirname = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** Joins `./x` or `../x` onto the importer's folder; `undefined` when it leaves the app folder. */
const joinRelative = (importer: string, specifier: string): string | undefined => {
  const parts = dirname(importer).split("/").filter(Boolean);
  for (const part of specifier.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
};

/** Relative to `from`'s folder, always starting with `./` or `../`, as a browser needs. */
const relativeTo = (from: string, to: string) => {
  const fromParts = dirname(from).split("/").filter(Boolean);
  const toParts = to.split("/");
  let shared = 0;
  while (
    shared < fromParts.length &&
    shared < toParts.length - 1 &&
    fromParts[shared] === toParts[shared]
  ) {
    shared++;
  }
  const up = fromParts.length - shared;
  const rest = toParts.slice(shared).join("/");
  return up === 0 ? `./${rest}` : `${"../".repeat(up)}${rest}`;
};

const lineAt = (code: string, index: number) => {
  let line = 1;
  for (let i = 0; i < index; i++) if (code.charCodeAt(i) === 10) line++;
  return line;
};

const syntaxProblem = (file: string, error: unknown): GenticAppBuildProblem => {
  const raw = error instanceof Error ? error.message : String(error);
  // "Error transforming App.tsx: Unexpected token (3:7)" carries its place in `loc` too.
  const message = raw.replace(/^Error transforming [^:]*: /, "").replace(/ \(\d+:\d+\)$/, "");
  const loc = (error as { loc?: { line?: unknown; column?: unknown } }).loc;
  return {
    file,
    message,
    ...(typeof loc?.line === "number" ? { line: loc.line } : {}),
    ...(typeof loc?.column === "number" ? { column: loc.column + 1 } : {}),
  };
};

/** Converts every file and checks each import, so an app either builds whole or not at all. */
export const buildGenticApp = (input: {
  readonly entry: string;
  readonly files: ReadonlyArray<GenticAppSourceFile>;
}): GenticAppBuildResult => {
  const problems: Array<GenticAppBuildProblem> = [];
  const sources = new Map<string, string>();
  const outputs = new Map<string, string>();
  for (const file of input.files) {
    const output = outputPath(file.path);
    if (output.startsWith(RESERVED_FOLDER)) {
      problems.push({
        file: file.path,
        message: `The ${RESERVED_FOLDER} folder is reserved for Gentic. Use another folder name.`,
      });
      continue;
    }
    const clash = outputs.get(output);
    if (clash !== undefined) {
      problems.push({
        file: file.path,
        message: `${clash} and ${file.path} would both be served as ${output}. Rename one.`,
      });
      continue;
    }
    outputs.set(output, file.path);
    sources.set(file.path, file.content);
  }
  if (!sources.has(input.entry)) {
    problems.push({ file: input.entry, message: "The entry file is not among the files." });
  }

  const resolveSource = (importer: string, specifier: string) => {
    const joined = joinRelative(importer, specifier);
    if (joined === undefined) return undefined;
    // TypeScript lets `./List.js` name `List.tsx`, and agents often write it that way.
    const stem = joined.replace(/\.jsx?$/, "");
    const candidates = [
      joined,
      ...EXTENSIONS.map((extension) => `${joined}${extension}`),
      ...(stem === joined ? [] : EXTENSIONS.map((extension) => `${stem}${extension}`)),
      ...EXTENSIONS.map((extension) => `${joined}/index${extension}`),
    ];
    return candidates.find((candidate) => sources.has(candidate));
  };

  const modules = new Map<string, string>();
  for (const [path, content] of sources) {
    let code: string;
    try {
      code = transform(content, {
        transforms: transformsFor(path),
        jsxRuntime: "automatic",
        production: true,
        disableESTransforms: true,
        filePath: path,
      }).code;
    } catch (error) {
      problems.push(syntaxProblem(path, error));
      continue;
    }
    let imports: ReturnType<typeof parseModule>[0];
    let exports: ReturnType<typeof parseModule>[1];
    try {
      [imports, exports] = parseModule(code, path);
    } catch (error) {
      problems.push(syntaxProblem(path, error));
      continue;
    }
    if (path === input.entry && !exports.some((name) => name.n === "default")) {
      problems.push({
        file: path,
        message: "The entry file needs a default export: the app's root component.",
      });
    }
    // Rewrite from the end so earlier offsets stay valid.
    let rewritten = code;
    for (const found of imports.toReversed()) {
      if (found.d === -2) continue; // import.meta
      const line = lineAt(code, found.s);
      const specifier = found.n;
      if (specifier === undefined) {
        problems.push({ file: path, line, message: "Import modules by a fixed name." });
        continue;
      }
      let replacement: string;
      if (specifier.startsWith("./") || specifier.startsWith("../")) {
        const target = resolveSource(path, specifier);
        if (target === undefined) {
          problems.push({
            file: path,
            line,
            message: `"${specifier}" is not one of this app's files. Apps can import their own .tsx, .ts, .jsx and .js files; style with a style prop or a <style> element.`,
          });
          continue;
        }
        replacement = relativeTo(path, outputPath(target));
      } else if (SUPPORTED.includes(specifier)) {
        replacement = specifier;
      } else {
        problems.push({
          file: path,
          line,
          message: `"${specifier}" can't be imported. Apps can import only ${SUPPORTED_TEXT} and their own files.`,
        });
        continue;
      }
      // A dynamic import's range covers its quotes; a static one's does not.
      rewritten =
        found.d > -1
          ? rewritten.slice(0, found.s) + JSON.stringify(replacement) + rewritten.slice(found.e)
          : rewritten.slice(0, found.s) + replacement + rewritten.slice(found.e);
    }
    modules.set(outputPath(path), rewritten);
  }
  return problems.length > 0 ? { _tag: "Failed", problems } : { _tag: "Built", modules };
};

export const formatBuildProblems = (problems: ReadonlyArray<GenticAppBuildProblem>) =>
  problems
    .map(
      (problem) =>
        `${problem.file}${problem.line === undefined ? "" : `:${problem.line}`}${problem.column === undefined ? "" : `:${problem.column}`}: ${problem.message}`,
    )
    .join("\n");
