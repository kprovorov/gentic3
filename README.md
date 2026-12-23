<p align="center">
  <a href="https://gentic.chat">
    <img src="./assets/prod/gentic-black-web-icon-192x192.png" width="80" height="80" alt="Gentic logo" />
  </a>
</p>

<h1 align="center">Gentic</h1>

<p align="center">The open-source control plane for coding agents.</p>

<p align="center">
  <a href="https://gentic.chat/download"><strong>Download</strong></a> ·
  <a href="https://app.gentic.chat">Web</a> ·
  <a href="./docs/README.md">Docs</a>
</p>

<p align="center">
  <a href="https://gentic.chat">
    <img src="./.github/readme/hero.webp" width="100%" alt="Gentic on desktop with a finished Claude thread, next to the phone app asking to approve a command from Codex" />
  </a>
</p>

Gentic runs the coding agents on your machine and gives them one fast interface. Start a thread at your desk, then approve the next step from your phone.

It works with Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent. If an agent is set up on your computer, Gentic can control it.

## What you get

- **Your subscriptions.** Gentic does not resell tokens. It drives the agents you are already signed in to.
- **Every agent in one place.** Change models in the middle of a thread. Let Claude hand a task to Codex.
- **Desktop, web, and phone.** One server, and every client shows the same threads. There are apps for iOS and Android.
- **Remote ready.** Run agents on any machine. Connect over your local network, Tailscale, or [Gentic Connect](./docs/user/remote-access.md).
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push, and open a pull request with one button.
- **Fast.** Performance is a feature here. We measure it, and we treat a dropped frame as a bug.
- **Open.** Source code is MIT licensed. If you don't like something, fork it under your own branding (see [Trademarks and forks](#trademarks-and-forks)).

## Install

### Desktop app

[Download Gentic](https://gentic.chat/download) for macOS, Windows, or Linux. Every build is on the [Releases](https://github.com/kprovorov/gentic3/releases) page.

### Command line

This installs the `gentic` command. Run `gentic` to start the server and open the web app.

```bash
curl -fsSL https://gentic.chat/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://gentic.chat/install.ps1 | iex
```

To try it once without an install, run `npx @kprovorov/gentic@latest`.

### Phone

The iOS and Android apps are not in the stores yet. Build them [from source](./docs/internals/13_mobile-development.md), then follow [remote access](./docs/user/remote-access.md) to connect it to your computer.

### Sign in to an agent

Gentic needs one agent that is installed and signed in. For example, install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`.

[Provider setup](./docs/user/install.md#providers) has the steps for each agent. [Install Gentic](./docs/user/install.md) covers nightly builds, AppImage, WSL, and NixOS.

## "Wait, what are you selling me?"

Nothing. Gentic is a fork of [T3 Code](https://github.com/pingdotgg/t3code), an open-source app for working with coding agents. It aims to stay performant, remote-ready, and truly open. If we ever go the wrong direction, we want you to have everything you need to fork the source code and build the tool that you want, under your own name and branding.

## Documentation

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [FAQ](./docs/user/faq.md)

[All docs](./docs/README.md) has the full list.

## Contributing

We have limited review capacity. Small, focused fixes are the most likely to be merged. Features need an approved discussion first.

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before you report a bug or open a pull request.
- Put feature requests in [Ideas](https://github.com/kprovorov/gentic3/discussions/categories/ideas).
- Build from source with the [development runbook](./docs/operations/00_development.md#first-checkout). The [architecture overview](./docs/internals/01_architecture.md) explains how it works.
- Get help in [Discussions](https://github.com/kprovorov/gentic3/discussions).

## License

The source code in this repository is licensed under the [MIT License](./LICENSE).

## Trademarks and forks

Gentic is an unofficial fork derived from the [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

The MIT license covers the source code, not the Gentic name, logo, or application icons. If you publish a fork, use your own branding and say that it is unofficial. See [TRADEMARK.md](./TRADEMARK.md).
