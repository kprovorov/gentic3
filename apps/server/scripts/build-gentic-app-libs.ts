#!/usr/bin/env node
// Builds what Gentic Apps import, and copies Gentic's font for them, so they load offline.
import * as NodeModule from "node:module";

import { GENTIC_APP_FONTS } from "@gentic/shared/genticAppSandbox";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Command, Flag } from "effect/cli";
import { build } from "vite-plus";

class GenticAppLibBuildError extends Schema.TaggedError<GenticAppLibBuildError>()(
  "GenticAppLibBuildError",
  { library: Schema.String, cause: Schema.Defect() },
) {
  override get message() {
    return `Could not build ${this.library} for Gentic Apps.`;
  }
}

class StaleGenticAppLibsError extends Schema.TaggedError<StaleGenticAppLibsError>()(
  "StaleGenticAppLibsError",
  { files: Schema.Array(Schema.String) },
) {
  override get message() {
    return `Gentic App libraries are stale (${this.files.join(", ")}). Run vp run gentic-app-libs:generate.`;
  }
}

// The web client's React and font, so apps get the versions Gentic ships.
const require = NodeModule.createRequire(new URL("../../web/package.json", import.meta.url));
// The kit is ES modules, so its imports of these stay as they are for the import map.
const SHARED = new Set(["react", "react/jsx-runtime"]);

const libraryEntries = () => {
  const react = require("react") as Record<string, unknown>;
  const names = Object.keys(react).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
  const reactFrom = (source: string) =>
    `import React from ${JSON.stringify(source)};\nexport default React;\nexport const { ${names.join(", ")} } = React;\n`;
  return {
    // Every library shares the one React the import map resolves. A CommonJS
    // `require("react")` cannot reach an external ES module, so it gets an ES shim.
    reactShim: reactFrom("react"),
    entries: {
      react: reactFrom(require.resolve("react")),
      "react-jsx-runtime": `import runtime from ${JSON.stringify(require.resolve("react/jsx-runtime"))};\nexport const { jsx, jsxs, Fragment } = runtime;\n`,
      "react-dom-client": `import client from ${JSON.stringify(require.resolve("react-dom/client"))};\nexport const { createRoot, hydrateRoot } = client;\n`,
    },
    kit: {
      "gentic-ui": new URL("../../../packages/app-kit/src/ui.tsx", import.meta.url),
      "gentic-charts": new URL("../../../packages/app-kit/src/charts.tsx", import.meta.url),
    },
  };
};

const buildLibraries = Effect.fn("buildGenticAppLibs")(function* (check: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const outDir = yield* path.fromFileUrl(new URL("../src/genticApps/lib/", import.meta.url));
  const work = yield* fs.makeTempDirectoryScoped({ prefix: "gentic-app-libs-" });
  const { reactShim, entries, kit } = libraryEntries();

  const inputs: Array<{ name: string; entry: string; isKit: boolean }> = [];
  for (const [name, source] of Object.entries(entries)) {
    const entry = path.join(work, `${name}.mjs`);
    yield* fs.writeFileString(entry, source);
    inputs.push({ name, entry, isKit: false });
  }
  for (const [name, url] of Object.entries(kit)) {
    inputs.push({ name, entry: yield* path.fromFileUrl(url), isKit: true });
  }

  const outputs = yield* Effect.forEach(inputs, ({ name, entry, isKit }) =>
    Effect.tryPromise({
      try: () =>
        build({
          configFile: false,
          logLevel: "warn",
          define: { "process.env.NODE_ENV": '"production"' },
          plugins: [
            {
              name: "react-as-import-map-specifier",
              enforce: "pre",
              resolveId(id, importer) {
                if (name === "react" || !importer) return null;
                if (isKit) return SHARED.has(id) ? { id, external: true } : null;
                if (importer === "\0react-shim") return { id: "react", external: true };
                return id === "react" ? "\0react-shim" : null;
              },
              load(id) {
                return id === "\0react-shim" ? reactShim : null;
              },
            },
          ],
          build: {
            emptyOutDir: false,
            outDir: work,
            minify: true,
            lib: { entry, formats: ["es"], fileName: () => `${name}.raw.js` },
            // Lib mode keeps whitespace for ES output; these files are only ever run, never read.
            rolldownOptions: { output: { minify: true, comments: { legal: true } } },
          },
        }),
      catch: (cause) => new GenticAppLibBuildError({ library: name, cause }),
    }).pipe(Effect.as({ from: path.join(work, `${name}.raw.js`), file: `${name}.raw.js` })),
  );
  for (const font of Object.keys(GENTIC_APP_FONTS)) {
    const name = path.basename(font, ".woff2");
    outputs.push({
      from: require.resolve(`@fontsource-variable/inter/files/${name}-wght-normal.woff2`),
      file: `${name}.raw.woff2`,
    });
  }

  const stale: Array<string> = [];
  for (const { from, file } of outputs) {
    const built = yield* fs.readFile(from);
    const target = path.join(outDir, file);
    const current = (yield* fs.exists(target)) ? yield* fs.readFile(target) : undefined;
    if (current !== undefined && Buffer.compare(current, built) === 0) continue;
    stale.push(file);
    if (!check) yield* fs.writeFile(target, built);
  }
  if (check && stale.length > 0) {
    return yield* new StaleGenticAppLibsError({ files: stale });
  }
  yield* Console.log(stale.length === 0 ? "Up to date." : `Wrote ${stale.join(", ")}.`);
}, Effect.scoped);

const command = Command.make(
  "build-gentic-app-libs",
  { check: Flag.Boolean("check").pipe(Flag.withDefault(false)) },
  ({ check }) => buildLibraries(check),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
