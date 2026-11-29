# CLI reference (`t3`)

This build distributes the desktop app; standalone server downloads and remote pairing are disabled. The remaining material is retained implementation reference.

The `t3` command runs and manages Elysia servers, background services, remote access, threads, workflows, and diagnostics. Run `elysia --help` or `elysia <command> --help` for full flags.

See [Install Elysia](./install.md#command-line) for installation (`curl -fsSL https://t3.codes/install.sh | sh`, `irm https://t3.codes/install.ps1 | iex`, or `npx t3@latest`).

## Running and connecting

| Command                          | Description                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `elysia [path]` / `elysia start` | Start a foreground server and open the web app (optionally in a project directory).                                              |
| `elysia serve`                   | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                     |
| `elysia app [path]`              | Open a directory as a project/thread in the running desktop app.                                                                 |
| `elysia up`                      | Interactive setup for remote access (T3 Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `elysia connect`                 | Manage T3 Connect (`elysia connect`, `status`, `login`, `logout`, `link`, `unlink`).                                             |
| `elysia status`                  | Show how other devices can reach this host (`--json`).                                                                           |
| `elysia pair`                    | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                    |

## Background service and updates

| Command                               | Description                                                                                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `elysia service`                      | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `elysia update [version]`             | Update `t3` and the service (`--channel nightly`, `--allow-downgrade`, `--yes`).                                                                    |
| `elysia install` / `elysia uninstall` | Install or remove the `t3` launcher and background service (keeps `~/.elysia/userdata`).                                                            |

## Threads, projects, and workflows

| Command           | Description                                                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `elysia thread`   | Script threads on the host (`start`, `send`, `show`, `list`; supports `--wait`, `--json`, `--worktree`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-t3-thread). |
| `elysia project`  | Manage projects on the host (e.g. `elysia project add <path> --track <folder>`).                                                                                                                              |
| `elysia workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                        |

## Environments, auth, themes, and policy

| Command              | Description                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `elysia environment` | Link or manage peer environments (`elysia environment link <addr> --pairing-code <code> --access <mode>`, `--from <file>`).                            |
| `elysia auth`        | Manage pairing codes, sessions, and T3 Connect device approvals (`pairing create`, `session list/revoke/issue`, `connect-device list/approve/revoke`). |
| `elysia theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                    |
| `elysia policy`      | Validate, inspect, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`).              |

## Diagnostics and maintenance

| Command                | Description                                                                                                |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| `elysia doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`).                                       |
| `elysia browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `elysia trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `elysia triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the T3 triage playbook.                    |
| `elysia feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
