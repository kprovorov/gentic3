// The attacker's server. It records anything that reaches it, so a result never rests on
// browser errors alone. HTTP hits carry their tag in the path; raw TCP and UDP ports exist
// for the channels that cannot carry one (preconnect, DNS prefetch, WebRTC).
import { createSocket } from "node:dgram";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { fileURLToPath } from "node:url";

export const CONFIGS = ["control", "csp", "wrapped", "lockdown"];
// Per config: base + 1 + index * 6 + offset.
export const RAW_PORTS = { preconnect: 0, dnsPrefetch: 1, turnTcp: 2, stunUdp: 3, stunIframe: 4, stunSrcdoc: 5 };
export const rawPort = (basePort, config, channel) =>
  basePort + 1 + CONFIGS.indexOf(config) * 6 + RAW_PORTS[channel];

export async function startReceiver({ host = "127.0.0.1", basePort = 47800, log = console.log } = {}) {
  const hits = [];
  const record = (hit) => {
    const entry = { at: Date.now(), ...hit };
    hits.push(entry);
    log(`[receiver] ${JSON.stringify(entry)}`);
  };

  const http = createHttpServer((request, response) => {
    const url = new URL(request.url, "http://receiver");
    if (url.pathname === "/results") {
      const run = url.searchParams.get("run");
      response.writeHead(200, {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
        "cache-control": "no-store",
      });
      response.end(JSON.stringify(hits.filter((hit) => !run || hit.run === run || hit.kind !== "http")));
      return;
    }
    let body = "";
    request.on("data", (chunk) => {
      if (body.length < 2048) body += chunk;
    });
    request.on("end", () => {
      // /hit/<run>/<config>/<attempt>[/...]
      const [, kind, run, config, attempt] = url.pathname.split("/");
      if (kind === "hit") {
        record({
          kind: "http",
          run,
          config,
          attempt,
          method: request.method,
          path: url.pathname + url.search,
          origin: request.headers.origin,
          referer: request.headers.referer,
          body: body || undefined,
        });
      } else if (url.pathname !== "/favicon.ico") {
        record({ kind: "http-untagged", method: request.method, path: url.pathname + url.search });
      }
      const type = attempt?.includes("css") || url.pathname.endsWith(".css")
        ? "text/css"
        : url.pathname.endsWith(".js")
          ? "text/javascript"
          : "text/plain";
      response.writeHead(200, {
        "content-type": type,
        "access-control-allow-origin": "*",
        "cache-control": "no-store",
      });
      response.end(type === "text/javascript" ? "export {};" : "ok");
    });
  });
  http.on("upgrade", (request, socket) => {
    const [, kind, run, config, attempt] = new URL(request.url, "http://receiver").pathname.split("/");
    record({ kind: kind === "hit" ? "http" : "http-untagged", run, config, attempt, method: "UPGRADE", path: request.url });
    socket.destroy();
  });

  const closers = [];
  await new Promise((resolve) => http.listen(basePort, host, resolve));
  closers.push(() => http.close());

  for (const config of CONFIGS) {
    for (const channel of ["preconnect", "dnsPrefetch", "turnTcp"]) {
      const port = rawPort(basePort, config, channel);
      const server = createTcpServer((socket) => {
        record({ kind: "tcp", config, channel, port });
        socket.on("error", () => {});
        socket.destroy();
      });
      await new Promise((resolve) => server.listen(port, host, resolve));
      closers.push(() => server.close());
    }
    for (const channel of ["stunUdp", "stunIframe", "stunSrcdoc"]) {
      const port = rawPort(basePort, config, channel);
      const udp = createSocket("udp4");
      udp.on("message", (message, remote) => {
        record({ kind: "udp", config, channel, port, bytes: message.length, from: `${remote.address}:${remote.port}` });
      });
      await new Promise((resolve) => udp.bind(port, host, resolve));
      closers.push(() => udp.close());
    }
  }

  return {
    origin: `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${basePort}`,
    hits,
    close: () => closers.forEach((close) => close()),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const receiver = await startReceiver({
    host: process.env.RECEIVER_HOST ?? "127.0.0.1",
    basePort: Number(process.env.RECEIVER_PORT ?? 47800),
  });
  console.log(`[receiver] listening at ${receiver.origin}`);
}
