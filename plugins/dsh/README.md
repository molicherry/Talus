# Talus for DeepSeek Harness

[简体中文](README.zh-CN.md) · [Install](#install) · [Configure](#configure-in-the-plugin-page) · [Verify](#verify) · [Name lookup](#automatic-name-lookup) · [Update](#update-or-remove)

`dsh-plugin-talus` 0.3.1 bundles the [Talus skill](skills/talus/SKILL.md), credential broker, transfer helper and API references. It runs independently of the rest of the Talus repository. If you install from a directory, keep that linked directory in place.

| Task | Use |
| --- | --- |
| Choose an instance or change a key | [Plugins → Talus](#configure-in-the-plugin-page) in the target profile |
| List servers, check metrics, run commands or call a service | [`talus_request`](#requests-and-file-transfers) |
| Transfer binary files, resume uploads or save large responses | [Bundled helper](skills/talus/references/files.md) in the DSH host shell |
| Control whether the model receives names automatically | [Automatic name lookup](#automatic-name-lookup) in that profile |

## Requirements

- Node.js `^24.22.3 || >=26.13.1`. Tested with DSH 0.4.0-rc.2. The [manifest](package.json) declares `engines.dsh` as `~0.4.0-rc.2`. DSH's plugin API is still in preview.
- A Talus HTTPS URL reachable from the DSH host, with a trusted certificate. Certificate verification is required.
- A dedicated key with only the [scopes](skills/talus/SKILL.md#authentication-and-permissions) and servers you need. For the first read-only check select just `servers:read` and one server.

## Install

Choose the profile you actually use. From the Talus repository root, install into `web` with the following commands.

```bash
npm ci --ignore-scripts --prefix ./plugins/dsh &&
  dsh plugin --profile web add ./plugins/dsh
```

| Profile | Setup |
| --- | --- |
| `web` | Recommended for interactive configuration. Installation applies to the selected profile only. |
| `desktop` | Start Desktop once to initialize the profile, quit it fully, install with `--profile desktop` and relaunch. |
| `headless` | DSH 0.4 disables the credentials service here by default. Enable a credentials provider and set the instance URL and key first. |

Directory installs create a link. For a separate source copy, replace both occurrences of `./plugins/dsh` with its absolute path. The third-party plugin interface also accepts a local absolute path. For an extracted directory without a lockfile, run `npm install --omit=dev --ignore-scripts` in it first. You can also [install the archive directly](#maintain-and-distribute).

Restart the target profile and verify that the Talus component is running. Some DSH SDKs declare other host services as peers, so pnpm can report indirect peer warnings. Keep the `talus` entry ID when editing the profile patch. The settings panel depends on it.

## Configure in the plugin page

1. Open DSH over HTTPS or a loopback address such as `localhost`. Remote HTTP pages lack the secure browser context needed to save credentials.
2. Open **Plugins → Talus** and enter the **Talus URL** first, for example `https://talus.example.com`. Keep any reverse proxy path prefix. Omit `/api/v1`, user information, query and fragment.
3. Enter the dedicated key from **Talus → API Keys** in **API key** and save. Changes apply to subsequent requests immediately. The plugin starts its own host broker. Keep the key out of chat, the workspace and the model's shell.

The field never displays a stored key. Leave it blank to keep the key for the same URL. To remove it, select **Clear saved API key** and save. Editing the address clears unsaved input. A new destination needs its own key. See [in-plugin help](docs/DETAIL.md).

## Verify

Check that the current agent can use the `talus` skill. Try this read-only request.

> Use the talus skill and talus_request to fetch my accessible servers and their status. Do not run SSH commands.

A successful `GET /api/v1/servers` verifies access even if the list is empty. With a service-only key, request `GET /api/v1/services` and read a selected service guide. The plugin listing and cached names alone cannot confirm access.

## Automatic name lookup

**Include server and service names in model context** (`resourceContext`) is on by default in **Plugins → Talus**. Clear it and save to opt out, even before entering a key. DSH must allow optional runtime context and expose `talus_request` to the agent. This affects **every eligible conversation** in the profile, including unrelated chats.

- On first use, the plugin requests `GET /api/v1/servers/summary` (`servers:read`) and `GET /api/v1/services` (`services:read`) in parallel. Both lists respect the key's server restrictions. A slow or denied request can leave only one list available.
- The directory contains up to 4 KiB of names, IDs, service display names and visible server associations. It excludes connection fields, descriptions and guides. Names can remain in history. Keep secrets out of them and open a new conversation when changing accounts.
- Each session caches the directory for five minutes and refreshes on next use. Renames and permission changes made elsewhere can take that long to appear. Saving a new URL or key clears the cache. Ask `talus_request` for a fresh lookup if a name is missing or ambiguous. Verify the target, permissions and required confirmations before acting.

## Requests and file transfers

`talus_request` requires a relative `path` and accepts optional `method`, `json`, `headers` and `timeout_ms`. It returns `status`, filtered `headers` and a string `body`. The host adds `X-API-Key` only to the configured HTTPS destination and refuses redirects.

| Scenario | Guidance |
| --- | --- |
| Text or JSON | Request and response bodies are limited to 1 MiB each. Use the helper's `--json-file` for larger requests and `--output` for larger results. |
| SSH commands | Check `exec.outcome`, `exec.exit_code` and truncation flags even on HTTP 200. The tool asks compatible Hubs to retain at most 64 KiB per stream. After a timeout, check remote state first. The helper never retries SSH commands automatically. |
| Deadlines | The tool normally defaults to 30000 ms with a 300000 ms ceiling. For SSH commands it allows five seconds beyond the requested budget where possible. Explicit deadlines take precedence. |
| Binary files | Upload with `--data-file` and download with `--output`. To [resume an upload](skills/talus/references/files.md#resume-an-upload), specify `--upload-state FILE` on the first attempt. Keep that file private. The helper checks the remote offset before resuming and reports success after SHA-256 verification and publication. |

Run the transfer helper on the **DSH host**. `talus_request` does not accept local file paths. Map both host paths in the same shell invocation as each example.

```bash
export TALUS_BROKER="$DSH_TALUS_BROKER"
export TALUS_REQUEST="$DSH_TALUS_HELPER"
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" --path /api/v1/servers
```

These path variables contain no API key. The helper connects over a local Unix-domain socket or Windows named pipe. On Windows the pipe and descriptor rely on inherited ACLs. The plugin does not set or verify a dedicated pipe ACL. Restrict access to the account and temporary directory.

## Credential storage and migration

DSH's credentials service stores keys by instance URL. You can keep using a key already stored for that address in the same credential store. Re-enter any key previously kept in plugin settings once. Saving clears the legacy field. You can still edit old HTTP addresses and clear their keys. Switch to HTTPS before making requests.

The default `credentials-local` provider uses local files with `0600` permissions on Unix and file ACLs on Windows. Processes sharing the same OS account may read those files. For stronger isolation use an OS keychain provider or separate OS accounts.

The plugin ignores legacy fields and the default provider's environment and dotenv fallbacks, including after clearing a key. `TALUS_URL`, `TALUS_API_KEY` and direct authenticated `curl` requests belong to older external clients. The Hub's deployment `.env` does not configure the plugin.

## Update or remove

A Hub upgrade does not update the plugin in a DSH profile. A console-only change needs no reinstall. For [command checks](skills/talus/SKILL.md#execute-a-command) or [resumable uploads](skills/talus/references/files.md#resume-an-upload), update the plugin, helper and broker together. To change only the key, save it in the plugin page.

Fully stop the target profile. Run these commands from the updated checkout, replacing `web` in both places with the intended profile.

```bash
npm ci --ignore-scripts --prefix ./plugins/dsh &&
  dsh plugin --profile web remove dsh-plugin-talus &&
  dsh plugin --profile web add ./plugins/dsh
```

Without a lockfile, use the dependency command in [Install](#install). For an archive, remove the old package and install the new archive as shown below. After restart review [credential migration](#credential-storage-and-migration) and [verify access](#verify).

### Uninstall

Stop the target profile. Replace `web` in both commands if needed.

```bash
dsh plugin --profile web remove dsh-plugin-talus &&
  dsh plugin --profile web list dsh-plugin-talus --depth 0
```

The package should disappear from the profile's direct dependencies. A directory install can leave a symbolic link under `node_modules`. Restart the profile and check that `talus_request` is gone. If retiring access, revoke the key in Talus.

## Maintain and distribute

Edit the shared source in `skills/talus/`. The sync script copies the skill, icon and license, then adds DSH instructions to the bundled copy. Run these commands from `plugins/dsh/` in a full Talus checkout.

```bash
npm ci --ignore-scripts &&
  npm run sync-skills &&
  npm run check-skills &&
  npm test &&
  npm pack
```

`npm test` uses a test environment. [Verify](#verify) your deployment separately. `npm pack` creates `dsh-plugin-talus-0.3.1.tgz`. This package has not been published to npm. Install the archive by absolute path and DSH handles runtime dependencies.

```bash
dsh plugin --profile web add /absolute/path/dsh-plugin-talus-0.3.1.tgz
```

The archive includes the [file reference](skills/talus/references/files.md) and [monitoring reference](skills/talus/references/metrics.md). The skill provider loads only the bundled `skills/` directory with no file watcher. After changing the skill, sync the files, reinstall the complete plugin and restart the profile.
