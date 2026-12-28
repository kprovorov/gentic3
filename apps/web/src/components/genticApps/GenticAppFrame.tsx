import { readGenticAppMessage } from "@gentic/client-runtime/gentic-app-messages";
import {
  GENTIC_APP_SANDBOX,
  type GenticAppContext,
  genticAppContextMessage,
} from "@gentic/shared/genticAppSandbox";
import { T, useLocale } from "gt-react";
import { RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { DEFAULT_CODE_FONT_STACK, DEFAULT_SANS_FONT_STACK } from "~/appearanceFonts";
import { useHtmlRenderTheme } from "~/hooks/useHtmlRenderTheme";
import { useClientSettings } from "~/hooks/useSettings";
import { Button } from "../ui/button";

// The server serves apps the font these name first where the system has none better.
const APP_FONTS = { sans: DEFAULT_SANS_FONT_STACK, mono: DEFAULT_CODE_FONT_STACK };

function useGenticAppContext(): GenticAppContext {
  const locale = useLocale();
  const fontSize = useClientSettings((settings) => settings.fontSizeInterface);
  const theme = useHtmlRenderTheme(APP_FONTS);
  return {
    locale,
    theme: { ...theme, variables: { ...theme.variables, "--font-size-root": `${fontSize}px` } },
  };
}

/** The app's own frame, inside the wrapper page. Reading a cross-origin index with no frame throws. */
const appWindow = (frame: HTMLIFrameElement | null) => {
  const wrapper = frame?.contentWindow;
  return wrapper && wrapper.length > 0 ? wrapper[0] : undefined;
};

// An opaque origin cannot be named, but the wrapper lets only the app's own pages load there.
const postContext = (frame: HTMLIFrameElement | null, context: GenticAppContext) =>
  appWindow(frame)?.postMessage(genticAppContextMessage(context), "*");

/**
 * Runs a Gentic App. The frame loads a Gentic-owned wrapper page that holds the app in its own
 * opaque-origin frame; see docs/internals/19_gentic-apps.md. Only that inner frame may report a
 * failure or that the user touched it.
 */
export function GenticAppFrame(props: {
  readonly src: string;
  readonly title: string;
  readonly onReload: () => void;
  /** The user clicked or typed in the app for the first time since it loaded. */
  readonly onTouched: () => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [failure, setFailure] = useState<string>();

  const context = useGenticAppContext();
  const onMessage = useEffectEvent((event: MessageEvent<unknown>) => {
    const app = appWindow(frameRef.current);
    if (app === undefined || event.source !== app) return;
    const message = readGenticAppMessage(event.data);
    if (message?.type === "ready") postContext(frameRef.current, context);
    if (message?.type === "touched") props.onTouched();
    if (message?.type === "error") setFailure((current) => current ?? message.message);
  });
  // oxlint-disable-next-line gentic/no-unreasoned-state-sync -- listens for the app frame's messages and stops on cleanup
  useEffect(() => {
    const listener = (event: MessageEvent<unknown>) => onMessage(event);
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, []);

  // oxlint-disable-next-line gentic/no-unreasoned-state-sync -- tells the running app, in its own frame, about a new theme or language
  useEffect(() => postContext(frameRef.current, context), [context]);

  return (
    <div className="relative min-h-0 flex-1 bg-background">
      <iframe
        ref={frameRef}
        src={props.src}
        title={props.title}
        sandbox={GENTIC_APP_SANDBOX}
        referrerPolicy="no-referrer"
        allow=""
        style={{ colorScheme: context.theme.appearance }}
        className="block size-full border-0"
      />
      {failure === undefined ? null : (
        <div
          role="alert"
          className="absolute inset-0 flex items-center justify-center bg-background/95 p-6"
        >
          <div className="flex max-w-md flex-col items-center gap-3 text-center">
            <TriangleAlertIcon aria-hidden className="size-6 text-warning" />
            <p className="font-medium">
              <T>This app stopped working.</T>
            </p>
            {failure === "" ? null : (
              <pre className="max-h-40 w-full overflow-auto rounded-md bg-muted px-3 py-2 text-left font-mono text-xs whitespace-pre-wrap text-muted-foreground">
                {failure}
              </pre>
            )}
            <p className="text-muted-foreground text-sm">
              <T>Ask the agent that made it to fix it, then reload.</T>
            </p>
            <Button variant="outline" size="sm" onClick={props.onReload}>
              <RotateCwIcon aria-hidden />
              <T>Reload</T>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
