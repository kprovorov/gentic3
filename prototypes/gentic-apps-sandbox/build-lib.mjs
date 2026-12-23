// Builds the "shipped libraries" (React as ES modules) into public/lib so the sandbox
// page needs no install. Run from the repo after `vp i`: node prototypes/gentic-apps-sandbox/build-lib.mjs
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../..");
const require = createRequire(join(repo, "apps/web/package.json"));
const { rolldown } = await import(
  pathToFileURL(
    join(repo, "node_modules/.pnpm/rolldown@1.3.4/node_modules/rolldown/dist/index.mjs"),
  ).href
);

const reactPath = require.resolve("react");
const reactDomClientPath = require.resolve("react-dom/client");
const jsxRuntimePath = require.resolve("react/jsx-runtime");
const react = require("react");
const names = Object.keys(react).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));

const work = mkdtempSync(join(tmpdir(), "gentic-apps-lib-"));
const entries = {
  react: `import React from ${JSON.stringify(reactPath)};\nexport default React;\nexport const { ${names.join(", ")} } = React;\n`,
  "react-jsx-runtime": `import runtime from ${JSON.stringify(jsxRuntimePath)};\nexport const { jsx, jsxs, Fragment } = runtime;\n`,
  "react-dom-client": `import client from ${JSON.stringify(reactDomClientPath)};\nexport const { createRoot, hydrateRoot } = client;\n`,
};

for (const [name, source] of Object.entries(entries)) {
  const entry = join(work, `${name}.mjs`);
  writeFileSync(entry, source);
  const bundle = await rolldown({
    input: entry,
    transform: { define: { "process.env.NODE_ENV": '"production"' } },
    plugins: [
      {
        // Every library shares the one React instance the import map resolves. CommonJS
        // `require("react")` cannot reach an external ES module, so it gets an ES shim.
        name: "react-as-import-map-specifier",
        resolveId(id, importer) {
          if (name === "react" || !importer) return null;
          if (importer === "\0react-shim") return { id: "react", external: true };
          if (id === "react") return "\0react-shim";
          return null;
        },
        load(id) {
          if (id !== "\0react-shim") return null;
          return `import React from "react";\nexport default React;\nexport const { ${names.join(", ")} } = React;\n`;
        },
      },
    ],
  });
  await bundle.write({ file: join(here, "public/lib", `${name}.js`), format: "esm", minify: true });
  await bundle.close();
}
rmSync(work, { recursive: true, force: true });
console.log("built public/lib/{react,react-jsx-runtime,react-dom-client}.js");
