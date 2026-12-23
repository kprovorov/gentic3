# CLI reference (`gentic`)

The `gentic` command runs and manages Gentic servers, background services, remote access, threads, workflows, and diagnostics. Run `gentic --help` or `gentic <command> --help` for full flags.

See [Install Gentic](./install.md#command-line) for installation (`curl -fsSL https://gentic.chat/install.sh | sh`, `irm https://gentic.chat/install.ps1 | iex`, or `npx @kprovorov/gentic@latest`).

## Running and connecting

| Command                          | Description                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `gentic [path]` / `gentic start` | Start a foreground server and open the web app (optionally in a project directory).                                                  |
| `gentic serve`                   | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                         |
| `gentic app [path]`              | Open a directory as a project/thread in the running desktop app.                                                                     |
| `gentic up`                      | Interactive setup for remote access (Gentic Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `gentic connect`                 | Manage Gentic Connect (`gentic connect`, `--for <email>`, `request`, `status`, `login`, `logout`, `link`, `unlink`).                 |
| `gentic status`                  | Show how other devices can reach this host (`--json`).                                                                               |
| `gentic pair`                    | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                        |

## Background service and updates

| Command                   | Description                                                                                                                                         |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gentic service`          | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `gentic update [version]` | Update `gentic` and the service (`--channel nightly`, `--allow-downgrade`, `--yes`).                                                                |
| `gentic install`          | Install this version as the `gentic` command. To install the background service, run `gentic service install`.                                      |
| `gentic uninstall`        | Remove the launcher, background service, and downloaded versions (keeps `~/.gentic/userdata` and `service.env`).                                    |

## Threads, projects, and workflows

| Command           | Description                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `gentic thread`   | Script threads on the host (`start`, `send`, `show`, `configure`, `list`; supports `--wait`, `--json`, `--worktree`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-gentic-thread). |
| `gentic project`  | Manage projects on the host (e.g. `gentic project add <path> --track <folder>`).                                                                                                                                               |
| `gentic workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                                         |

## Environments, auth, themes, and policy

| Command              | Description                                                                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gentic environment` | Name this environment on every device (`gentic environment name "Big Box"`, `--reset`), or link peer environments (`link <addr> --pairing-code <code> --access <mode>`, `--from <file>`). |
| `gentic auth`        | Manage pairing codes, sessions, and Gentic Connect device approvals (`pairing create`, `session list/revoke/issue`, `connect-device list/approve/revoke`).                                |
| `gentic theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                                                       |
| `gentic policy`      | Validate, inspect, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`).                                                 |

## Diagnostics and maintenance

| Command                | Description                                                                                                |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| `gentic doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`); names a settings file it cannot read. |
| `gentic browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `gentic browser open`  | Open a URL in the thread's built-in browser or the default browser; Linux terminals use it as `BROWSER`.   |
| `gentic trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `gentic triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the Gentic triage playbook.                |
| `gentic feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
