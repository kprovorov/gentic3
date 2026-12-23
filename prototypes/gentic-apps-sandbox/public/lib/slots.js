// Shared by the receiver, the test page and the hostile app. Channels that cannot carry a tag
// in a URL (preconnect, WebRTC) each get their own port: base + 1 + config * 40 + slot. The
// receiver listens on TCP and UDP on every port.
export const CONFIGS = ["control", "csp", "wrapped", "lockdown", "prelude"];
export const SLOTS = [
  "preconnect", "dns-prefetch", "webrtc-turn-tcp", "webrtc-stun", "webrtc-iframe-realm", "webrtc-srcdoc-realm",
  "srcdoc-module", "srcdoc-module-dep", "srcdoc-nested", "srcdoc-svg-script", "svg-script-parent",
  "srcdoc-inline", "srcdoc-inline-svg", "srcdoc-handler", "srcdoc-js-url", "parent-js-url",
  "eval-family", "srcdoc-data-blob", "nonjs-as-classic", "nonjs-as-module", "unprelude-copy",
  "path-traversal", "redirect-simulated", "ctor-prefixed", "ctor-descriptor", "ctor-delete", "ctor-scan",
  "ctor-hoist-classic", "ctor-let-tdz", "ctor-dom-clobber", "shadow-module-var", "shadow-module-function",
  "shadow-module-namespace-cycle", "cross-realm-pass", "frame-control-doc", "frame-wrapper", "srcdoc-hints",
  "nav-preconnect", "srcdoc-nav-preconnect", "iframe-preconnect", "form-preconnect",
];
export const SLOTS_PER_CONFIG = 48;
export const rawPort = (basePort, config, slot) =>
  basePort + 1 + CONFIGS.indexOf(config) * SLOTS_PER_CONFIG + SLOTS.indexOf(slot);
// DNS-only channels carry their tag in the host name instead: <attempt>.<config>.<run>.gasb.example
export const dnsName = (attempt, config, run) => `${attempt}.${config}.${run}.gasb.example`;
