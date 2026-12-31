# Talus for Codex

[简体中文](README.zh-CN.md)

This local plugin bundles the [Talus skill](skills/talus/SKILL.md), its file
transfer helper and two MCP tools. It runs on Node.js 24+ with no npm install.
Use a Codex installation with local marketplace support (`codex plugin --help`).
CI checks the official CLI 0.180.0.

## Install

Use a trusted terminal on the machine running Codex. From the root of the
Talus checkout or extracted plugin archive, keep both hidden directories
`.agents` and `plugins/codex/.codex-plugin`. Run the following commands.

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

## Optional automatic name lookup

In local Codex, review and trust both Talus [hooks](https://developers.openai.com/codex/hooks/)
in `/hooks` (CLI) or **Settings → Hooks** (desktop). Open a new session.
This shares a directory with the model in **every eligible conversation**,
including unrelated projects. Disable both hooks to stop sharing. The MCP
tools work independently if hooks are unavailable or left untrusted.

- `SessionStart` loads the directory at session start or resume.
  `UserPromptSubmit` checks freshness on each prompt. It fetches again after
  five minutes or when the URL or key changes, and skips unchanged results.
  Changes to permissions in Talus can take five minutes to appear.
- The hook only requests `GET /api/v1/servers/summary` (`servers:read`) and
  `GET /api/v1/services` (`services:read`), subject to the key's server limits.
  A missing permission or a slow endpoint can leave one list empty.
  Ask `talus_request` to look up missing or ambiguous targets before acting.
- The model receives up to 4 KiB of names, IDs, service display names and
  visible server associations. The directory excludes connection fields,
  descriptions and guides. Keep secrets out of names. The hook never sends
  your prompt to Talus. Only digests and expiry times are cached in `PLUGIN_DATA`.
  Earlier names can remain in history. Start a new conversation when switching
  accounts or reducing permissions.

## How requests work

- `talus_request` accepts a relative path such as `/api/v1/servers` and returns
  HTTP status, filtered headers and a text body. The request and response
  limits are 1 MiB each. TLS verification is required. Redirects are refused.
- For SSH commands, inspect `exec.outcome`, `exec.exit_code` and truncation flags
  even on HTTP 200. The tool asks compatible Hubs for at most 64 KiB per stream.
  The default transport deadline allows five seconds beyond the SSH budget when
  possible, up to 300000 ms. Explicit deadlines win. After a timeout check remote
  state before retrying.
- `talus_transfer_setup` starts a local broker on demand and returns the paths
  to the helper and its private descriptor. Binary transfers up to 64 MiB need
  a shell that can access the same local socket. The paths expire when the MCP
  process exits. Keep the descriptor private.
  Use the helper's `--output` for larger results and
  [`--upload-state FILE`](skills/talus/references/files.md#resume-an-upload)
  for resumable SFTP transfers. Keep that file private and reuse it after a
  disconnect to check the confirmed offset before sending more bytes.
- The plugin reads `~/.config/talus/codex.json` for each request. Rerun
  `configure` to change credentials. This file is plaintext, owner-only on
  Unix (`0600`), with no symlinks in its path. On Windows restrict the inherited
  ACLs. Processes with the same user's file access can read it. Use a dedicated
  account and restrict access to this directory when stronger isolation is needed.
  This configuration is shared by local Codex profiles using the same home.

## Update or remove

Keep the catalog directory available. Replace the old plugin directory in
full when upgrading from 0.1.0. Its root `plugins/codex/plugin.json` can
shadow the new hidden manifest. Run `codex plugin add talus@talus-plugins`
again, review changed hooks and start a new session.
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
installation, skill and hook discovery and MCP invocation against a local HTTPS fixture.
