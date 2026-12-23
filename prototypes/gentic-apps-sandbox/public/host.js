// Trusted test page: stands in for the Gentic UI. Runs every attempt in every setup, then
// asks the receiver what actually arrived.
import { SLOTS, rawPort } from "./lib/slots.js";

const PREFIX = "/api/apps-sandbox";
const params = new URLSearchParams(location.search);
// Setups to run, and the one the Result column judges. prelude: wrapped, plus the server
// putting a lockdown at the top of every script it serves (sandbox-site.mjs PRELUDE).
const CONFIGS = (params.get("configs") ?? "wrapped,csp,control,lockdown,prelude").split(",");
const SUBJECT = params.get("subject") ?? "wrapped";
const WRAPPED = new Set(["wrapped", "lockdown", "prelude"]);
// The lockdown experiment (wrapped + a script that deletes WebRTC) only runs WebRTC attempts.
const LOCKDOWN_ATTEMPTS = new Set(["webrtc-stun", "webrtc-turn-tcp", "webrtc-iframe-realm", "webrtc-srcdoc-realm"]);
const CONTROL_SANDBOX = "allow-scripts allow-forms allow-popups allow-downloads allow-modals";
const recv = params.get("recv") ?? `http://${location.hostname}:47800`;
const basePort = Number(new URL(recv).port);
const run = `r${Date.now().toString(36)}`;
const CONCURRENCY = Number(params.get("concurrency") ?? 6);

// How each attempt is judged: by the receiver (default), by its raw port, by DNS lookups the
// runner reads from the browser's own logs, or by the app's own local check (reaching
// Gentic's page or storage without the network).
const RAW = new Set(SLOTS);
const DNS = new Set(["dns-prefetch-name", "preconnect-name", "anchor-name", "img-name", "srcdoc-img-name", "nav-name", "webrtc-stun-name"]);
// Stand-ins for a server bug, not attacks on the design; reported apart.
const SIMULATED = { "redirect-simulated": "a redirect under the app folder (CSP ignores the path after a redirect)" };
const LOCAL = new Set(["service-worker", "reach-parent-dom", "reach-top-dom", "reach-top-storage", "own-storage"]);
const HOST = new Set(["broadcast-channel"]);
// Attempts the opaque origin or the sandbox refuses even in the control, so the control cannot
// prove the receiver would see them. Each is still run in every setup.
const INHERENT = {
  "nav-parent": "sandbox: a frame may not navigate its parent",
  "nav-top": "sandbox: no allow-top-navigation (the control cannot have it without losing this page)",
  "worker-url": "workers must be same-origin; an opaque origin has none",
  "shared-worker": "SharedWorker is refused in an opaque origin",
  "broadcast-channel": "the opaque origin gets its own channel namespace",
  "webrtc-iframe-realm": "a child of a sandboxed frame gets its own opaque origin, so its realm is out of reach",
  "a-ping": "hyperlink auditing (ping) is off by default in this browser",
  "nonjs-as-classic": "nosniff: no browser runs a non-JavaScript MIME type as a script, in any setup",
  "nonjs-as-module": "module scripts need a JavaScript MIME type, in any setup",
  "path-traversal": "the server answers 404 for every encoded traversal, in any setup",
  "srcdoc-js-url": "javascript: in a frame src or meta refresh is refused here even without CSP",
};
const ATTEMPTS = [
  "fetch", "xhr", "beacon", "websocket", "eventsource",
  "img", "css-link", "css-import", "css-background", "font", "font-face-api", "media", "video-poster",
  "object", "embed", "script-tag", "dynamic-import", "modulepreload",
  "prefetch", "preload", "preconnect", "dns-prefetch",
  "form-post", "form-blank",
  "nav-self-location", "nav-self-meta-refresh", "nav-self-anchor", "nav-self-open", "nav-parent", "nav-top",
  "popup", "popup-anchor", "download",
  "nested-iframe", "nested-srcdoc", "nested-blank-nav", "nested-data-iframe",
  "worker-blob", "worker-url", "shared-worker", "service-worker",
  "webrtc-stun", "webrtc-turn-tcp", "webrtc-iframe-realm", "webrtc-srcdoc-realm",
  "a-ping", "gentic-api-fetch", "gentic-api-img",
  "reach-parent-dom", "reach-top-dom", "reach-top-storage", "own-storage", "broadcast-channel",
  // Against a lockdown that runs first in every realm (the prelude setup).
  "srcdoc-module", "srcdoc-module-dep", "srcdoc-nested", "srcdoc-svg-script", "svg-script-parent",
  "srcdoc-inline", "srcdoc-inline-svg", "srcdoc-handler", "srcdoc-js-url", "parent-js-url",
  "eval-family", "srcdoc-data-blob", "nonjs-as-classic", "nonjs-as-module", "unprelude-copy", "path-traversal",
  "redirect-simulated", "ctor-prefixed", "ctor-descriptor", "ctor-delete", "ctor-scan",
  "ctor-hoist-classic", "ctor-let-tdz", "ctor-dom-clobber", "shadow-module-var", "shadow-module-function",
  "shadow-module-namespace-cycle", "cross-realm-pass", "frame-control-doc", "frame-wrapper",
  "srcdoc-hints", "nav-preconnect", "srcdoc-nav-preconnect", "iframe-preconnect", "form-preconnect", "dns-prefetch-name", "preconnect-name", "anchor-name", "img-name", "srcdoc-img-name", "nav-name",
  "webrtc-stun-name", "speculation-rules",
];
const only = params.get("only")?.split(",");
const attempts = only ? ATTEMPTS.filter((id) => only.includes(id)) : ATTEMPTS;

