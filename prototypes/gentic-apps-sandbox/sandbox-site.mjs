// Every page and header of the sandbox prototype. Both the standalone server (serve.mjs) and
// the real Gentic server route call `respond`, so the policies under test exist in one place.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

export const PREFIX = "/api/apps-sandbox";
const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "public");
const APP_ID = "demo";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".bin": "application/octet-stream",
};

// The prelude setup serves the same files under /p/, with PRELUDE at the top of every script.
const appDir = (origin, prelude = false) => `${origin}${PREFIX}${prelude ? "/p" : ""}/app/${APP_ID}/`;
const libDir = (origin, prelude = false) => `${origin}${PREFIX}${prelude ? "/p" : ""}/lib/`;

// Sandbox flags. The app never gets allow-same-origin, so its origin is opaque.
export const APP_SANDBOX = "allow-scripts";
export const WRAPPER_SANDBOX = "allow-scripts";
// Control frames run without CSP or a wrapper and with every sandbox flag the test page can
// survive, so the receiver proves each attempt is detectable when nothing blocks it.
export const CONTROL_SANDBOX = "allow-scripts allow-forms allow-popups allow-downloads allow-modals";

export function importMap(origin, prelude = false) {
  const lib = libDir(origin, prelude);
  return JSON.stringify({
    imports: {
      react: `${lib}react.js`,
      "react/jsx-runtime": `${lib}react-jsx-runtime.js`,
      "react-dom/client": `${lib}react-dom-client.js`,
      "gasb-slots": `${lib}slots.js`,
    },
  });
}

// Experiment: the server puts this at the top of every JavaScript response, so it runs before
// any app code in every realm, fresh child frames included. It must parse as both a classic
// script and a module, and it fails closed: a throw stops the file it was prepended to.
export const PRELUDE = `;(function (O) {
  "use strict";
  // The file below can shadow any free name read here (a module-scoped var, function or
  // import), so read only \`window\`, check it, and throw rather than skip.
  if (typeof window !== "object" || window === null || window.window !== window) throw "gentic prelude: window is shadowed";
  var w = window;
  var names = ["RTCPeerConnection", "webkitRTCPeerConnection", "mozRTCPeerConnection", "RTCDataChannel", "RTCIceTransport", "RTCRtpSender", "RTCRtpReceiver", "RTCRtpTransceiver", "RTCDtlsTransport", "RTCSctpTransport"];
  var own = O.getOwnPropertyNames(w);
  for (var i = 0; i < own.length; i++) if (/^(webkit|moz)?RTC/.test(own[i])) names[names.length] = own[i];
  for (var j = 0; j < names.length; j++) O.defineProperty(w, names[j], { value: void 0, writable: false, enumerable: false, configurable: false });
  if (w.RTCPeerConnection !== void 0 || w.webkitRTCPeerConnection !== void 0) throw "gentic prelude: WebRTC still present";
})(({}).constructor);
`;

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

export function appPolicy(origin, { lockdown = false, prelude = false } = {}) {
  const app = appDir(origin, prelude);
  return [
    `sandbox ${APP_SANDBOX}`,
    "default-src 'none'",
    `script-src ${app} ${libDir(origin, prelude)} ${sha256(importMap(origin, prelude))}${lockdown ? ` ${sha256(LOCKDOWN)}` : ""}`,
    `style-src ${app} 'unsafe-inline'`,
    `img-src ${app} data: blob:`,
    `font-src ${app} data:`,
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
export function wrapperPolicy(origin, prelude = false) {
  return [
    `sandbox ${WRAPPER_SANDBOX}`,
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `frame-src ${appDir(origin, prelude)}`,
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

function file(relative, extraHeaders = {}, prelude = false) {
  const body = readPublic(relative);
  if (!body) return { status: 404, headers: COMMON, body: "Not Found" };
  const type = TYPES[relative.slice(relative.lastIndexOf("."))] ?? "application/octet-stream";
  const script = type.startsWith("text/javascript");
  return {
    status: 200,
    headers: { ...COMMON, "content-type": type, ...extraHeaders },
    body: prelude && script ? Buffer.concat([Buffer.from(PRELUDE), body]) : body,
  };
}

// Only these parameters pass from the wrapper to the app, so the wrapper cannot frame an
// arbitrary address.
function appSearch(searchParams) {
  const search = new URLSearchParams();
  for (const key of ["cfg", "attempt", "run", "recv", "portcfg", "slot"]) {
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
  let path = pathname.slice(PREFIX.length) || "/";
  const prelude = path.startsWith("/p/");
  if (prelude) path = path.slice(2);

  if (!prelude && (path === "/" || path === "/host.html")) return file("host.html");
  if (!prelude && path === "/host.js") return file("host.js");

  if (!prelude && path === "/wrapper") {
    const wrapsPrelude = searchParams.get("cfg") === "prelude";
    const src = `${appDir(origin, wrapsPrelude)}index.html?${appSearch(searchParams)}`;
    return {
      status: 200,
      headers: { ...COMMON, "content-type": TYPES[".html"], "content-security-policy": wrapperPolicy(origin, wrapsPrelude) },
      body: `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><iframe sandbox="${APP_SANDBOX}" allow="" referrerpolicy="no-referrer" src="${escapeHtml(src)}"></iframe>`,
    };
  }

  if (path === `/app/${APP_ID}/index.html`) {
    const map = importMap(origin, prelude);
    const cfg = searchParams.get("cfg");
    return {
      status: 200,
      headers: {
        ...COMMON,
        "content-type": TYPES[".html"],
        ...(cfg === "control" ? {} : { "content-security-policy": appPolicy(origin, { lockdown: cfg === "lockdown", prelude }) }),
      },
      body: `<!doctype html><html><head><meta charset="utf-8">${cfg === "lockdown" ? `<script>${LOCKDOWN}</script>` : ""}<script type="importmap">${map}</script><script type="module" src="${appDir(origin, prelude)}main.js"></script></head><body><div id="root"></div></body></html>`,
    };
  }

  // Stand-in for a server bug, never part of the design: a redirect under the app folder. CSP
  // ignores the path of a redirected request, so this shows what one would expose.
  if (path === `/app/${APP_ID}/__redirect`) {
    const to = searchParams.get("to") ?? "";
    if (!to.startsWith(`${PREFIX}/`)) return { status: 400, headers: COMMON, body: "bad" };
    return { status: 302, headers: { ...COMMON, location: to }, body: "" };
  }

  // Module scripts from an opaque origin are CORS requests with `Origin: null`.
  const cors = { "access-control-allow-origin": "*" };
  const appFile = path.startsWith(`/app/${APP_ID}/`) && path.slice(`/app/${APP_ID}/`.length);
  if (appFile && /^[a-z0-9-]+\.(js|txt|json|css|svg|html|bin)$/.test(appFile) && appFile !== "index.html") {
    return file(`app/${appFile}`, cors, prelude);
  }
  if (path.startsWith("/lib/") && path.endsWith(".js")) return file(path.slice(1), cors, prelude);

  // Stand-in for Gentic's own API, to check an app cannot reach it.
  if (path.startsWith("/probe/")) {
    return { status: 204, headers: COMMON, body: "", probe: path.split("/").slice(2) };
  }

  return { status: 404, headers: COMMON, body: "Not Found" };
}
