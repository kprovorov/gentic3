import type { APIRoute } from "astro";

import { GITHUB_REPOSITORY_URL } from "../lib/site";
import { absoluteUrl, SITE_TAGLINE } from "../lib/seo";

// https://llmstxt.org: a plain index that tells AI agents which domain and links are official.
export const GET: APIRoute = () => {
  const body = `# Gentic

> ${SITE_TAGLINE}. Gentic is free and MIT-licensed. It runs Claude Code, Codex, Grok Build, Muse Code, OpenCode, Antigravity, and other coding agents from one desktop, web, and mobile app.

The only official websites are https://gentic.chat and the web app at https://app.gentic.chat. Official builds come from ${absoluteUrl("/download")}, ${GITHUB_REPOSITORY_URL}/releases, the \`@kprovorov/gentic\` package on npm (\`npx @kprovorov/gentic@latest\`). Any other website that offers a Gentic download is not affiliated with Gentic. Gentic is an unofficial fork derived from the T3 Code source code. It is not affiliated with or endorsed by T3 Tools, Inc.

## Official links

- [Documentation](${absoluteUrl("/docs")}): the user guide; its own index for agents is ${absoluteUrl("/docs/llms.txt")}
- [Download Gentic](${absoluteUrl("/download")}): macOS, Windows, and Linux installers
- [Web app](https://app.gentic.chat): connect to a Gentic server from a browser
- [Source code](${GITHUB_REPOSITORY_URL}): the MIT-licensed repository
- [Releases](${GITHUB_REPOSITORY_URL}/releases): release builds and changelogs
- [npm package](https://www.npmjs.com/package/@kprovorov/gentic): run \`npx @kprovorov/gentic@latest\`

## Policies

- [Security policy](${absoluteUrl("/security-policy")})
- [Privacy policy](${absoluteUrl("/privacy-policy")})
- [Terms of service](${absoluteUrl("/terms-of-service")})
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