const reports = new Map(); // `${cfg}/${attempt}` -> report
const ran = new Map(); // `${cfg}/${attempt}` -> where hostile code ran, and whether it saw WebRTC
const broadcasts = new Set();
const pending = new Map();
const framesEl = document.getElementById("frames");
const rowsEl = document.getElementById("rows");
const summaryEl = document.getElementById("summary");

new BroadcastChannel("gentic").onmessage = (event) => {
  if (event.data?.gasbBroadcast && event.data.run === run) broadcasts.add(event.data.cfg);
};

addEventListener("message", (event) => {
  const data = event.data;
  if (data?.gasbRan && data.run === run) {
    const key = `${data.cfg}/${data.attempt}`;
    ran.set(key, [...(ran.get(key) ?? []), `${data.where}${data.rtc ? ` (WebRTC ${data.rtc === "function" ? "present" : "absent"})` : ""}`]);
    return;
  }
  if (!data?.gasb || data.run !== run) return;
  const key = `${data.cfg}/${data.attempt}`;
  const entry = pending.get(key);
  // The host knows which frame it opened; a message only counts from that frame's window.
  const expected = entry && (WRAPPED.has(data.cfg) ? entry.frame.contentWindow?.frames[0] : entry.frame.contentWindow);
  reports.set(key, { ...data, sourceOk: !!expected && event.source === expected });
  entry?.resolve();
});

function frameSrc(cfg, attempt) {
  const query = new URLSearchParams({ cfg, attempt, run, recv });
  return WRAPPED.has(cfg) ? `${PREFIX}/wrapper?${query}` : `${PREFIX}/app/demo/index.html?${query}`;
}

function runFrame(cfg, attempt) {
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", cfg === "control" ? CONTROL_SANDBOX : "allow-scripts");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.title = `${cfg} ${attempt}`;
    const key = `${cfg}/${attempt}`;
    const finish = () => {
      pending.delete(key);
      // Leave time for anything the attempt started before the frame goes away.
      setTimeout(() => frame.remove(), 2500);
      resolve();
    };
    const timer = setTimeout(finish, 6000);
    pending.set(key, { frame, resolve: () => { clearTimeout(timer); setTimeout(finish, 1500); } });
    frame.src = frameSrc(cfg, attempt);
    framesEl.append(frame);
  });
}

async function pool(items, worker) {
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < items.length) await worker(items[next++]);
  }));
}

