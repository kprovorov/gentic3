import { expect } from "e2e";

import { test, WEB } from "./gentic.ts";

test("An invalid host filter keeps the Issues page open", WEB, async ({ gentic, app, browser }) => {
  await gentic.project("demo");
  await gentic.open("/issues?host=true");

  await app.screenshot("issues-invalid-host");
  await expect(browser.locator("h1")).toHaveText("Issues");
});
