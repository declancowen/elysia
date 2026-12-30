# Claude Code through Elysia

Elysia uses the company Elysia CLI to configure and run Claude Code. Open **Settings → Providers** to install the prerequisites, connect, or update the managed CLI.

## Reuse your existing sign-in

If the CLI is already signed in from your terminal, Elysia imports and reuses that native sign-in. Enter company credentials only when the CLI reports that they are needed. The CLI owns credential validation, certificate trust and network requirements on both macOS and Windows.

Elysia does not require a separate Claude subscription login or a second account setup. Optional plugin installation problems do not invalidate a working native sign-in.

## Models and context

Choose an available model in the thread composer, or change the default for new threads in provider settings. Existing threads retain their selected model. The native CLI owns the available roster; the app does not reintroduce retired models or maintain a separate provider list.

The CLI’s `elysia-code --config` output is the account/configuration reference. CLI 0.3.10 and later show model-specific context length, auto-compact window and token rates. Initialization, CLI updates and model switches maintain those values. Older configurations may show `not set` until the CLI refreshes them.

You can send `/compact` in an existing conversation. The CLI and Claude Code own the compaction behavior and configured context limits.

## Updates

Open **Settings → Providers → Elysia CLI** and choose **Update CLI**. To run the same native updater from a terminal, use **Copy Elysia CLI update command**. Both target the managed copy used by app sessions. The managed terminal launcher runs the same native updater as the app.

Elysia checks the installed managed version after updating. A verified update applies its configuration to a fresh process on the next user turn. Finish or stop running work before replacing its process.

## Usage

The account totals reported by the native CLI are authoritative for spend, allowance and reset period. Stats also shows model-level estimates from recorded activity and known rates. Input/output token rates in `--config` are pricing metadata, not an itemized statement of billed cost per model.

## MCP servers

Open **MCP** in the sidebar or **Settings → MCP** to see servers registered in Claude Code and Elysia. User-scoped servers are available across projects. Local registrations apply in the working directory where they were added. Claude Code loads repository MCP configuration when it starts a session.

Elysia picks up profile changes automatically on the next turn. The cards show registration status. A configured server connects when Claude loads it for a session.

## Skills and commands

## Steering, usage limits, and tasks

- **Steering**: When you steer, T3 immediately asks Claude to move eligible shell commands and subagents to the background. Claude can then read your message while the work continues. The thread keeps waiting for the moved work. Other tools may need to finish first. If Claude exits or drops the message, T3 queues it for the next turn.
- **Usage limits**: Mid-turn limit hits display the window and reset time; Claude holds the turn until reset, or you can stop and resume later.
- **Task lists**: Add `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` in the instance's **Environment variables** to show Claude's task list progress in web and desktop threads.
- **Auto mode**: Uses Claude Code's native auto mode (disabled if `disableAutoMode` is set in Claude's managed, user, or project settings). See [Permission modes](./permission-modes.md).

Claude skills come from the CLI-configured settings and the project’s `.claude/skills` directory. Enabled native plugins can contribute namespaced skills. Use the composer’s skill picker and slash menu for the commands available to that session; Elysia leaves managed `elysia-*` commands under the CLI’s ownership.
