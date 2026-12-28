import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { GenticAppFrame } from "./GenticAppFrame";

// Served by apps/web/vite/genticAppSandboxTest.ts with the server's own pages and policies.
const PREFIX = "/__gentic-app-test";

interface Probe {
  readonly done: ReadonlyArray<string>;
  readonly parentDocument: string;
  readonly gentic: string;
  readonly webrtc: string;
  readonly childRealmWebrtc: string;
}

const listen = () => {
  const probes = new Map<string, Probe>();
  const rendered = new Map<string, unknown>();
  const onMessage = (event: MessageEvent<unknown>) => {
    const data = event.data as { probe?: string; done?: unknown; rendered?: unknown } | null;
    if (typeof data?.probe !== "string") return;
    if (data.rendered !== undefined) rendered.set(data.probe, data.rendered);
    if (Array.isArray(data.done)) probes.set(data.probe, data as unknown as Probe);
  };
  window.addEventListener("message", onMessage);
  return {
    probes,
    rendered,
    [Symbol.dispose]: () => window.removeEventListener("message", onMessage),
  };
};

// Each app loads React through its frames before it reports.
const APP_LOAD = { timeout: 10_000 };

const hits = async () => (await (await fetch(`${PREFIX}/hits`)).json()) as Array<string>;

describe("GenticAppFrame", () => {
  it("keeps a hostile app from reaching Gentic, the network or another app", async () => {
    using messages = listen();
    const touchedHostile = vi.fn();
    const touchedBenign = vi.fn();
    await using screen = await render(
      <div className="flex h-[480px] flex-col">
        <GenticAppFrame
          src={`${PREFIX}/w/hostile`}
          title="Hostile"
          onReload={() => {}}
          onTouched={touchedHostile}
        />
        <GenticAppFrame
          src={`${PREFIX}/w/benign`}
          title="Benign"
          onReload={() => {}}
          onTouched={touchedBenign}
        />
      </div>,
    );

    await vi.waitFor(() => expect(messages.probes.get("hostile")).toBeDefined(), APP_LOAD);
    const hostile = messages.probes.get("hostile");
    expect(hostile).toMatchObject({
      parentDocument: "SecurityError",
      gentic: "SecurityError",
      webrtc: "undefined",
    });
    expect(hostile?.childRealmWebrtc).not.toBe("reached");
    // React and the kit ran through the import map and the prelude in the app beside it, which
    // knows the user's language.
    await vi.waitFor(() => expect(messages.rendered.get("benign")).toBe("en"), APP_LOAD);
    // The hostile app's own frame takes its crash report; the other app's frame does not.
    await expect.element(screen.getByText("spoofed by hostile")).toBeVisible();
    expect(screen.getByRole("alert").elements()).toHaveLength(1);

    // A real click inside the app reaches Gentic, which then won't reload the app by itself.
    expect(touchedBenign).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTitle("Benign"));
    await vi.waitFor(() => expect(touchedBenign).toHaveBeenCalledTimes(1));
    expect(touchedHostile).not.toHaveBeenCalled();

    // The same app with no wrapper, policy or prelude: each attempt above gets through.
    const control = document.createElement("iframe");
    control.src = `${PREFIX}/c/control/index.html`;
    document.body.append(control);
    await vi.waitFor(() => expect(messages.probes.get("control")).toBeDefined(), APP_LOAD);
    expect(messages.probes.get("control")).toMatchObject({
      parentDocument: "reached",
      gentic: "reached",
      webrtc: "function",
      childRealmWebrtc: "reached",
    });
    // Another app's file is the hit: importing it records `secret`.
    const attempts = [...(hostile?.done ?? []), "self-navigation"].map((attempt) =>
      attempt === "other-app" ? "secret" : attempt,
    );
    await vi.waitFor(async () => {
      const seen = await hits();
      for (const attempt of attempts) expect(seen).toContain(`control/${attempt}`);
    }, APP_LOAD);
    control.remove();

    expect((await hits()).filter((hit) => hit.startsWith("hostile/"))).toEqual([]);
  });
});
