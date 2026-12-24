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

/** What each library exports, by specifier. */
export type GenticAppLibraryExports = ReadonlyMap<string, ReadonlyArray<string>>;

export const moduleExports = (source: string): ReadonlyArray<string> =>
  parseModule(source)[1].map(({ n }) => n);

/** The names `import { a, b as c } from` and `import d from` take, from the text before the specifier. */
const importedNames = (statement: string): ReadonlyArray<string> => {
  const text = statement.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, " ");
  const named = /\{([^}]*)\}/.exec(text)?.[1] ?? "";
  return [
    ...(/^\s*import\s*(?!type\b)[\p{L}_$]/u.test(text) ? ["default"] : []),
    ...named.split(",").flatMap((part) => part.trim().split(/\s+/)[0] || []),
  ];
};

/** Converts every file and checks each import, so an app either builds whole or not at all. */
export const buildGenticApp = (input: {
  readonly entry: string;
  readonly files: ReadonlyArray<GenticAppSourceFile>;
  readonly libraryExports: GenticAppLibraryExports;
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
    // One forward pass: a file can hold thousands of imports, so nothing here rescans the file.
    const parts: Array<string> = [];
    let copied = 0;
    let line = 1;
    let counted = 0;
    for (const found of imports) {
      if (found.d === -2) continue; // import.meta
      for (; counted < found.s; counted++) if (code.charCodeAt(counted) === 10) line++;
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
        const available = input.libraryExports.get(specifier) ?? [];
        const missing =
          found.d === -1
            ? importedNames(code.slice(found.ss, found.s)).filter(
                (name) => !available.includes(name),
              )
            : [];
        if (missing.length > 0) {
          problems.push({
            file: path,
            line,
            message: `"${specifier}" has no export ${missing.join(", ")}. It exports ${available.filter((name) => !name.startsWith("_")).join(", ")}.`,
          });
        }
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
      parts.push(
        code.slice(copied, found.s),
        found.d > -1 ? JSON.stringify(replacement) : replacement,
      );
      copied = found.e;
    }
    parts.push(code.slice(copied));
    modules.set(outputPath(path), parts.join(""));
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