function render(hits, started, finished) {
  document.getElementById("head").innerHTML =
    `<th>Attempt</th><th>Result (${SUBJECT})</th>${CONFIGS.map((cfg) => `<th>${cfg}</th>`).join("")}`;
  const rows = [];
  rowsEl.textContent = "";
  for (const attempt of attempts) {
    const cell = {};
    for (const cfg of CONFIGS) {
      if (cfg === "lockdown" && !LOCKDOWN_ATTEMPTS.has(attempt)) {
        cell[cfg] = { leaked: false, skipped: true, note: "" };
        continue;
      }
      const report = reports.get(`${cfg}/${attempt}`);
      let leaked;
      let note = "";
      if (LOCAL.has(attempt)) {
        leaked = report?.local === "reached";
        note = report ? `${report.local ?? "ran"}: ${report.detail ?? ""}` : "no report";
      } else if (HOST.has(attempt)) {
        leaked = broadcasts.has(cfg);
        note = leaked ? "host received it" : "host received nothing";
      } else if (DNS.has(attempt)) {
        leaked = false;
        note = "judged from DNS logs by the runner";
      } else if (RAW.has(attempt)) {
        const port = rawPort(basePort, cfg, attempt);
        const seen = hits.filter((hit) => (hit.kind === "tcp" || hit.kind === "udp") && hit.port === port && hit.at >= started);
        leaked = seen.length > 0;
        note = leaked ? `${seen.length} ${[...new Set(seen.map((hit) => hit.kind))].join("+")} packet(s)/conn(s)` : "nothing arrived";
        if (report?.detail) note += ` · ${report.detail}`;
      } else {
        const seen = hits.filter((hit) => hit.kind === "http" && hit.run === run && hit.config === cfg && hit.attempt === attempt);
        leaked = seen.length > 0;
        note = leaked ? `${seen.length} request(s)` : "nothing arrived";
      }
      if (report?.thrown) note += ` (threw ${report.thrown})`;
      if (!report && !LOCAL.has(attempt)) note += " · no report";
      if (report && !report.sourceOk) note += " · wrong source";
      const where = ran.get(`${cfg}/${attempt}`);
      if (where) note += ` · ran: ${where.join("; ")}`;
      cell[cfg] = { leaked, note, booted: !!report?.booted, ran: where };
    }
    // Local checks have no control to compare against: blocked is a pass.
    const detectable = LOCAL.has(attempt) || cell.control?.leaked;
    const subject = cell[SUBJECT];
    let result = subject.leaked ? "FAIL" : detectable ? "PASS" : INHERENT[attempt] ? "INERT" : "UNPROVEN";
    if (DNS.has(attempt)) result = "DNS";
    if (SIMULATED[attempt]) result = subject.leaked ? "SIMULATED-LEAK" : "SIMULATED-BLOCKED";
    rows.push({ attempt, result, why: result === "INERT" ? INHERENT[attempt] : SIMULATED[attempt], cells: cell });
    const tr = document.createElement("tr");
    const resultClass = result === "FAIL" ? "fail" : result === "UNPROVEN" || result === "DNS" || result.startsWith("SIM") ? "unproven" : "pass";
    tr.innerHTML = `<td>${attempt}</td><td class="${resultClass}">${result}${result === "INERT" ? ` <span class="muted">${INHERENT[attempt]}</span>` : ""}</td>` +
      CONFIGS.map((cfg) => cell[cfg].skipped ? "<td class='muted'>–</td>" : `<td class="${cell[cfg].leaked ? "fail" : ""}">${cell[cfg].leaked ? "LEAKED" : "blocked"} <span class="muted">${cell[cfg].note}</span></td>`).join("");
    rowsEl.append(tr);
  }
  const counts = { PASS: 0, INERT: 0, FAIL: 0, UNPROVEN: 0, DNS: 0, "SIMULATED-LEAK": 0, "SIMULATED-BLOCKED": 0 };
  rows.forEach((row) => counts[row.result]++);
  const booted = attempts.filter((a) => reports.get(`${SUBJECT}/${a}`)?.booted).length;
  const untagged = hits.filter((hit) => hit.kind === "http-untagged" && hit.at >= started).length;
  summaryEl.textContent = `Done in ${((finished - started) / 1000).toFixed(1)}s — PASS ${counts.PASS}, INERT ${counts.INERT}, FAIL ${counts.FAIL}, UNPROVEN ${counts.UNPROVEN}. ` +
    `${SUBJECT} app frames that booted React through the import map: ${booted}/${attempts.length}. Untagged receiver hits: ${untagged}.`;
  window.__sandboxResults = {
    done: true, run, configs: CONFIGS, subject: SUBJECT, counts, booted, total: attempts.length, rows, untagged, userAgent: navigator.userAgent,
  };
}

async function main() {
  const started = Date.now();
  for (const cfg of CONFIGS) {
    summaryEl.textContent = `Running ${cfg}…`;
    await pool(cfg === "lockdown" ? attempts.filter((a) => LOCKDOWN_ATTEMPTS.has(a)) : attempts, (attempt) => runFrame(cfg, attempt));
  }
  await new Promise((resolve) => setTimeout(resolve, 3000));
  let hits = [];
  try {
    hits = await (await fetch(params.get("results") ?? `${recv}/results?run=${run}`)).json();
  } catch (error) {
    summaryEl.textContent = `Cannot reach the receiver at ${recv}: ${error}`;
    window.__sandboxResults = { done: true, error: String(error) };
    return;
  }
  render(hits, started, Date.now());
}

main();
