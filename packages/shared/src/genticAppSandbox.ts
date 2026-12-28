/**
 * Every page, header and script a Gentic App is served with. App code is untrusted, so it runs in
 * an opaque-origin frame inside a Gentic-owned wrapper page; see docs/internals/19_gentic-apps.md.
 * The server and the browser sandbox test both build their responses here, so the policies under
 * test are the ones served.
 */

import { htmlRenderDefaultThemeCss, type HtmlRenderTheme } from "./htmlRender.ts";

export const GENTIC_APP_ROUTE_PREFIX = "/api/gentic-apps";

/** What an app posts to the Gentic page when it fails to start or crashes. */
export const GENTIC_APP_ERROR_MESSAGE = "gentic-app:error";

/** What an app posts to ask for its context. An older Gentic page never answers. */
export const GENTIC_APP_READY_MESSAGE = "gentic-app:ready";

/** What the Gentic page posts to an app: in answer to "ready", then on every change. */
const GENTIC_APP_CONTEXT_MESSAGE = "gentic-app:context";

export interface GenticAppContext {
  readonly theme: HtmlRenderTheme;
  /** The user's Gentic language, such as `pt-BR`. */
  readonly locale: string;
}

export const genticAppContextMessage = (context: GenticAppContext) => ({
  type: GENTIC_APP_CONTEXT_MESSAGE,
  context,
});
/** What an app posts to the Gentic page the first time the user clicks, taps or types in it. */
export const GENTIC_APP_TOUCHED_MESSAGE = "gentic-app:touched";

/** The only modules an app may import, besides its own files. */
export const GENTIC_APP_LIBRARIES = {
  react: "react.js",
  "gentic/ui": "gentic-ui.js",
  "gentic/charts": "gentic-charts.js",
  "react/jsx-runtime": "react-jsx-runtime.js",
  "react-dom/client": "react-dom-client.js",
} as const;

export const GENTIC_APP_BOOT_FILE = "__gentic/boot.js";

/**
 * Gentic's own font where the system has none better, by served file. Only the parts its languages
 * use; other characters fall through to the system's fonts. The browser loads a part when it's used.
 */
export const GENTIC_APP_FONTS = {
  "__gentic/inter-latin.woff2":
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "__gentic/inter-latin-ext.woff2":
    "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  "__gentic/inter-cyrillic.woff2": "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116",
} as const;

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

/**
 * An app looks like Gentic before it adds a style of its own. Everything here is in the `gentic`
 * layer, so anything an app writes outside a layer wins, whatever its selector. The boot script
 * puts the user's theme into the last rule.
 */
const genticAppStyles = (appDir: string) =>
  [
    ...Object.entries(GENTIC_APP_FONTS).map(
      ([file, range]) =>
        `@font-face{font-family:"Inter Variable";font-weight:100 900;font-display:swap;src:url(${JSON.stringify(appDir + file)}) format("woff2");unicode-range:${range}}`,
    ),
    "@layer gentic{",
    htmlRenderDefaultThemeCss(),
    "*,::before,::after{box-sizing:border-box}",
    "html{color:var(--foreground);font-family:var(--font-sans);font-size:var(--font-size-root,16px);line-height:1.5;-webkit-text-size-adjust:100%}",
    // On the body, so an app that restyles its body paints the whole page.
    "body{margin:0;background:var(--background);font-size:.875rem}",
    "button,input,select,textarea{font:inherit}",
    "code,kbd,pre,samp{font-family:var(--font-mono)}",
    "}",
  ].join("");

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface GenticAppResponse<Body = string> {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Body;
}

// A frame paints an opaque page behind a document whose scheme differs from its own: a white flash
// in dark mode.
const COLOR_SCHEME_META = '<meta name="color-scheme" content="light dark">';
const THEME_STYLE_ID = "gentic-theme";

export const genticAppWrapperResponse = (appDir: string): GenticAppResponse => ({
  status: 200,
  headers: {
    ...GENTIC_APP_COMMON_HEADERS,
    "content-type": HTML_TYPE,
    "cache-control": "no-store",
    "content-security-policy": genticAppWrapperPolicy(appDir),
  },
  body: `<!doctype html><meta charset="utf-8">${COLOR_SCHEME_META}<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><iframe sandbox="${GENTIC_APP_SANDBOX}" allow="" referrerpolicy="no-referrer" src="${escapeHtml(`${appDir}index.html`)}"></iframe>`,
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
    body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${COLOR_SCHEME_META}<style>${genticAppStyles(location.appDir)}</style><style id="${THEME_STYLE_ID}">@layer gentic{:root{}}</style><script type="importmap">${importMap}</script><script type="module" src="${escapeHtml(location.appDir + GENTIC_APP_BOOT_FILE)}"></script></head><body><div id="root"></div></body></html>`,
  };
};

/**
 * Renders the entry's default export once the user's theme is on, and keeps the theme and language
 * current. Every failure is posted to the Gentic page, which says what happened; the wrapper is the
 * app's parent, so the Gentic page is the one above it.
 */
export const genticAppBootScript = (entryModule: string) => `const gentic = parent.parent;
const report = (error) => {
  const message = error instanceof Error ? error.message : String(error);
  gentic.postMessage({ type: ${JSON.stringify(GENTIC_APP_ERROR_MESSAGE)}, message: message.slice(0, 2000) }, "*");
};
addEventListener("error", (event) => report(event.error ?? event.message));
addEventListener("unhandledrejection", (event) => report(event.reason));
// Set up before the app's own code loads. Only the frame can see this; the Gentic page can't.
const touches = ["pointerdown", "keydown", "input"];
const onTouch = (event) => {
  if (!event.isTrusted) return;
  for (const type of touches) removeEventListener(type, onTouch, true);
  gentic.postMessage({ type: ${JSON.stringify(GENTIC_APP_TOUCHED_MESSAGE)} }, "*");
};
for (const type of touches) addEventListener(type, onTouch, true);
const themeRule = document.getElementById(${JSON.stringify(THEME_STYLE_ID)}).sheet.cssRules[0].cssRules[0].style;
const context = new Promise((resolve) => {
  addEventListener("message", ({ source, data }) => {
    if (source !== gentic || data?.type !== ${JSON.stringify(GENTIC_APP_CONTEXT_MESSAGE)}) return;
    const { theme, locale } = data.context;
    themeRule.setProperty("color-scheme", theme.appearance);
    for (const [name, value] of Object.entries(theme.variables)) themeRule.setProperty(name, value);
    document.documentElement.lang = locale;
    resolve();
  });
  // An older Gentic page never answers; the app then keeps the default theme.
  setTimeout(resolve, 1000);
  gentic.postMessage({ type: ${JSON.stringify(GENTIC_APP_READY_MESSAGE)} }, "*");
});
Promise.all([import("react"), import("react-dom/client"), import(${JSON.stringify(`../${entryModule}`)}), context])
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

export const genticAppFontResponse = (
  body: Uint8Array,
  cacheControl: string,
): GenticAppResponse<Uint8Array> => ({
  status: 200,
  headers: {
    ...GENTIC_APP_COMMON_HEADERS,
    "content-type": "font/woff2",
    "cache-control": cacheControl,
    // Fonts are always CORS requests, and an opaque origin's is `Origin: null`.
    "access-control-allow-origin": "*",
  },
  body,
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
