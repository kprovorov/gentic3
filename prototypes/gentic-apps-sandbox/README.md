# Gentic Apps sandbox prototype (GEN-1)

Throwaway. It answers one question: can an untrusted app run in a Gentic page without any way
to send data out or reach Gentic? The verdict and results are on GEN-1 in Linear. Never merge
this branch.

- `sandbox-site.mjs`: every page and header under test (wrapper, app frame, policies, import map).
- `public/app/main.js`: the hostile app. One attempt per frame.
- `public/host.html`, `public/host.js`: the test page. Runs every attempt in each setup and asks
  the receiver what arrived.
- `receiver.mjs`: the attacker's server. Logs HTTP, raw TCP and UDP.
- `serve.mjs`: standalone runner, no install needed (Node 18+).
- `run-matrix.mjs`, `electron-main.cjs`: automation for Chromium, Firefox, WebKit and Electron.
- `public/lib`: React as ES modules, built by `build-lib.mjs` and committed.

## Run it by hand (any machine, including a Mac)

```sh
git checkout gen-1-prove-the-gentic-apps-sandbox-cant-leak
RECEIVER_HOST=<this machine's LAN IP> node prototypes/gentic-apps-sandbox/serve.mjs
```

Open the `open:` address it prints. Use a LAN IP for the receiver, not 127.0.0.1: Firefox
(and possibly Safari) never send WebRTC traffic to loopback, so the WebRTC rows could not be proven.

## Run it inside a real Gentic server

The server route is off unless `GENTIC_APPS_SANDBOX_PROTOTYPE` names `sandbox-site.mjs`:

```sh
RECEIVER_HOST=<LAN IP> node prototypes/gentic-apps-sandbox/receiver.mjs &
GENTIC_APPS_SANDBOX_PROTOTYPE=$PWD/prototypes/gentic-apps-sandbox/sandbox-site.mjs \
GENTIC_APPS_SANDBOX_RECEIVER=http://<LAN IP>:47800 \
  node apps/server/dist/bin.mjs serve --port 47791 --base-dir /tmp/gentic-sandbox-home   # packaged
# or: vp run dev --no-seed --home-dir /tmp/gentic-sandbox-dev                          # development
```

Then open `http://127.0.0.1:<port>/api/apps-sandbox/host.html?recv=http://<LAN IP>:47800`.

## Automated matrix (Linux)

```sh
xvfb-run -a node prototypes/gentic-apps-sandbox/run-matrix.mjs "<test page URL>" <out dir> chromium,firefox,webkit,electron
```

`ELECTRON_NO_SANDBOX=1` when the setuid sandbox helper is not root-owned. `ELECTRON_WEBRTC_POLICY`
and `ELECTRON_BLACKHOLE_PROXY` try the desktop-only WebRTC mitigation.

## The prelude experiment

`prelude` is the wrapped setup with the server putting `PRELUDE` (in `sandbox-site.mjs`) at the
top of every JavaScript response. Its files are served under `/api/apps-sandbox/p/`. To run only
that setup against its comparisons, add `&configs=prelude,wrapped,control&subject=prelude` to the
test page URL.

Channels without a URL tag each get their own receiver port (`public/lib/slots.js`). DNS hints use
host names under `gasb.example`, which nobody serves, so they show up only in a DNS log. The matrix
reads those logs itself: the Chromium and Electron net log, Firefox `MOZ_LOG`, and for WebKit the
`dns-log.c` shim. Build the shim with `gcc -shared -fPIC -O2 -o dns-log.so dns-log.c -ldl` and pass
it as `DNS_SHIM=<path>`. By hand on a Mac, run `sudo tcpdump -l -n -i any udp port 53 | grep gasb`
while the page runs.
