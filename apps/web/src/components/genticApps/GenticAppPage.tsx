import { type GenticAppLoad, genticAppUpdate } from "@gentic/client-runtime/gentic-apps/frame";
import { resolveAssetUrl } from "@gentic/client-runtime/state/assets";
import { type EnvironmentId, GenticAppId } from "@gentic/contracts";
import { Link } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { T, useGT } from "gt-react";
import { RotateCwIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useEnvironmentPresentation } from "~/state/presentation";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { usePreparedConnection } from "~/state/session";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { GenticAppApprovalControl } from "./GenticAppApprovalControl";
import { GenticAppFrame } from "./GenticAppFrame";
import { GenticAppMenu } from "./GenticAppMenu";

/** One Gentic App, full screen. The app runs from its environment's server, wherever that is. */
export function GenticAppPage(props: {
  readonly environmentId: EnvironmentId;
  readonly appId: string;
}) {
  const gt = useGT();
  const appId = GenticAppId.make(props.appId);
  const { presentation } = useEnvironmentPresentation(props.environmentId);
  const settings = presentation?.serverConfig?.settings;
  const enabled = settings?.genticAppsEnabled === true;
  const apps = useEnvironmentQuery(
    enabled
      ? serverEnvironment.genticAppsLive({ environmentId: props.environmentId, input: {} })
      : null,
  );
  const app = apps.data?.apps.find((candidate) => candidate.id === appId);
  const opened = useEnvironmentQuery(
    app === undefined
      ? null
      : serverEnvironment.genticAppOpen({ environmentId: props.environmentId, input: { appId } }),
  );
  const connection = usePreparedConnection(props.environmentId);
  // A reload waits for a freshly minted link, so an app left open past its link's expiry still loads.
  const [reloadedAt, setReloadedAt] = useState(0);
  const src =
    opened.data === null ||
    opened.data.version !== app?.version ||
    opened.dataUpdatedAt < reloadedAt ||
    Option.isNone(connection)
      ? null
      : resolveAssetUrl(connection.value.httpBaseUrl, opened.data.relativeUrl);
  const reload = () => {
    setReloadedAt(Date.now());
    opened.refresh();
  };
  // A reconnect briefly empties the queries above. The running frame stays until its replacement
  // has its own link, so the user keeps what they did in the app.
  const [shown, setShown] = useState<GenticAppLoad & { readonly src: string }>();
  const [touched, setTouched] = useState(false);
  const update =
    app === undefined
      ? { load: false, offer: false }
      : genticAppUpdate({ shown, latest: { version: app.version, reloadedAt }, touched });
  if (app !== undefined && update.load && src !== null) {
    setShown({ version: app.version, reloadedAt, src });
    setTouched(false);
  }
  const goneForGood = settings?.genticAppsEnabled === false || (apps.data !== null && !app);

  let body: ReactNode;
  if (shown !== undefined && !goneForGood) {
    body = (
      <GenticAppFrame
        key={`${shown.version}:${shown.reloadedAt}`}
        src={shown.src}
        title={app?.name ?? gt`Gentic App`}
        onReload={reload}
        onTouched={() => setTouched(true)}
      />
    );
  } else if (settings === undefined) {
    body = <Loading />;
  } else if (!enabled) {
    body = (
      <Notice title={<T>Gentic Apps are off</T>}>
        <T>Turn them on in Settings, under Labs. Your apps are still there.</T>
        <Button
          className="mt-3"
          variant="outline"
          size="sm"
          render={<Link to="/settings/labs" hash="gentic-apps-beta" />}
        >
          <T>Open Labs</T>
        </Button>
      </Notice>
    );
  } else if (apps.error !== null && apps.data === null) {
    body = <Notice title={<T>Couldn't load apps</T>}>{apps.error}</Notice>;
  } else if (apps.data === null) {
    body = <Loading />;
  } else if (app === undefined) {
    body = (
      <Notice title={<T>App not found</T>}>
        <T>This server has no app with this link.</T>
      </Notice>
    );
  } else if (opened.error !== null && opened.data === null) {
    body = <Notice title={<T>Couldn't open the app</T>}>{opened.error}</Notice>;
  } else {
    body = <Loading />;
  }

  return (
    <SidebarInset
      {...workspaceAreaProps("gentic-app", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt`Gentic App breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="flex min-w-0 items-center gap-2 truncate">
                {app === undefined ? (
                  <T>Gentic App</T>
                ) : (
                  <>
                    <span aria-hidden>{app.icon}</span>
                    <span className="truncate">{app.name}</span>
                  </>
                )}
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="ms-auto flex shrink-0 items-center gap-2">
            <div role="status">
              {update.offer && !goneForGood ? (
                <Button variant="outline" size="sm" onClick={reload}>
                  <RotateCwIcon aria-hidden />
                  <T>Updated, reload</T>
                </Button>
              ) : null}
            </div>
            {app === undefined || goneForGood ? null : (
              <>
                <GenticAppApprovalControl environmentId={props.environmentId} app={app} />
                <GenticAppMenu environmentId={props.environmentId} app={app} />
              </>
            )}
          </div>
        </WorkspacePageHeader>
        {body}
      </div>
    </SidebarInset>
  );
}

function Loading() {
  return (
    <div className="flex flex-1 items-center justify-center">
      <Spinner />
    </div>
  );
}

function Notice({ title, children }: { readonly title: ReactNode; readonly children: ReactNode }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
