import {
  GENTIC_APP_ERROR_MESSAGE,
  GENTIC_APP_READY_MESSAGE,
  GENTIC_APP_TOUCHED_MESSAGE,
} from "@gentic/shared/genticAppSandbox";

/** What a Gentic App may say to the page that shows it. App code is untrusted, so read it here. */
export type GenticAppMessage =
  /** It wants the theme and language, and renders once it has them. */
  | { readonly type: "ready" }
  /** The user clicked, tapped or typed in it for the first time since it loaded. */
  | { readonly type: "touched" }
  /** It failed to start or crashed. */
  | { readonly type: "error"; readonly message: string };

/** Only for a message whose source is the app's own frame. */
export function readGenticAppMessage(data: unknown): GenticAppMessage | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { type, message } = data as { type?: unknown; message?: unknown };
  if (type === GENTIC_APP_READY_MESSAGE) return { type: "ready" };
  if (type === GENTIC_APP_TOUCHED_MESSAGE) return { type: "touched" };
  if (type !== GENTIC_APP_ERROR_MESSAGE) return undefined;
  return { type: "error", message: typeof message === "string" ? message.slice(0, 2000) : "" };
}
