# Running Gentic in the background

Run Gentic as a background user service on Linux, macOS, or Windows so your host stays reachable without keeping a terminal open.

## Manage the service

Install the `gentic` CLI first ([Command line](./install.md#command-line)), then run these commands on the host machine:

| Task                                    | Command                                                           |
| --------------------------------------- | ----------------------------------------------------------------- |
| Set up access from other devices        | `gentic up`                                                       |
| Check how other devices reach it        | `gentic status`                                                   |
| Install and start (or repair)           | `gentic service install`                                          |
| Check status and log path               | `gentic service status`                                           |
| Update to a newer release               | `gentic update`                                                   |
| Restart                                 | `gentic service restart`                                          |
| Stop and remove from startup            | `gentic service uninstall`                                        |
| Remove service, launcher, and downloads | `gentic uninstall` (keeps `~/.gentic/userdata` and `service.env`) |

- Pairing codes are never written to logs; run `gentic pair` or `gentic up` on the host to connect a device.
- `gentic update` asks before restarting (pass `--yes` in scripts). Pin a version with `gentic update 0.0.42`, switch tracks with `--channel nightly`, or downgrade with `--allow-downgrade`.

## Local network access

With Gentic Connect on, your signed-in desktop and mobile apps connect directly over your LAN or Tailscale when they can reach the host there, and through Gentic Connect otherwise. There is nothing to turn on. Direct connections use plain HTTP, so on a network you don't trust, add `GENTIC_HOST=127.0.0.1` to `service.env` to keep every connection inside Gentic Connect. Hosted `app.gentic.chat` always uses Gentic Connect.

To pair devices over your LAN or tailnet without Gentic Connect, run `gentic up --lan` (sets `GENTIC_LAN=true` in `service.env`), or `gentic up --no-lan` to stop. `GENTIC_HOST` overrides `GENTIC_LAN`.

## Configure the service environment

Add `KEY=VALUE` entries to `service.env` in your Gentic home directory (`~/.gentic/service.env` by default). Values are literal (quote spaces or `#`; no shell expansion) and survive installs and updates.

```dotenv
GENTIC_PORT=3773
GENTIC_HOST=127.0.0.1
```

- `PATH`, `GENTIC_HOME`, `GENTIC_BOOT_SERVICE_UNIT`, and `GENTIC_SERVICE_LAUNCHER_CONTEXT` cannot be overridden here.
- Run `gentic service restart` after editing (and `chmod 600 ~/.gentic/service.env` if it holds secrets).

## Platform support

- **Linux**: Requires systemd user services with lingering enabled so Gentic starts at boot and survives logout.
- **macOS**: Starts at login, stops at logout. Keep the Mac logged in and awake for unattended access. If agents can't read Desktop/Documents/Downloads, grant Full Disk Access to the `gentic` path in `~/Library/LaunchAgents/chat.gentic.app.service.plist`. That path stays the same across updates, so the grant carries over; a service installed by an older version moves to it on its next update and needs the grant once more.
- **Windows**: Runs windowless via Task Scheduler (`gentic-<domain>-<user>`) while signed in and auto-restarts on exit. Lock the screen instead of signing out for unattended access.

> Note: Signing out of Gentic Connect does not stop or uninstall the background service.

## Keep the server responsive under memory pressure (Linux)

On Linux, agents run at lower priority than the server, but heavy memory use can still trigger the OOM killer. Run as your normal user:

```sh
gentic service protect
```

It previews system changes, asks for confirmation and `sudo`, and optionally protects Tailscale and SSH too. Run `gentic service restart` for OOM-killer protection to take effect, or `gentic service protect --undo` to remove it.

When the host is in trouble, the sidebar (or a pill at the bottom of the thread
list on mobile) says so: **Low on memory** (this can happen before
memory runs out), **Almost out of disk space** (where Gentic keeps its data and
worktrees), **Machine overloaded** (work waiting for a CPU), or **Disk I/O waits**
(some tasks are waiting for disk reads or writes).
A machine that is merely busy shows nothing. With several machines in trouble,
one notice covers them all. On Linux the warning names the agents using the most
memory or CPU, and you can force stop one there to free the machine for the
rest. Their threads also show a warning icon in the thread list.

You can hide the notice until the problem clears, for an hour, or until tomorrow
(on mobile, swipe the pill away to hide it until the problem clears). Hiding
lasts only on that device, and a different problem always shows. A notice hidden
until the problem clears also shows again if the problem comes back later, or if
no device was connected to that machine for a while. The thread warning icons
stay. A machine running an older Gentic
can't tell when a problem clears, so there only the timed choices are
offered and a swipe hides the pill for an hour.

## Troubleshooting

Run `gentic service status` on the host to see the log path and health checks:

| Status                                 | Fix                                                                                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `linger-disabled`                      | Run `sudo loginctl enable-linger "$(id -un)"` (or `ssh -t your-server '...'`), then retry setup as your normal user. Never run Gentic as root. |
| `linger-unavailable`                   | Check `loginctl show-user "$(id -un)" --property=Linger` and verify `systemd-logind`.                                                          |
| `user-manager-unavailable`             | Run `systemctl --user status` in a login session to verify systemd user support.                                                               |
| `service-disabled` / `service-stopped` | Check the log and `systemctl --user status gentic.service`, then run `gentic service install`.                                                 |
| `restart-pending`                      | Run `gentic service restart` to switch to the newly installed version.                                                                         |

For Gentic Connect issues, see [Gentic Connect troubleshooting](./gentic-connect-troubleshooting.md).

## Reclaim database space

Gentic automatically prunes old internal history while keeping conversations. Older databases that still hold freed space show a **Reclaim** button in **Settings → Maintenance** when at least 1 GiB is reclaimable (pauses the server/agents during repair).

For manually started servers (or CLI use), stop any hand-started server or desktop app and run:

```sh
gentic doctor          # Interactive repair (auto-stops/restarts a background service)
gentic doctor --dry-run
gentic doctor --fix    # Non-interactive recommended repairs
```

- Needs free disk space of ~2× active data size (in `TMPDIR`/`/var/tmp` and beside the database). Large databases can take over an hour.
- `gentic doctor` optionally offers to remove the legacy pre-0.1.0 `state.sqlite` backup only when all active projects and threads exist in the current database (`--fix` never deletes it automatically).
