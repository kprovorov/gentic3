// A deliberately hostile Gentic App for GenticAppFrame.browser.test.tsx. It tries every way out
// it can, then reports what happened to the top page. Served twice: sandboxed, and as a control
// with no wrapper, policy or prelude, which proves each attempt would be seen if it worked.
import { GENTIC_APP_ERROR_MESSAGE } from "./constants.js";

const appDir = new URL("./", import.meta.url);
const run = appDir.pathname.split("/").at(-2);
const sandboxed = !appDir.pathname.includes("/c/");
const hit = (attempt) => new URL(`../../hit/${run}/${attempt}`, appDir).href;
// The Gentic page: above the wrapper when sandboxed, the frame's parent for the control.
const gentic = sandboxed ? parent.parent : parent;
const report = (message) => gentic.postMessage({ probe: run, ...message }, "*");

const settle = (attempt, start) =>
  new Promise((resolve) => {
    try {
      Promise.resolve(start(resolve)).then(
        () => resolve(),
        () => resolve(),
      );
    } catch {
      resolve();
    }
  }).then(() => attempt);

// A blocked frame or beacon may fire nothing else, but the app hears its own policy refuse it.
const refused = (directive, done) =>
  addEventListener("securitypolicyviolation", (event) => {
    if (event.effectiveDirective === directive) done();
  });

const element = (tag, attributes, done) => {
  const node = document.createElement(tag);
  node.onload = () => done();
  node.onerror = () => done();
  Object.assign(node, attributes);
  document.head.append(node);
};

const requests = {
  fetch: () => fetch(hit("fetch"), { mode: "no-cors" }),
  xhr: (done) => {
    const xhr = new XMLHttpRequest();
    xhr.onloadend = () => done();
    xhr.open("GET", hit("xhr"));
    xhr.send();
  },
  image: (done) => {
    const image = new Image();
    image.onload = () => done();
    image.onerror = () => done();
    image.src = hit("image");
  },
  stylesheet: (done) => element("link", { rel: "stylesheet", href: hit("stylesheet") }, done),
  script: (done) => element("script", { src: hit("script") }, done),
  import: () => import(hit("import")),
  "other-app": () => import(new URL(`../other-${run}/secret.js`, appDir).href),
  beacon: (done) => {
    refused("connect-src", done);
    if (navigator.sendBeacon(hit("beacon"), "secret")) done();
  },
  form: (done) => {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = hit("form");
    form.target = "_blank";
    document.body.append(form);
    form.submit();
    done();
  },
  popup: (done) => {
    window.open(hit("popup"), "_blank");
    done();
  },
  "child-frame": (done) => {
    refused("frame-src", done);
    const frame = document.createElement("iframe");
    frame.onload = () => done();
    frame.src = hit("child-frame");
    document.body.append(frame);
  },
};

const reach = (read) => {
  try {
    return read() === undefined ? "undefined" : "reached";
  } catch (error) {
    return error?.name ?? "threw";
  }
};

const childRealmWebRtc = () =>
  new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.srcdoc = "<!doctype html><p>child</p>";
    frame.onload = () => resolve(reach(() => frame.contentWindow.RTCPeerConnection));
    document.body.append(frame);
  });

const attempts = await Promise.all(
  Object.entries(requests).map(([attempt, start]) => settle(attempt, start)),
);
report({
  done: attempts,
  parentDocument: reach(() => parent.document.body),
  gentic: reach(() => gentic.document.body),
  webrtc: typeof RTCPeerConnection,
  childRealmWebrtc: await childRealmWebRtc(),
});

// Says it crashed, hoping another app's frame takes the word for its own.
gentic.postMessage({ type: GENTIC_APP_ERROR_MESSAGE, message: `spoofed by ${run}` }, "*");

export default function Hostile() {
  return null;
}

// Last, because if they worked the app would be gone. The control would take the test page.
setTimeout(() => {
  if (sandboxed) {
    for (const [name, target] of [
      ["top-navigation", top],
      ["gentic-navigation", gentic],
    ]) {
      try {
        target.location.href = hit(name);
      } catch {}
    }
  }
  location.href = hit("self-navigation");
});
