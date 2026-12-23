// Opens the test page in each browser, one at a time, and saves what the page concluded.
//   node prototypes/gentic-apps-sandbox/run-matrix.mjs <test page URL> <out dir> [chromium,firefox,webkit,electron]
// Run under xvfb-run on a headless Linux box; browsers run headed so they behave like real ones.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../node_modules/.pnpm/playwright@1.64.1/node_modules/playwright/package.json"));
const playwright = require("playwright");
const electronBinary = require(join(here, "../../node_modules/.pnpm/electron@44.13.3_supports-color@8.1.1/node_modules/electron"));

const [url, outDir, list = "chromium,firefox,webkit,electron"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });

async function runPlaywright(name) {
  const executablePath = name === "webkit" ? process.env.WEBKIT_EXECUTABLE : undefined;
  const headless = process.env.HEADLESS === "1";
  const browser = await playwright[name].launch({ headless, executablePath });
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
    const flags = process.env.ELECTRON_NO_SANDBOX === "1" ? ["--no-sandbox"] : [];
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

for (const name of list.split(",")) {
  console.log(`[matrix] ${name}…`);
  let result;
  try {
    result = name === "electron" ? await runElectron() : await runPlaywright(name);
  } catch (error) {
    result = { browser: name, error: String(error).slice(0, 2000) };
  }
  writeFileSync(join(outDir, `${name}.json`), JSON.stringify(result, null, 2));
  console.log(`[matrix] ${name}: ${result.error ?? JSON.stringify(result.counts)} booted ${result.booted}/${result.total}`);
}
