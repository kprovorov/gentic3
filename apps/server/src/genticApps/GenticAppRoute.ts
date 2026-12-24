import { GENTIC_APP_ROUTE_PREFIX } from "@gentic/shared/genticAppSandbox";
import * as Effect from "effect/Effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as Option from "effect/Option";

import { requestUrl } from "../requestUrl.ts";
import { GenticApps } from "./GenticApps.ts";

/** Every method, so nothing under the prefix falls through to a route that could redirect. */
export const layer = HttpRouter.add(
  "*",
  `${GENTIC_APP_ROUTE_PREFIX}/*`,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const apps = yield* GenticApps;
    const url = requestUrl(request);
    const served = yield* apps.serve({
      path:
        Option.isSome(url) && (request.method === "GET" || request.method === "HEAD")
          ? url.value.pathname.slice(`${GENTIC_APP_ROUTE_PREFIX}/`.length)
          : "",
      origin: Option.isSome(url) ? url.value.origin : "",
    });
    const options = {
      status: served.status,
      headers: served.headers,
      contentType: served.headers["content-type"],
    };
    const body = request.method === "HEAD" ? "" : served.body;
    return typeof body === "string"
      ? HttpServerResponse.text(body, options)
      : HttpServerResponse.uint8Array(body, options);
  }),
  // The path carries a bearer token; spans and request logs record it as REDACTED.
  { redactedParams: ["*"] },
);
