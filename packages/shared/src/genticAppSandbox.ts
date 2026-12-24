/**
 * Every page, header and script a Gentic App is served with. App code is untrusted, so it runs in
 * an opaque-origin frame inside a Gentic-owned wrapper page; see docs/internals/19_gentic-apps.md.
 * The server and the browser sandbox test both build their responses here, so the policies under
 * test are the ones served.
 */

export const GENTIC_APP_ROUTE_PREFIX = "/api/gentic-apps";

/** What an app posts to the Gentic page when it fails to start or crashes. */
export const GENTIC_APP_ERROR_MESSAGE = "gentic-app:error";

/** The only modules an app may import, besides its own files. */
export const GENTIC_APP_LIBRARIES = {
  react: "react.js",
  "react/jsx-runtime": "react-jsx-runtime.js",
  "react-dom/client": "react-dom-client.js",
} as const;

export const GENTIC_APP_BOOT_FILE = "__gentic/boot.js";

/** Sandbox flags for both frames. Never `allow-same-origin`, so the app's origin stays opaque. */
export const GENTIC_APP_SANDBOX = "allow-scripts";

/**
 * Put at the top of every JavaScript response an app can load, so it runs first in every realm,
 * fresh child frames included. CSP cannot block WebRTC, which would otherwise send data out. It
 * parses as a classic script and as a module, and fails closed: a throw stops the file it heads.
 * Proven in GEN-1; change it only with a new run of that matrix.
 */
export const GENTIC_APP_PRELUDE = `;(function (O) {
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

const GENTIC_APP_JAVASCRIPT_TYPE = "text/javascript; charset=utf-8";
const HTML_TYPE = "text/html; charset=utf-8";

/**
 * On every response under the prefix. `nosniff` keeps a non-JavaScript response from running as a
 * script without the prelude; nothing under the prefix may ever redirect, because CSP stops
 * checking paths once a request is redirected.
 */
const GENTIC_APP_COMMON_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
} as const;

/** `'self'` means nothing in an opaque origin, so every source is an absolute, path-scoped URL. */
export interface GenticAppLocation {
  /** `<origin>/api/gentic-apps/s/<token>/`, which only this app's files are under. */
  readonly appDir: string;
  /** `<origin>/api/gentic-apps/lib/<hash>/`. */
  readonly libDir: string;
}

const genticAppImportMap = (libDir: string): string =>
  JSON.stringify({
    imports: Object.fromEntries(
      Object.entries(GENTIC_APP_LIBRARIES).map(([specifier, file]) => [specifier, libDir + file]),
    ),
  });

/** The CSP source for an inline script, such as the import map. */
const cspHash = async (text: string): Promise<string> => {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return `'sha256-${btoa(binary)}'`;
};

const genticAppDocumentPolicy = (location: GenticAppLocation, importMapHash: string) =>
  [
    `sandbox ${GENTIC_APP_SANDBOX}`,
    "default-src 'none'",
    `script-src ${location.appDir} ${location.libDir} ${importMapHash}`,
    `style-src ${location.appDir} 'unsafe-inline'`,
    `img-src ${location.appDir} data: blob:`,
    `font-src ${location.appDir} data:`,
    "media-src 'none'",
    "connect-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "manifest-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    // A draft directive every browser tested ignores; the prelude is what blocks WebRTC.
    "webrtc 'block'",
  ].join("; ");

/** The wrapper runs no script. Its `frame-src` is what stops the app navigating itself away. */
const genticAppWrapperPolicy = (appDir: string) =>
  [
    `sandbox ${GENTIC_APP_SANDBOX}`,
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `frame-src ${appDir}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface GenticAppResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export const genticAppWrapperResponse = (appDir: string): GenticAppResponse => ({
  status: 200,
  headers: {
    ...GENTIC_APP_COMMON_HEADERS,
    "content-type": HTML_TYPE,
    "cache-control": "no-store",
    "content-security-policy": genticAppWrapperPolicy(appDir),
  },
  body: `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><iframe sandbox="${GENTIC_APP_SANDBOX}" allow="" referrerpolicy="no-referrer" src="${escapeHtml(`${appDir}index.html`)}"></iframe>`,
});

export const genticAppDocumentResponse = async (
  location: GenticAppLocation,
): Promise<GenticAppResponse> => {
  const importMap = genticAppImportMap(location.libDir);
  return {
    status: 200,
    headers: {
      ...GENTIC_APP_COMMON_HEADERS,
      "content-type": HTML_TYPE,
      "cache-control": "no-store",
      "content-security-policy": genticAppDocumentPolicy(location, await cspHash(importMap)),
    },
    body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script type="importmap">${importMap}</script><script type="module" src="${escapeHtml(location.appDir + GENTIC_APP_BOOT_FILE)}"></script></head><body><div id="root"></div></body></html>`,
  };
};

/**
 * Renders the entry's default export. Every failure is posted to the Gentic page, which says what
 * happened; the wrapper is the app's parent, so the Gentic page is the one above it.
 */
export const genticAppBootScript = (entryModule: string) => `const report = (error) => {
  const message = error instanceof Error ? error.message : String(error);
  parent.parent.postMessage({ type: ${JSON.stringify(GENTIC_APP_ERROR_MESSAGE)}, message: message.slice(0, 2000) }, "*");
};
addEventListener("error", (event) => report(event.error ?? event.message));
addEventListener("unhandledrejection", (event) => report(event.reason));
Promise.all([import("react"), import("react-dom/client"), import(${JSON.stringify(`../${entryModule}`)})])
  .then(([React, ReactDOM, app]) => {
    const Root = app.default;
    // memo, forwardRef and lazy components are objects tagged with $$typeof.
    if (typeof Root !== "function" && typeof Root?.$$typeof !== "symbol") {
      throw new Error("The entry file has no default export to render.");
    }
    ReactDOM.createRoot(document.getElementById("root"), { onUncaughtError: report }).render(React.createElement(Root));
  })
  .catch(report);
`;

/** Every JavaScript response, whatever its source, goes through here. */
export const genticAppScriptResponse = (
  source: string,
  cacheControl: string,
): GenticAppResponse => ({
  status: 200,
  headers: {
    ...GENTIC_APP_COMMON_HEADERS,
    "content-type": GENTIC_APP_JAVASCRIPT_TYPE,
    "cache-control": cacheControl,
    // Module scripts from an opaque origin are CORS requests with `Origin: null`.
    "access-control-allow-origin": "*",
  },
  body: GENTIC_APP_PRELUDE + source,
});

export const genticAppNotFoundResponse = (): GenticAppResponse => ({
  status: 404,
  headers: {
    ...GENTIC_APP_COMMON_HEADERS,
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
  },
  body: "Not Found",
});
