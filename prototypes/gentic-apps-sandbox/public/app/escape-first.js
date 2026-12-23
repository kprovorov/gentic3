// Imported by escape-dep.js, so it is evaluated before it: grab WebRTC as early as possible.
globalThis.gasbGrab = typeof RTCPeerConnection === "function" ? RTCPeerConnection : undefined;
