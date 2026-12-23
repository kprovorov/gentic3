import { expect } from "e2e";

import { test, WEB } from "./gentic.ts";

test(
  "A seeded thread opens by its link and shows its history",
  WEB,
  async ({ gentic, app, screen }) => {
    const project = await gentic.project("demo");
    const thread = await gentic.thread({
      project,
      title: "Earlier work",
      messages: ["first", "second"],
    });
    await gentic.open(thread);

    await expect(screen.getByText("second fixture turn complete", { exact: false })).toBeVisible();
    await app.screenshot("thread");
  },
);
