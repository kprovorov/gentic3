import type { APIRoute } from "astro";

import { buildGenticProjectFileJsonSchema } from "@gentic/shared/genticProjectFile";

export const GET: APIRoute = () =>
  new Response(`${JSON.stringify(buildGenticProjectFileJsonSchema(), null, 2)}\n`, {
    headers: { "Content-Type": "application/json" },
  });
