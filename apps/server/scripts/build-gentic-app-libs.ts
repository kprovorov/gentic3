// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- a one-off build script that runs before any Effect runtime.
// Builds React as ES modules for Gentic Apps, which load them offline through an import map.
// Run after changing the catalog's React version: node apps/server/scripts/build-gentic-app-libs.ts
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { build } from "vite-plus";

const outDir = NodePath.join(import.meta.dirname, "../src/genticApps/lib");
// The web client's React, so apps run the same version Gentic ships.
const require = NodeModule.createRequire(
  NodePath.join(import.meta.dirname, "../../web/package.json"),
);
const react = require("react") as Record<string, unknown>;
const names = Object.keys(react).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
const reactShim = `import React from "react";\nexport default React;\nexport const { ${names.join(", ")} } = React;\n`;

const entries: Record<string, string> = {
  react: `import React from ${JSON.stringify(require.resolve("react"))};\nexport default React;\nexport const { ${names.join(", ")} } = React;\n`,
  "react-jsx-runtime": `import runtime from ${JSON.stringify(require.resolve("react/jsx-runtime"))};\nexport const { jsx, jsxs, Fragment } = runtime;\n`,
  "react-dom-client": `import client from ${JSON.stringify(require.resolve("react-dom/client"))};\nexport const { createRoot, hydrateRoot } = client;\n`,
};

const work = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "gentic-app-libs-"));
try {
  for (const [name, source] of Object.entries(entries)) {
    const entry = NodePath.join(work, `${name}.mjs`);
    NodeFS.writeFileSync(entry, source);
    await build({
      configFile: false,
      logLevel: "warn",
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [
        {
          // Every library shares the one React the import map resolves. A CommonJS
          // `require("react")` cannot reach an external ES module, so it gets an ES shim.
          name: "react-as-import-map-specifier",
          enforce: "pre",
          resolveId(id, importer) {
            if (name === "react" || !importer) return null;
            if (importer === "\0react-shim") return { id: "react", external: true };
            if (id === "react") return "\0react-shim";
            return null;
          },
          load(id) {
            return id === "\0react-shim" ? reactShim : null;
          },
        },
      ],
      build: {
        write: true,
        emptyOutDir: false,
        outDir,
        minify: true,
        lib: { entry, formats: ["es"], fileName: () => `${name}.raw.js` },
        // Lib mode keeps whitespace for ES output; these files are only ever run, never read.
        rolldownOptions: { output: { minify: true, comments: { legal: true } } },
      },
    });
  }
} finally {
  NodeFS.rmSync(work, { recursive: true, force: true });
}
console.log(`Built React ${String(react.version)} for Gentic Apps in ${outDir}`);
