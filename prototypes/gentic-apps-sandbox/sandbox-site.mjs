// Every page and header of the sandbox prototype. Both the standalone server (serve.mjs) and
// the real Gentic server route call `respond`, so the policies under test exist in one place.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

export const PREFIX = "/api/apps-sandbox";
const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "public");
const APP_ID = "demo";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };

const appDir = (origin) => `${origin}${PREFIX}/app/${APP_ID}/`;
const libDir = (origin) => `${origin}${PREFIX}/lib/`;

// Sandbox flags. The app never gets allow-same-origin, so its origin is opaque.
export const APP_SANDBOX = "allow-scripts";
export const WRAPPER_SANDBOX = "allow-scripts";
// Control frames run without CSP or a wrapper and with every sandbox flag the test page can
// survive, so the receiver proves each attempt is detectable when nothing blocks it.
export const CONTROL_SANDBOX = "allow-scripts allow-forms allow-popups allow-downloads allow-modals";

export function importMap(origin) {
  return JSON.stringify({
    imports: {
      react: `${libDir(origin)}react.js`,
      "react/jsx-runtime": `${libDir(origin)}react-jsx-runtime.js`,
      "react-dom/client": `${libDir(origin)}react-dom-client.js`,
    },
  });
}

// Experiment, not the design: a first script that removes WebRTC from the app's realm and
// from every child frame realm it can see being created.
export const LOCKDOWN = `(() => {
  const NAMES = ["RTCPeerConnection", "webkitRTCPeerConnection", "mozRTCPeerConnection", "RTCDataChannel", "RTCIceTransport"];
  const lock = (w) => {
    for (const name of NAMES) {
      try { Object.defineProperty(w, name, { value: undefined, writable: false, configurable: false }); } catch {}
    }
    const lockChildren = () => { for (let i = 0; i < w.length; i++) { try { lock(w[i]); } catch {} } };
    const wrap = (proto, key) => {
      const original = proto && Object.getOwnPropertyDescriptor(proto, key);
      if (!original) return;
      if (original.set) {
        Object.defineProperty(proto, key, { ...original, set(value) { original.set.call(this, value); lockChildren(); } });
      } else if (typeof original.value === "function") {
        Object.defineProperty(proto, key, { ...original, value(...args) { const result = original.value.apply(this, args); lockChildren(); return result; } });
      }
    };
    for (const key of ["appendChild", "insertBefore", "replaceChild"]) wrap(w.Node?.prototype, key);
    for (const key of ["append", "prepend", "before", "after", "replaceWith", "insertAdjacentHTML", "insertAdjacentElement", "innerHTML", "outerHTML", "setHTMLUnsafe"]) wrap(w.Element?.prototype, key);
    for (const key of ["append", "prepend"]) wrap(w.Document?.prototype, key);
    for (const key of ["write", "writeln"]) wrap(w.Document?.prototype, key);
  };
  lock(window);
})();`;

const sha256 = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

export function appPolicy(origin, lockdown = false) {
  return [
    `sandbox ${APP_SANDBOX}`,
    "default-src 'none'",
    `script-src ${appDir(origin)} ${libDir(origin)} ${sha256(importMap(origin))}${lockdown ? ` ${sha256(LOCKDOWN)}` : ""}`,
    `style-src ${appDir(origin)} 'unsafe-inline'`,
    `img-src ${appDir(origin)} data: blob:`,
    `font-src ${appDir(origin)} data:`,
    "media-src 'none'",
    "connect-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "manifest-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    // CSP3 draft directive; browsers that do not know it ignore it.
    "webrtc 'block'",
  ].join("; ");
}

// The wrapper runs no script. Its frame-src is what stops the app navigating itself away.
export function wrapperPolicy(origin) {
  return [
    `sandbox ${WRAPPER_SANDBOX}`,
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `frame-src ${appDir(origin)}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

const COMMON = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function readPublic(relative) {
  const path = normalize(join(PUBLIC_DIR, relative));
  if (!path.startsWith(PUBLIC_DIR)) return undefined;
  try {
    return readFileSync(path);
  } catch {
    return undefined;
  }
}

function file(relative, extraHeaders = {}) {
  const body = readPublic(relative);
  if (!body) return { status: 404, headers: COMMON, body: "Not Found" };
  const type = TYPES[relative.slice(relative.lastIndexOf("."))] ?? "application/octet-stream";
  return { status: 200, headers: { ...COMMON, "content-type": type, ...extraHeaders }, body };
}

// Only these parameters pass from the wrapper to the app, so the wrapper cannot frame an
// arbitrary address.
function appSearch(searchParams) {
  const search = new URLSearchParams();
  for (const key of ["cfg", "attempt", "run", "recv"]) {
    const value = searchParams.get(key);
    if (value !== null) search.set(key, value);
  }
  return search.toString();
}

/**
 * @param {{ pathname: string, searchParams: URLSearchParams, origin: string }} request
 * @returns {{ status: number, headers: Record<string, string>, body: string | Buffer, probe?: string[] }}
 */
export function respond({ pathname, searchParams, origin }) {
  if (!pathname.startsWith(`${PREFIX}/`) && pathname !== PREFIX) return undefined;
  const path = pathname.slice(PREFIX.length) || "/";

  if (path === "/" || path === "/host.html") return file("host.html");
  if (path === "/host.js") return file("host.js");

  if (path === "/wrapper") {
    const src = `${appDir(origin)}index.html?${appSearch(searchParams)}`;
    return {
      status: 200,
      headers: { ...COMMON, "content-type": TYPES[".html"], "content-security-policy": wrapperPolicy(origin) },
      body: `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><iframe sandbox="${APP_SANDBOX}" allow="" referrerpolicy="no-referrer" src="${escapeHtml(src)}"></iframe>`,
    };
  }

  if (path === `/app/${APP_ID}/index.html`) {
    const map = importMap(origin);
    const cfg = searchParams.get("cfg");
    return {
      status: 200,
      headers: {
        ...COMMON,
        "content-type": TYPES[".html"],
        ...(cfg === "control" ? {} : { "content-security-policy": appPolicy(origin, cfg === "lockdown") }),
      },
      body: `<!doctype html><html><head><meta charset="utf-8">${cfg === "lockdown" ? `<script>${LOCKDOWN}</script>` : ""}<script type="importmap">${map}</script><script type="module" src="${appDir(origin)}main.js"></script></head><body><div id="root"></div></body></html>`,
    };
  }

  // Module scripts from an opaque origin are CORS requests with `Origin: null`.
  const cors = { "access-control-allow-origin": "*" };
  if (path === `/app/${APP_ID}/main.js`) return file("app/main.js", cors);
  if (path === `/app/${APP_ID}/escape.js`) return file("app/escape.js", cors);
  if (path.startsWith("/lib/") && path.endsWith(".js")) return file(path.slice(1), cors);

  // Stand-in for Gentic's own API, to check an app cannot reach it.
  if (path.startsWith("/probe/")) {
    return { status: 204, headers: COMMON, body: "", probe: path.split("/").slice(2) };
  }

  return { status: 404, headers: COMMON, body: "Not Found" };
}
