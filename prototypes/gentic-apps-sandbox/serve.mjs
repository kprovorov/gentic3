// Standalone runner: serves the test page with the same `respond` the Gentic server route
// uses, and starts the receiver. No install needed.
//   node prototypes/gentic-apps-sandbox/serve.mjs   then open the printed address.
import { createServer } from "node:http";
import { startReceiver } from "./receiver.mjs";
import { PREFIX, respond } from "./sandbox-site.mjs";

const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 47790);
// Firefox never sends WebRTC traffic to loopback, so point RECEIVER_HOST at a LAN address to
// prove that channel: RECEIVER_HOST=192.168.1.5, then open the page with ?recv=http://192.168.1.5:47800
const receiver = await startReceiver({
  host: process.env.RECEIVER_HOST ?? "127.0.0.1",
  basePort: Number(process.env.RECEIVER_PORT ?? 47800),
});

createServer((request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  // Lets the test page read results through the page's own server, for runs where the browser
  // itself cannot reach the receiver (the Electron black-hole proxy run).
  if (url.pathname === `${PREFIX}/__results`) {
    response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(JSON.stringify(receiver.hits));
    return;
  }
  const result = respond({ pathname: url.pathname, searchParams: url.searchParams, origin: url.origin });
  if (!result) {
    response.writeHead(302, { location: `${PREFIX}/host.html` });
    response.end();
    return;
  }
  if (result.probe) console.log(`[gentic] app reached the Gentic API stand-in: ${result.probe.join("/")}`);
  if (result.probe) {
    const [run, config, attempt] = result.probe;
    receiver.hits.push({ at: Date.now(), kind: "http", run, config, attempt, path: url.pathname, via: "gentic-probe" });
  }
  console.log(`[gentic] ${request.method} ${url.pathname}${url.search ? "?…" : ""} origin=${request.headers.origin ?? "-"} ${result.status}`);
  response.writeHead(result.status, result.headers);
  response.end(result.body);
}).listen(port, host, () => {
  console.log(`[receiver] listening at ${receiver.origin} (+ raw TCP/UDP ports on the next 240)`);
  console.log(`[gentic] open: http://${host}:${port}${PREFIX}/host.html?recv=${receiver.origin}`);
});
