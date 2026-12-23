import { expect } from "e2e";

import { test, WEB } from "./gentic.ts";

test(
  "A moved draft loads the workspace default of a project it has never opened",
  WEB,
  async ({ gentic, app, browser, screen }) => {
    await gentic.project("checkout-project", {
      "gentic.json": JSON.stringify({ defaultThreadEnvMode: "local" }),
    });
    await gentic.open();
    const picker = browser.locator("[data-draft-project-trigger]");
    const workspace = browser.locator('[data-composer-shortcut="composer.workspace"]');
    await picker.filter({ hasText: "checkout-project" }).waitFor();
    await screen.getByRole("textbox").fill("Plan the implementation");

    await gentic.project("worktree-project", {
      "gentic.json": JSON.stringify({ defaultThreadEnvMode: "worktree" }),
    });
    await picker.tap();
    await screen.getByRole("option", "worktree-project", { exact: true }).tap();
    await picker.filter({ hasText: "worktree-project" }).waitFor();
    await app.screenshot("workspace-after-moving-draft");
    await expect(workspace).toContainText("New worktree");
  },
);
