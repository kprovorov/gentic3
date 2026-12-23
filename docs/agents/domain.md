# Domain docs

How the engineering skills should use this repo's domain documentation. The repo is **single-context**, and its docs live in different places than the skills assume:

| When a skill says                | Use                                                                  |
| -------------------------------- | -------------------------------------------------------------------- |
| `GLOSSARY.md`, `GLOSSARY-MAP.md` | [`docs/internals/00_glossary.md`](../internals/00_glossary.md)       |
| `docs/adr/`, an ADR              | The [`docs/internals/`](../internals) page that covers the same area |

Never create a root `GLOSSARY.md`, a `GLOSSARY-MAP.md` or a `docs/adr/` directory.

## Before exploring

Read the glossary, then the pages for the area you're about to change. [AGENTS.md](../../AGENTS.md#internal-docs-by-area) lists them by area.

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, a refactor proposal, a test name), use the glossary's term. If the concept isn't there, either you're inventing language the project doesn't use, or there's a real gap to raise with `/domain-modeling`.

Add a resolved term as a row in the matching glossary table, not in the skill's own glossary format.

## Recording decisions

Write a decision into the matching `docs/internals/` page when it meets the bar in [AGENTS.md](../../AGENTS.md#documentation). When a decision changes, rewrite the existing text instead of adding a second account of it.

If your output contradicts a documented decision, say so explicitly rather than silently overriding it.
