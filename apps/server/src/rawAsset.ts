// oxlint-disable-next-line effecttsgo/node-builtin-import -- Node runs the TypeScript sources directly, before the server runtime exists.
import * as NodeFS from "node:fs";

declare const __GENTIC_SERVER_ASSETS__: Record<string, string> | undefined;

// The CLI and single executable have no source tree. vp pack embeds the same files.
const assets =
  typeof __GENTIC_SERVER_ASSETS__ === "undefined" ? undefined : __GENTIC_SERVER_ASSETS__;

export function rawAsset(path: `${string}.raw.${"html" | "js" | "mjs" | "cjs"}`) {
  if (!assets) return NodeFS.readFileSync(new URL(path, import.meta.url), "utf8");
  const text = assets[path];
  if (text === undefined) throw new Error(`Missing bundled server asset: ${path}`);
  return text;
}

/** Bytes are embedded as base64, since the bundle holds text. */
export function rawAssetBytes(path: `${string}.raw.woff2`): Uint8Array {
  if (!assets) return NodeFS.readFileSync(new URL(path, import.meta.url));
  const base64 = assets[path];
  if (base64 === undefined) throw new Error(`Missing bundled server asset: ${path}`);
  return Buffer.from(base64, "base64");
}
