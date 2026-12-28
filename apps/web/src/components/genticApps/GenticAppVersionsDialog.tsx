import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@gentic/client-runtime/environment";
import { errorDisplayMessage } from "@gentic/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@gentic/client-runtime/state/runtime";
import type { EnvironmentId, GenticApp, GenticAppVersion } from "@gentic/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { type ReactNode, useRef, useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useThreadTitle } from "~/state/threadTitles";
import { useAtomCommand } from "~/state/use-atom-command";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { Badge } from "../ui/badge";
import { Button, InlineButton } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Spinner } from "../ui/spinner";

interface AppProps {
  readonly environmentId: EnvironmentId;
  readonly app: GenticApp;
}

export function GenticAppVersionsDialog({
  open,
  onOpenChange,
  ...props
}: AppProps & {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const popupRef = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* The first control may be a Restore button, which a stray Enter must not press. */}
      <DialogPopup ref={popupRef} initialFocus={popupRef}>
        <DialogHeader>
          <DialogTitle>
            <T>Versions</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Restoring brings back an earlier version's code, name and icon. The app's data stays
              as it is.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Versions {...props} />
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function Versions({ environmentId, app }: AppProps) {
  const gt = useGT();
  const m = useMessages();
  const listed = useEnvironmentQuery(
    serverEnvironment.genticAppVersions({ environmentId, input: { appId: app.id } }),
  );
  const command = serverEnvironment.restoreGenticApp;
  const canRestore = useAtomValue(command.permissionAtom(environmentId));
  const restore = useAtomCommand(command, { reportFailure: false });
  const [restoring, setRestoring] = useState<number>();
  const [restored, setRestored] = useState<{ readonly from: number; readonly as: number }>();
  const [error, setError] = useState<string>();

  if (listed.data === null) {
    return listed.error === null ? (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    ) : (
      <p role="alert" className="text-sm text-destructive">
        {listed.error}
      </p>
    );
  }
  const { versions } = listed.data;
  const current = versions[0]?.version;

  const bringBack = async (version: number, baseVersion: number) => {
    setRestoring(version);
    setRestored(undefined);
    setError(undefined);
    const result = await restore({
      environmentId,
      input: { appId: app.id, version, baseVersion },
    });
    setRestoring(undefined);
    if (result._tag === "Success") {
      setRestored({ from: version, as: result.value.version });
    } else if (!isAtomCommandInterrupted(result)) {
      setError(
        errorDisplayMessage(squashAtomCommandFailure(result), m) ?? gt`Couldn't restore this.`,
      );
    }
  };

  return (
    <div>
      <ul className="space-y-1">
        {versions.map((entry) => (
          <VersionRow
            key={entry.version}
            environmentId={environmentId}
            entry={entry}
            current={entry.version === current}
          >
            {current === undefined || entry.version === current ? null : (
              <Button
                variant="outline"
                size="xs"
                aria-label={gt`Restore version ${{ version: entry.version }}`}
                disabled={!canRestore || restoring !== undefined}
                onClick={() => void bringBack(entry.version, current)}
              >
                {restoring === entry.version ? <Spinner /> : null}
                <T>Restore</T>
              </Button>
            )}
          </VersionRow>
        ))}
      </ul>
      <div role="status" className="text-xs text-muted-foreground">
        {restored === undefined ? null : (
          <p className="pt-3">
            {gt`Version ${{ from: restored.from }} is back, as version ${{ as: restored.as }}.`}
          </p>
        )}
      </div>
      {error === undefined ? null : (
        <p role="alert" className="pt-3 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function VersionRow({
  environmentId,
  entry,
  current,
  children,
}: {
  readonly environmentId: EnvironmentId;
  readonly entry: GenticAppVersion;
  readonly current: boolean;
  readonly children: ReactNode;
}) {
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const threadRef =
    entry.threadId === undefined ? null : scopeThreadRef(environmentId, entry.threadId);
  // Null for a thread that was deleted, which leaves nothing to link to.
  const threadTitle = useThreadTitle(threadRef, environmentId);
  return (
    <li
      aria-current={current ? "true" : undefined}
      className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${current ? "bg-accent" : ""}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
          <span className="font-medium">
            <T>
              Version <Var>{entry.version}</Var>
            </T>
          </span>
          {current ? (
            <Badge variant="secondary" size="sm">
              <T>Current</T>
            </Badge>
          ) : null}
          <span className="text-xs text-muted-foreground">
            {entry.publishedAt === undefined ? (
              <T>Date not recorded</T>
            ) : (
              formatDayAwareTimestamp(entry.publishedAt, timestampFormat, undefined, undefined, m)
            )}
          </span>
        </div>
        {entry.restoredFrom === undefined ? null : (
          <p className="text-xs text-muted-foreground">
            <T>
              Restored from version <Var>{entry.restoredFrom}</Var>
            </T>
          </p>
        )}
        {threadRef === null || threadTitle === null ? null : (
          <p className="text-xs text-muted-foreground [--inline-button-text-align:start] [--inline-button-white-space:normal]">
            <T>
              From the thread{" "}
              <InlineButton
                render={
                  <Link to="/$environmentId/$threadId" params={buildThreadRouteParams(threadRef)} />
                }
              >
                <Var>
                  <span dir={textDirection(threadTitle)} className="wrap-anywhere">
                    {threadTitle}
                  </span>
                </Var>
              </InlineButton>
            </T>
          </p>
        )}
      </div>
      {children}
    </li>
  );
}
