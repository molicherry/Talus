# Talus for Codex

[简体中文](README.zh-CN.md) · [Install](#install) · [Name lookup](#optional-automatic-name-lookup) · [Requests](#how-requests-work) · [Update](#update-or-remove)

**Talus for Codex 0.2.1** bundles the [Talus skill](skills/talus/SKILL.md), a file transfer helper and two MCP tools. It runs on Node.js 24+ without an npm install. Check for local marketplace support with `codex plugin --help`. CI uses Codex CLI 0.180.0.

| Task | Use |
| --- | --- |
| List servers, check metrics or issue a small JSON request | `talus_request` |
| Transfer binary files, resume an upload or save a large response | `talus_transfer_setup` and the bundled Node.js helper on the same host |
| Include scoped names when a conversation starts | [Optional hooks](#optional-automatic-name-lookup) |

## Install

Use a trusted terminal on the machine running Codex. From the root of the
Talus checkout or extracted plugin archive, keep both hidden directories
`.agents` and `plugins/codex/.codex-plugin`. Run the following commands.

```bash
codex plugin marketplace add .
codex plugin add talus@talus-plugins
codex plugin list --marketplace talus-plugins
```

Look for `talus@talus-plugins`, `installed, enabled` and the intended **plugin** version. This verifies local installation. The next step verifies access to the Hub.

In **Talus → API Keys**, create a key with the fewest scopes and servers needed.
For a first read-only check, select just `servers:read`. To read monitoring
data, add `metrics:read`. Replace the example with the HTTPS base URL of your
instance, including any reverse proxy prefix, without `/api/v1`.

```bash
node ./plugins/codex/server.mjs configure https://talus.example.com
```

Enter the key at the hidden terminal prompt. Keep it out of chat, command
arguments, environment variables and the plugin directory. Restart Codex or
open a new session. Try a read-only request.

> Use the talus:talus skill and talus_request to fetch my servers and their status. Do not run SSH commands.

A successful response from `GET /api/v1/servers` verifies access even when its list is empty. A service-only key can check `GET /api/v1/services` instead. A public version response or a cached name cannot verify the key.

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

Hub updates and local plugin updates are separate. A UI-only change needs no reinstall. To use the [resumable helper](skills/talus/references/files.md#resume-an-upload) or [command-result checks](skills/talus/SKILL.md#execute-a-command), update the registered marketplace directory first. Keep its original path and both hidden directories. When upgrading from 0.1.0, replace the plugin directory in full because a leftover `plugins/codex/plugin.json` can shadow the new manifest.

```bash
codex plugin add talus@talus-plugins
codex plugin list --marketplace talus-plugins
```

Verify the installed version, review changed hooks and open a new session. Repeat the read-only request. To change only the key, rerun `configure` in the trusted terminal.

### Uninstall

Run the following to remove both the plugin and its local marketplace.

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
