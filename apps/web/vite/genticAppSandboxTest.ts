// oxlint-disable effecttsgo/node-builtin-import -- Vite's Connect middleware runs outside the Effect runtime.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  GENTIC_APP_BOOT_FILE,
  GENTIC_APP_ERROR_MESSAGE,
  GENTIC_APP_LIBRARIES,
  type GenticAppResponse,
  genticAppBootScript,
  genticAppDocumentResponse,
  genticAppNotFoundResponse,
  genticAppScriptResponse,
  genticAppWrapperResponse,
} from "@gentic/shared/genticAppSandbox";
import type { Plugin } from "vite-plus";

const GENTIC_APP_TEST_PREFIX = "/__gentic-app-test";

const fixtures = NodePath.resolve(import.meta.dirname, "../test/fixtures/genticApps");
const libraries = NodePath.resolve(import.meta.dirname, "../../server/src/genticApps/lib");

/**
 * Serves Gentic Apps to the browser tests with the pages, policies and prelude the server sends,
 * from the module the server builds them with. `s/<run>/` is a sandboxed app; `c/<run>/` is the
 * same app with no policy or prelude, the control that shows an attempt would be seen if it
 * worked. Requests under `hit/` are what an app got out; `hits` lists them.
 */
export function genticAppSandboxTestPlugin(): Plugin {
  const hits = new Set<string>();
  const appSource = (run: string, file: string) => {
    if (file === "constants.js") {
      return `export const GENTIC_APP_ERROR_MESSAGE = ${JSON.stringify(GENTIC_APP_ERROR_MESSAGE)};`;
    }
    if (file === "secret.js") {
      hits.add(`${run}/secret`);
      return "export const secret = 1;";
    }
    if (file !== "app.js") return undefined;
    const fixture = run === "benign" ? "benign.js" : "hostile.js";
    return NodeFS.readFileSync(NodePath.join(fixtures, fixture), "utf8");
  };
  const respond = async (origin: string, path: string): Promise<GenticAppResponse> => {
    const [kind = "", run = "", ...rest] = path.split("/");
    const file = rest.join("/");
    if (kind === "hit") {
      hits.add(`${run}/${file}`);
      return { status: 200, headers: { "content-type": "text/plain" }, body: "" };
    }
    // `lib` is what sandboxed apps import; `control-lib` is the same React with no prelude.
    if (kind === "lib" || kind === "control-lib") {
      const name = Object.values(GENTIC_APP_LIBRARIES).find((candidate) => candidate === run);
      if (name === undefined) return genticAppNotFoundResponse();
      const source = NodeFS.readFileSync(
        NodePath.join(libraries, name.replace(/\.js$/, ".raw.js")),
        "utf8",
      );
      if (kind === "lib") return genticAppScriptResponse(source, "no-store");
      return { status: 200, headers: { "content-type": "text/javascript" }, body: source };
    }
    if (kind === "w") {
      return genticAppWrapperResponse(`${origin}${GENTIC_APP_TEST_PREFIX}/s/${run}/`);
    }
    if (kind !== "s" && kind !== "c") return genticAppNotFoundResponse();
    const appDir = `${origin}${GENTIC_APP_TEST_PREFIX}/${kind}/${run}/`;
    // The control's other app lives beside it, as it would for a sandboxed app.
    const target = run.startsWith("other-") ? run.slice("other-".length) : run;
    if (file === "index.html") {
      const libDir = `${origin}${GENTIC_APP_TEST_PREFIX}/${kind === "s" ? "lib" : "control-lib"}/`;
      const document = await genticAppDocumentResponse({ appDir, libDir });
      if (kind === "s") return document;
      const { "content-security-policy": _policy, ...headers } = document.headers;
      return { ...document, headers };
    }
    const source =
      file === GENTIC_APP_BOOT_FILE ? genticAppBootScript("app.js") : appSource(target, file);
    if (source === undefined) return genticAppNotFoundResponse();
    if (kind === "s") return genticAppScriptResponse(source, "no-store");
    return { status: 200, headers: { "content-type": "text/javascript" }, body: source };
  };
  return {
    name: "gentic:test-gentic-app-sandbox",
    configureServer(server) {
      server.middlewares.use(GENTIC_APP_TEST_PREFIX, (request, response) => {
        const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
        const path = url.pathname.replace(/^\//, "");
        if (path === "hits") {
          response.setHeader("content-type", "application/json");
          response.end(JSON.stringify([...hits]));
          return;
        }
        void respond(url.origin, path).then((served) => {
          response.writeHead(served.status, served.headers);
          response.end(served.body);
        });
      });
    },
  };
}
