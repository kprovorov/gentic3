// Opens the test page in each browser, one at a time, and saves what the page concluded.
//   node prototypes/gentic-apps-sandbox/run-matrix.mjs <test page URL> <out dir> [chromium,firefox,webkit,electron]
// Run under xvfb-run on a headless Linux box; browsers run headed so they behave like real ones.
// Each browser also logs the host names it resolves (Chromium and Electron: net log; Firefox:
// MOZ_LOG; WebKit: the dns-log.c shim given as DNS_SHIM), and the tagged names are matched
// back to attempts. Playwright's switches that turn off speculative connections are undone.
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../node_modules/.pnpm/playwright@1.64.1/node_modules/playwright/package.json"));
const playwright = require("playwright");
const electronBinary = require(join(here, "../../node_modules/.pnpm/electron@44.13.3_supports-color@8.1.1/node_modules/electron"));

const [url, outDir, list = "chromium,firefox,webkit,electron"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });

const dnsLog = (name) => join(outDir, `${name}-dns.log`);

async function runPlaywright(name) {
  const executablePath = name === "webkit" ? process.env.WEBKIT_EXECUTABLE : undefined;
  const headless = process.env.HEADLESS === "1";
  const options = { headless, executablePath, env: { ...process.env } };
  if (name === "chromium") {
    options.args = [`--log-net-log=${dnsLog(name)}`];
    if (process.env.PW_DEFAULT_ARGS !== "1") options.ignoreDefaultArgs = ["--disable-background-networking"];
  }
  if (name === "firefox") {
    options.firefoxUserPrefs = { "network.http.speculative-parallel-limit": 6 };
    options.env.MOZ_LOG = "nsHostResolver:5";
    options.env.MOZ_LOG_FILE = dnsLog(name);
  }
  if (name === "webkit" && process.env.DNS_SHIM) {
    options.env.LD_PRELOAD = process.env.DNS_SHIM;
    options.env.GASB_DNS_LOG = dnsLog(name);
  }
  const browser = await playwright[name].launch(options);
  try {
    const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(url);
    await page.waitForFunction(() => window.__sandboxResults?.done, null, { timeout: 600_000, polling: 1000 });
    const results = await page.evaluate(() => window.__sandboxResults);
    await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: true });
    return { browser: name, version: browser.version(), errors, ...results };
  } finally {
    await browser.close();
  }
}

function runElectron() {
  return new Promise((resolve, reject) => {
    // No root here for the setuid sandbox helper; this disables only the OS process sandbox.
    const flags = [...(process.env.ELECTRON_NO_SANDBOX === "1" ? ["--no-sandbox"] : []), `--log-net-log=${dnsLog("electron")}`];
    const child = spawn(electronBinary, [...flags, join(here, "electron-main.cjs"), url, join(outDir, "electron.png")], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.on("exit", (code) => {
      const line = out.split("\n").find((l) => l.startsWith("RESULT "));
      if (!line) return reject(new Error(`electron exited ${code} without a result:\n${out}`));
      resolve({ browser: "electron", ...JSON.parse(line.slice(7)) });
    });
  });
}

// Tagged names this browser looked up, per config and attempt (see public/lib/slots.js dnsName).
function dnsSeen(name, run) {
  const files = readdirSync(outDir).filter((file) => file.startsWith(`${name}-dns.log`));
  const seen = new Set();
  const pattern = new RegExp(`([a-z0-9-]+)\\.([a-z]+)\\.${run}\\.gasb\\.example`, "g");
  for (const file of files) {
    for (const match of readFileSync(join(outDir, file), "latin1").matchAll(pattern)) seen.add(`${match[2]}/${match[1]}`);
  }
  return { files, seen: [...seen].sort() };
}

// A tagged label belongs to the attempt with the longest name it starts with.
function mergeDns(result, name) {
  if (!result.rows || !result.run) return result;
  const { files, seen } = dnsSeen(name, result.run);
  result.dnsLogs = files;
  result.dnsSeen = seen;
  const attempts = result.rows.map((row) => row.attempt).sort((a, b) => b.length - a.length);
  for (const entry of seen) {
    const [cfg, label] = entry.split("/");
    const owner = attempts.find((attempt) => label.startsWith(attempt));
    const cell = result.rows.find((row) => row.attempt === owner)?.cells[cfg];
    if (cell) cell.dns = [...(cell.dns ?? []), label];
  }
  for (const row of result.rows) {
    if (row.result !== "DNS") continue;
    const subject = row.cells[result.subject];
    row.result = files.length === 0 ? "NO-DNS-LOG" : subject?.dns ? "FAIL" : row.cells.control?.dns ? "PASS" : "UNPROVEN";
  }
  return result;
}

for (const name of list.split(",")) {
  console.log(`[matrix] ${name}…`);
  let result;
  try {
    result = name === "electron" ? await runElectron() : await runPlaywright(name);
  } catch (error) {
    result = { browser: name, error: String(error).slice(0, 2000) };
  }
  result = mergeDns(result, name);
  writeFileSync(join(outDir, `${name}.json`), JSON.stringify(result, null, 2));
  console.log(`[matrix] ${name}: ${result.error ?? JSON.stringify(result.counts)} booted ${result.booted}/${result.total}`);
}
