# Talus for Codex

[简体中文](README.zh-CN.md)

This local plugin bundles the [Talus skill](skills/talus/SKILL.md), its file
transfer helper and two MCP tools. It runs on Node.js 24+ with no npm install.
Use a Codex installation with local marketplace support (`codex plugin --help`).
CI checks the official CLI 0.180.0.

## Install

Use a trusted terminal on the machine running Codex. From the root of the
Talus checkout or extracted plugin archive, keep the hidden `.agents` directory
alongside `plugins` and run:

```bash
codex plugin marketplace add .
codex plugin add talus@talus-plugins
codex plugin list --marketplace talus-plugins
```

In **Talus → API Keys**, create a key with the fewest scopes and servers needed.
For a first read-only check, select just `servers:read`. To read monitoring
data, add `metrics:read`. Replace the example with the HTTPS base URL of your
instance, including any reverse proxy prefix, without `/api/v1`:

```bash
node ./plugins/codex/server.mjs configure https://talus.example.com
```

Enter the key at the hidden terminal prompt. Keep it out of chat, command
arguments, environment variables and the plugin directory. Restart Codex or
open a new session. Try asking:

> Use the talus:talus skill and talus_request to list my servers and their status.

If tools are missing, check that the plugin is enabled, `node` is on Codex's
PATH, and your administrator allows local plugins and stdio MCP servers.

## How requests work

- `talus_request` accepts a relative path such as `/api/v1/servers` and returns
  HTTP status, filtered headers and a text body. The request and response
  limits are 1 MiB each. TLS verification is required. Redirects are refused.
- `talus_transfer_setup` starts a local broker on demand and returns the paths
  to the helper and its private descriptor. Binary transfers up to 64 MiB need
  a shell that can access the same local socket. The paths expire when the MCP
  process exits. Keep the descriptor private.
- The plugin reads `~/.config/talus/codex.json` for each request. Rerun
  `configure` to change credentials. This file is plaintext, owner-only on
  Unix (`0600`), with no symlinks in its path. On Windows restrict the inherited
  ACLs. Processes with the same user's file access can read it. Use a dedicated
  account and restrict access to this directory when stronger isolation is needed.
  This configuration is shared by local Codex profiles using the same home.

## Update or remove

Keep the catalog directory available. After updating it, run
`codex plugin add talus@talus-plugins` again and start a new session.
To uninstall the plugin and remove its local catalog:

```bash
codex plugin remove talus@talus-plugins
codex plugin marketplace remove talus-plugins
```

Uninstalling preserves the private configuration. If retiring access, revoke
the key in Talus and remove its configuration file.

## Development

In the full Talus checkout, edit `skills/talus/` for shared behavior and
`plugins/codex/scripts/skill-configuration.md` for Codex instructions.
Regenerate the bundled skill, icon and license with
`node plugins/codex/scripts/sync-skills.mjs`. Use `--check` to detect drift.
Run `node --test tests/talus-codex.test.mjs` with OpenSSL available.
Set `TALUS_CODEX_CLI` to the absolute executable path to include an isolated
installation, skill discovery and MCP invocation against a local HTTPS fixture.
