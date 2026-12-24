import { GENTIC_APP_ERROR_MESSAGE, GENTIC_APP_SANDBOX } from "@gentic/shared/genticAppSandbox";
import { T } from "gt-react";
import { RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../ui/button";

/**
 * Runs a Gentic App. The frame loads a Gentic-owned wrapper page that holds the app in its own
 * opaque-origin frame; see docs/internals/19_gentic-apps.md. Only that inner frame may report a
 * failure.
 */
export function GenticAppFrame(props: {
  readonly src: string;
  readonly title: string;
  readonly onReload: () => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [failure, setFailure] = useState<string>();

  // oxlint-disable-next-line gentic/no-unreasoned-state-sync -- listens for the app frame's failure messages and stops on cleanup
  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>) => {
      const app = frameRef.current?.contentWindow?.frames[0];
      if (app === undefined || event.source !== app) return;
      const data = event.data;
      if (typeof data !== "object" || data === null) return;
      const { type, message } = data as { type?: unknown; message?: unknown };
      if (type !== GENTIC_APP_ERROR_MESSAGE) return;
      setFailure(
        (current) => current ?? (typeof message === "string" ? message.slice(0, 2000) : ""),
      );
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="relative min-h-0 flex-1 bg-background">
      <iframe
        ref={frameRef}
        src={props.src}
        title={props.title}
        sandbox={GENTIC_APP_SANDBOX}
        referrerPolicy="no-referrer"
        allow=""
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
