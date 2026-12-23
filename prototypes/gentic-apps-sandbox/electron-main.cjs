// Electron runner with the same web preferences Gentic's desktop window uses for the UI:
// context isolation, renderer sandbox, no Node integration.
const { app, BrowserWindow } = require("electron");

const [url, screenshotPath] = process.argv.slice(-2);

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: 1200,
    height: 1000,
    show: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // Popups would open new native windows; keep them, so a popup that leaks still leaks.
  window.webContents.setWindowOpenHandler(() => ({ action: "allow" }));
  // Desktop-only WebRTC mitigation under test, e.g. ELECTRON_WEBRTC_POLICY=disable_non_proxied_udp.
  if (process.env.ELECTRON_WEBRTC_POLICY) {
    window.webContents.setWebRTCIPHandlingPolicy(process.env.ELECTRON_WEBRTC_POLICY);
  }
  // With ELECTRON_BLACKHOLE_PROXY=<gentic host:port>, everything but the Gentic server goes to a
  // proxy that does not exist, so "proxied" WebRTC TCP has nowhere to go.
  if (process.env.ELECTRON_BLACKHOLE_PROXY) {
    await window.webContents.session.setProxy({
      proxyRules: "http://127.0.0.1:9",
      proxyBypassRules: process.env.ELECTRON_BLACKHOLE_PROXY,
    });
  }
  await window.loadURL(url);
  const started = Date.now();
  while (Date.now() - started < 600_000) {
    const done = await window.webContents.executeJavaScript("window.__sandboxResults?.done === true");
    if (done) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const results = await window.webContents.executeJavaScript("window.__sandboxResults");
  const image = await window.webContents.capturePage();
  require("node:fs").writeFileSync(screenshotPath, image.toPNG());
  process.stdout.write(`RESULT ${JSON.stringify({ version: process.versions.electron, chrome: process.versions.chrome, ...results })}\n`);
  // quit, not exit, so the net log (--log-net-log) is finished on the way out.
  app.quit();
});
