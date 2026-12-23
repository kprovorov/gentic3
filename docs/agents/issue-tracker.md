# Issue tracker: Linear

Issues and specs for this repo live in Linear, team **Gentic** (key `GEN`, so issues are `GEN-<n>`). GitHub Issues are disabled on the repo. Use the Linear MCP server for all operations; the tool names below are its unprefixed names.

Most inputs take UUIDs, not `GEN-<n>`. Turn an identifier into a UUID with `RetrieveEntities`. Pass markdown with real newlines, not `\n` escapes.

## Conventions

- **Create an issue**: `CreateIssue` with `team: { key: "GEN" }`, a title, a description, `state: { name: "Backlog" }` and `labels`. Every issue you file carries:
  - one type label: `bug`, `feature`, `improvement`, or `idea` for a raw idea that still needs specifying;
  - either `ready-for-agent` or `ready-for-human`. Assign `ready-for-human` issues to the maintainer (`GetCurrentUser`);
  - `mac` when doing or verifying the work needs macOS (iOS simulator, Xcode). Agents run on Linux and skip these.
- **Never set `Todo`.** Moving an issue there is the maintainer's call.
- **Read an issue**: `RetrieveEntities` with `{ type: "Issue", id: "GEN-<n>" }`, selecting `description`, `status`, `labels`, `comments`, `relations`, `parentIssue` and `subIssues`.
- **List issues**: `ListIssues` with the Gentic team view and a `filter` on `labels`, `status` or `assignee`.
- **Make an issue a sub-issue**: `parent` on `CreateIssue` or `UpdateIssue`.
- **Block an issue on another**: a native relation, never only prose. `relationships: [{ isBlockedBy }]` on `CreateIssue`, `issueRelations: [{ isBlockedBy }]` on `UpdateIssue`.
- **Comment**: `PostComment`.
- **Apply / remove labels**: `UpdateIssue` with `labels: [{ type: "add" | "remove", labels: [{ name }] }]`.
- **Close**: comment first, then `UpdateIssue` with state `Done`, `Canceled` for wontfix, or an `isDuplicateOf` relation for duplicates.

Statuses run `Triage` → `Backlog` → `Todo` → `In Progress` → `In Review` → `Done`, plus `Canceled` and `Duplicate`. An issue is open unless its `statusType` is `completed`, `canceled` or `duplicate`.

Before starting an issue, check its blockers. Any open one means don't start.

## Specs live in projects

A spec is a Linear **project**, not an issue: `CreateProject` with the Gentic team, the maintainer as `lead`, a one-line `description`, and the whole spec as `content`. Create its tickets as issues with `project` set.

Triage labels go on the issues only. Ignore a skill's instruction to put `ready-for-agent` on the spec itself.

## Tasks for humans

A `ready-for-human` issue is done without your context, so make its description a complete guide: numbered steps naming the exact place and value, a table of any environment variables, and how to confirm it worked.

## Pull requests

PRs are opened on GitHub. Put the identifier in the title, e.g. `fix(web): new threads no longer spike CPU (GEN-12)`, so Linear links it. A linked PR moves the issue to `In Review`, and merging it moves the issue to `Done`. If that didn't happen, set the status yourself.

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

## When a skill says "publish to the issue tracker"

Create a Linear issue in the Gentic team, or a project if it's a spec.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: an issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body.
- **Child ticket**: a sub-issue of the map, labelled `wayfinder:<type>` (`research` / `prototype` / `grilling` / `task`). Once claimed, it's assigned to the driving dev.
- **Labels**: create missing `wayfinder:*` labels on first use with `CreateIssueLabel`, scoped to the Gentic team.
- **Blocking**: the native relation above. A ticket is unblocked when every blocker is closed.
- **Frontier query**: read the map's `subIssues` (paged), then their `statusType`, `assignee`, `priority` and `relations`. Drop closed, assigned and blocked ones. Highest priority wins, then the lowest `GEN-<n>`.
- **Claim**: `UpdateIssue` with yourself as `assignee` and state `In Progress`, the session's first write.
- **Resolve**: `PostComment` with the answer, set `Done`, then append a context pointer (gist + link) to the map's Decisions-so-far.
