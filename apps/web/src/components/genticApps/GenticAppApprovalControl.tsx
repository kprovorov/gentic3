import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@gentic/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@gentic/client-runtime/state/runtime";
import type { EnvironmentId, GenticApp } from "@gentic/contracts";
import { T, useGT, useMessages } from "gt-react";
import { ShieldCheckIcon, ShieldIcon } from "lucide-react";
import { useId, useState } from "react";

import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Switch } from "../ui/switch";

/** Shows whether agents must ask before they change this app, and lets the user decide. */
export function GenticAppApprovalControl({
  environmentId,
  app,
}: {
  readonly environmentId: EnvironmentId;
  readonly app: GenticApp;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const command = serverEnvironment.setGenticAppAlwaysAllowed;
  const canChange = useAtomValue(command.permissionAtom(environmentId));
  const setAlwaysAllowed = useAtomCommand(command, { reportFailure: false });
  const [pending, setPending] = useState<boolean>();
  const [error, setError] = useState<string>();
  const alwaysAllowed = app.alwaysAllowed === true;

  const change = async (next: boolean) => {
    setPending(next);
    setError(undefined);
    const result = await setAlwaysAllowed({
      environmentId,
      input: { appId: app.id, alwaysAllowed: next },
    });
    setPending(undefined);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      setError(errorDisplayMessage(squashAtomCommandFailure(result), m) ?? gt`Couldn't save this.`);
    }
  };

  return (
    // Modal, because a click inside the app's frame never reaches this page to close it.
    <Popover modal>
      <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
        {alwaysAllowed ? <ShieldCheckIcon aria-hidden /> : <ShieldIcon aria-hidden />}
        <span className="max-sm:sr-only">
          {alwaysAllowed ? <T>Agents always allowed</T> : <T>Agents ask first</T>}
        </span>
      </PopoverTrigger>
      <PopoverPopup align="end" width="md" aria-label={gt`Agent access to this app`}>
        <div className="flex items-start justify-between gap-4 text-sm">
          <label htmlFor={`${id}-switch`} className="min-w-0 font-medium">
            <T>Always allow agents</T>
          </label>
          <Switch
            id={`${id}-switch`}
            aria-describedby={`${id}-about`}
            checked={pending ?? alwaysAllowed}
            disabled={!canChange || pending !== undefined}
            onCheckedChange={(next) => void change(next)}
          />
        </div>
        <p id={`${id}-about`} className="mt-2 text-xs text-muted-foreground">
          <T>
            Agents can publish new versions of this app and change its data without asking you,
            including from scheduled tasks. Deleting the app always asks. Agents with full access
            never ask to publish.
          </T>
        </p>
        {error === undefined ? null : (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {error}
          </p>
        )}
      </PopoverPopup>
    </Popover>
  );
}
