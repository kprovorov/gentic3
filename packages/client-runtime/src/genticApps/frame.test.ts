import { describe, expect, it } from "vite-plus/test";

import { genticAppUpdate } from "./frame.ts";

describe("genticAppUpdate", () => {
  it("never replaces an app the user has touched until they ask", () => {
    const shown = { version: 1, reloadedAt: 0 };
    const next = { version: 2, reloadedAt: 0 };
    const update = (latest: typeof shown, touched: boolean) =>
      genticAppUpdate({ shown, latest, touched });
    expect(update(next, false)).toEqual({ load: true, offer: false });
    expect(update(next, true)).toEqual({ load: false, offer: true });
    // Asked for, but the offer stays in case the load fails.
    expect(update({ ...next, reloadedAt: 5 }, true)).toEqual({ load: true, offer: true });
    expect(update(shown, true)).toEqual({ load: false, offer: false });
  });
});
