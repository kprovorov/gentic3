import { EnvironmentId } from "@gentic/contracts";
import { createFileRoute } from "@tanstack/react-router";

import { GenticAppPage } from "../components/genticApps/GenticAppPage";

export const Route = createFileRoute("/_chat/apps/$environmentId/$appId")({
  component: function GenticAppRoute() {
    const params = Route.useParams();
    return (
      <GenticAppPage
        key={`${params.environmentId}/${params.appId}`}
        environmentId={EnvironmentId.make(params.environmentId)}
        appId={params.appId}
      />
    );
  },
});
