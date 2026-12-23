# Install Gentic

Gentic runs coding agents on your computer (or server) and lets you control them from the desktop app, web app, or mobile app. Install Gentic on the machine where your agents will run first.

## Requirements

You need at least one installed, authenticated coding agent (provider) before starting a thread. You can launch Gentic first and set up providers from the [Welcome page](./welcome-page.md) or **Settings → Providers**.

## Command line

Install the `gentic` command to `~/.local/bin`:

```bash
# macOS / Linux
curl -fsSL https://gentic.chat/install.sh | sh
```

```powershell
# Windows (PowerShell)
irm https://gentic.chat/install.ps1 | iex
```

Set `GENTIC_CHANNEL=nightly` for nightly builds or `GENTIC_VERSION=<ver>` to pin a version. To try once without installing, run `npx @kprovorov/gentic@latest` (requires Node.js; always runs the latest stable release).

| Task                          | Command                                                                     |
| ----------------------------- | --------------------------------------------------------------------------- |
| Start server and open web app | `gentic` (or `gentic ./my-project`)                                         |
| Start server without browser  | `gentic serve`                                                              |
| Set up remote access          | `gentic up` ([Remote access](./remote-access.md))                           |
| Run in the background         | `gentic service install` ([Background service](./background-service.md))    |
| Update                        | `gentic update`                                                             |
| Reclaim database space        | `gentic doctor` ([Details](./background-service.md#reclaim-database-space)) |
| Uninstall                     | `gentic uninstall`                                                          |

If `gentic` reports a server is already running, connect with `gentic pair` or pass a separate `--base-dir`. Run `gentic --help` for all commands.

### Intel Macs

There is no standalone `gentic` binary for Intel Macs—use the desktop app, or build a server from source with `vp` ([development runbook](https://github.com/kprovorov/gentic3/blob/main/docs/operations/00_development.md#first-checkout)):

```bash
git clone https://github.com/kprovorov/gentic3
cd gentic3 && vp i && vp run build:desktop
node apps/server/dist/bin.mjs
```

## Desktop app

Choose your installer on the [download page](https://gentic.chat/download) and run it. On Debian and Ubuntu, run `sudo apt install ./Gentic-*.deb`.

- **Ubuntu and Debian**: Install the `.deb` package. Gentic asks for your password when it installs an update.
- **Linux AppImage**: Make the file executable and run it directly (`chmod +x ./Gentic-*.AppImage && ./Gentic-*.AppImage`). Extracted copies cannot update themselves. If you already extracted the app, point your shortcut to the original AppImage. On Ubuntu or Debian, you can also install the `.deb` and use its launcher.

### The `gentic` command

The desktop app bundles `gentic` and sets it up on first launch (manage anytime under **Settings → About → gentic command**). Use **Add to PATH** if needed, then open a new terminal.

- **Open a folder in the running desktop app**: Run `gentic app` (or `gentic app ../my-project`) from a terminal, or drag folders from your file manager onto the desktop sidebar.

### Windows Subsystem for Linux

Select a WSL distro in **Settings → Sharing & access** to run agents and projects inside WSL (install provider CLIs inside that distro). Gentic manages its own server runtime inside WSL automatically. With **WSL only** on, the `gentic` command installs inside that distro, where it uses the same server and data as the app.

## Mobile app

The iOS and Android apps are not in the stores yet. Build them [from source](https://github.com/kprovorov/gentic3/blob/main/docs/internals/13_mobile-development.md). The mobile app connects to a server on another machine via [remote access](./remote-access.md).

- The app works with both Stable and Nightly servers. Optional Android beta APKs are under [Android beta releases](https://github.com/kprovorov/gentic3/releases?q=android-beta-).
- If the mobile app crashes on launch, open **Settings → Diagnostics** on the next launch to copy recent startup crash reports.

## Providers

Open **Settings → Providers** (web or desktop), select the environment, and enable the providers you use. Installation and sign-in always happen on the **environment's machine**.

| Provider         | Install and authenticate                                                                                                                | Guide                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Codex**        | **Set up** on the Welcome page installs [Codex CLI](https://developers.openai.com/codex/cli) and signs in, or run `codex login`.        | [Codex](./providers-codex.md)             |
| **Claude**       | **Set up** on the Welcome page installs [Claude Code](https://claude.com/product/claude-code) and signs in, or run `claude auth login`. | [Claude](./providers-claude.md)           |
| **Grok Build**   | Enable Grok Build and sign in in Settings, or set `CURSOR_API_KEY`.                                                                     | [Grok Build](./providers-grok.md)         |
| **Antigravity**  | **Set up** on the Welcome page installs Google's CLI (or the managed runtime) and signs in with Google.                                 | [Antigravity](./providers-antigravity.md) |
| **OpenCode**     | Install [OpenCode](https://opencode.ai) and run `opencode auth login`.                                                                  | [OpenCode](./providers-opencode.md)       |
| **Kiro**         | Install [Kiro CLI](https://kiro.dev/docs/cli/) and run `kiro-cli login`.                                                                | [Kiro](./providers-kiro.md)               |
| **Pi**           | Install [Pi](./providers-pi.md) (Node.js 22.19+) and run `pi` → `/login`.                                                               | [Pi](./providers-pi.md)                   |
| **Muse Code**    | Install [Muse Code](https://dev.meta.ai/docs/muse-code) and run `muse login`.                                                           | [Muse Code](./providers-muse.md)          |
| **fx**           | Install [fx](https://fx.sh) and run `fx login`.                                                                                         | [fx](./providers-fx.md)                   |
| **ACP Registry** | Add GitHub Copilot and other agents in **Settings → Providers → Add provider → Show more**.                                             | [ACP](./providers-acp.md)                 |

- **Binary path**: If a CLI isn't on the server's `PATH` (common with version managers), set **Binary path** in the provider's settings.
- **Updates**: Click **Update now** on outdated provider cards (supports Homebrew, mise `latest`, npm/pnpm/Yarn/Bun/Volta/Vite+, or the CLI's own updater; update Nix, Chocolatey, or pinned mise installs manually).
- **Multiple instances**: Add extra provider instances for separate accounts, API keys, or custom endpoints (mark secret env vars as sensitive).

### Provider check timeouts

If a working CLI times out during Gentic's readiness check, increase its probe deadline (in milliseconds) in the server's environment (or systemd override / `service.env`) and restart:

```bash
GENTIC_CODEX_PROBE_TIMEOUT_MS=60000 GENTIC_CLAUDE_PROBE_TIMEOUT_MS=60000 gentic serve
```

| Provider     | Environment variable                   |
| ------------ | -------------------------------------- |
| Codex        | `GENTIC_CODEX_PROBE_TIMEOUT_MS`        |
| Claude       | `GENTIC_CLAUDE_PROBE_TIMEOUT_MS`       |
| Grok Build   | `GENTIC_CURSOR_PROBE_TIMEOUT_MS`       |
| Antigravity  | `GENTIC_ANTIGRAVITY_PROBE_TIMEOUT_MS`  |
| Kiro         | `GENTIC_KIRO_PROBE_TIMEOUT_MS`         |
| fx           | `GENTIC_FX_PROBE_TIMEOUT_MS`           |
| Pi           | `GENTIC_PI_PROBE_TIMEOUT_MS`           |
| Muse Code    | `GENTIC_MUSE_PROBE_TIMEOUT_MS`         |
| OpenCode     | `GENTIC_OPENCODE_PROBE_TIMEOUT_MS`     |
| ACP Registry | `GENTIC_ACP_REGISTRY_PROBE_TIMEOUT_MS` |

## Next steps

- [User guide index](./README.md): overview of how Gentic works.
- [Working with threads](./thread-sidebar.md): start tasks and organize parallel work.
- [Permission modes](./permission-modes.md): control when agents ask before acting.
- [Remote access](./remote-access.md): connect from another device.
- [Updating Gentic](./updating.md): keep apps, servers, and providers up to date.
