# MCP servers and skills

Elysia inherits Claude Code's user registrations and the local registrations for the selected
project. Repository `.mcp.json` registrations keep Claude's own trust and approval rules. View
profile registrations from **MCP** in the rail or Settings. Company sign-in, certificate trust,
model routing and required compression remain managed by the Elysia CLI.

Elysia can add MCP servers to the agent sessions on an environment and hide skills from its
agents. The MCP page shows profile registrations; ask an agent to configure additional app-managed servers. Ask an agent to add a server: it asks you for any key
in a private card, and Elysia keeps the key in its secret store, never in settings.json. You can also edit
the environment's `<elysia-home>/userdata/settings.json` (`~/.elysia/userdata/settings.json` by default)
yourself. Elysia reads the file as soon as it's saved. Agent sessions get the change when they
next start.

If the file isn't valid JSON or holds a value Elysia can't read, Elysia runs on default settings
until the file is fixed. The server log says what it couldn't read.

## MCP servers

Servers go under `mcpServers`, keyed by name. A name starts with a lowercase letter and uses only
lowercase letters, digits, `-` and `_`, up to 48 characters. Otherwise the JSON from a server's docs
works as written. Never put a key or token in this file. Name an environment variable instead, as
`${NAME}`, `${NAME:-default}` or `${env:NAME}`:

```json
{
  "mcpServers": {
    "playwright": { "command": "npx", "args": ["@playwright/mcp@latest"] },
    "github": {
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": { "Authorization": "Bearer ${GITHUB_TOKEN}" }
    }
  }
}
```

Elysia fills in variables when an agent session starts, from the environment Elysia runs in. On
macOS and Linux it also reads them from your login shell, so an `export` in your shell profile works
for the desktop app too. A server that names a variable that isn't set is left out of the session,
and the server log says which variable.

A key an agent saved shows in the file as an empty value with `"valueRedacted": true`. Leave that
line as it is to keep the key. Keys are stored under the server's name, so after renaming a server,
ask an agent to set its keys again. Elysia never changes a value you write: a key typed into the
file stays there in plain text and reaches the server as written.

Set `"enabled": false` on a server to switch it off without removing it. The names `elysia`, `elysia-direct` and
`elysia_direct` are taken by Elysia's own servers.

These servers are added to Claude sessions alongside inherited native registrations. Elysia
does not rewrite Claude's registration files or import account credentials through this path.

## Skills

`"disabledSkills": ["grill-me"]` hides those skills from agents on the environment. Use each skill's
exact name. The setting applies when Elysia starts a Claude session.

## Per project

Ask an agent to add a server for one project only, or to switch one off there. Select the project
in **Settings → Tools** to see the servers it adds, edit or remove one, or sign in to or out of it. In the
file, `projectSettingsOverrides`, keyed by project id, changes these for one project:

```json
{
  "projectSettingsOverrides": {
    "<project id>": {
      "mcpServers": {
        "linear": { "enabled": false },
        "tracker": { "command": "tracker-mcp" }
      },
      "disabledSkills": { "grill-me": false, "prepare-pr": true }
    }
  }
}
```

A server with a command or URL is added to the project, replacing an environment server of the same
name. One with only `"enabled"` switches an environment server off or on for the project. Under
`disabledSkills`, `true` hides a skill in the project and `false` brings back one the environment
hides.
