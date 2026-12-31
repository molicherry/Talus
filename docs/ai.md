# Connect AI tools to Talus

[Home](../README.md) · [简体中文](ai.zh-CN.md) · [Permissions](#create-an-api-key) · [Commands](#check-command-results) · [SFTP](#resume-an-upload) · [Troubleshooting](#troubleshooting)

Use **one** integration per host. Both plugins bundle the [complete Talus skill](../skills/talus/SKILL.md), host tools and file helper. Other clients can load the skill with a local credential broker.

| Host | Setup | Are names added to the model's context? |
| --- | --- | --- |
| Codex | [Install from the local marketplace](../plugins/codex/README.md#install) | Only after [reviewing and trusting the hooks](../plugins/codex/README.md#optional-automatic-name-lookup). The tools also work on demand. |
| DeepSeek Harness | [Install into a DSH profile](../plugins/dsh/README.md#install) | [On by default](../plugins/dsh/README.md#automatic-name-lookup) when runtime context is allowed and the agent can use `talus_request`. |
| Other tools with Node.js 24+ | [Standalone setup](#standalone-setup) | Query the inventory explicitly. |

## What the model sees

Automatic lookup reads `GET /api/v1/servers/summary` and `GET /api/v1/services` independently, within the key's permissions. The directory is limited to 4 KiB of names, IDs, service display names and visible associations. It excludes connection details, descriptions and usage guides. Names may appear in **any eligible conversation** and remain in its history. Disable lookup for sensitive inventories.

Changes may take five minutes to appear. Missing entries, duplicate names or a recent permission change warrant a fresh lookup. Verify the returned ID before acting. After switching accounts, start a new session.

## What to update

| Change or symptom | Update or check |
| --- | --- |
| Dashboard layout, navigation or documentation only | No plugin upgrade is required for these changes. Deploy the Hub to get UI changes. |
| Want structured `exec.outcome`, `--check-exit` or `--upload-state` | Refresh the [Codex plugin](../plugins/codex/README.md#update-or-remove), [DSH plugin](../plugins/dsh/README.md#update-or-remove) or the complete standalone skill including the broker. Restart the affected host process. |
| Want smaller retained output per command | The client requests `output_stream_limit`. The Hub must support it. Older Hubs may ignore the field. |
| Want resumable uploads | Use a current helper and broker with a Hub exposing `/sftp/uploads/*`. Grant `files:write`. Existing one-shot uploads cannot be converted mid-transfer. |
| Only the key changed | Update the host credential, then verify the connection. Reinstalling a plugin does not rotate a key. |

This checkout identifies the Talus plugins as [Codex 0.2.1](../plugins/codex/.codex-plugin/plugin.json) and [DSH 0.3.1](../plugins/dsh/package.json). These are plugin versions. A Hub upgrade does not update a local installation. Check the deployed `/api/v1/version` and [release history](https://github.com/molicherry/Talus/releases) separately from the code on `main`.

## Create an API key

1. Use an [HTTPS endpoint](deployment.md#https-and-reverse-proxy-access) trusted and reachable by the **plugin or broker host**. Keep the reverse-proxy path prefix, omit `/api/v1` and avoid redirects. The host verifies certificates and adds `X-API-Key` only for the configured destination.
2. For SSH tasks, add the server and [verify its host key](operations.md#ssh-routes) as an administrator. For service access, [register the service](operations.md#service-relay) first.
3. Open **API Keys**. Create a dedicated key, choose the smallest scope set and restrict it to the intended servers. Start with `servers:read` on a single server. Enter the key only in the host's credential form or hidden terminal prompt.

> **Check both permissions and server scope.** The default set includes `servers:exec` and `servers:terminal` as well as `servers:read`, `metrics:read`, `credentials:read` and `services:read`. Leaving the server list unrestricted grants access to **all servers**. A key with shell access can use the SSH account's file permissions independently of SFTP scopes.

| Task | Scopes for the workflow |
| --- | --- |
| Find a server, then read metrics | `servers:read` and `metrics:read` |
| Look up services or their usage guides | `services:read` |
| Discover and call a registered service | `services:read` and `services:relay` |
| Find a server and execute a command | `servers:read` and `servers:exec` |
| Browse, stat, download or read text | `files:read` |
| Upload, resume, check upload status, abandon your upload, create directories, rename or save text | `files:write` |
| Delete a file, link or empty directory | `files:delete` |
| Add or update a server | `servers:write`. Add `credentials:read` for credential metadata and `servers:read` for discovery. |

Use `servers:read` for file target discovery too. The helper handles HTTP, while interactive terminals use [WebSocket](operations.md#terminal-protocol). Route changes, host-key trust, credential and service management, settings, usage logs and key management require a signed-in administrator. See the [complete scope reference](../skills/talus/SKILL.md#authentication-and-permissions).

### Change access or rotate a key

- **Edit permissions** preserves the key value. New requests use the new scope. Already authorized requests may finish. Talus closes connected and pending terminals for that key.
- **Rotate key** invalidates the old value immediately and disconnects its terminals. ID, owner, name, scopes and server selection stay the same. Update the host credential. If the response is lost, refresh the list and privately verify the current value before considering any retry.
- Both writes require an administrator JWT and commit with their audit event. Use the decimal string `permissions_revision` from the list as `expected_revision`. Reload after a 409 conflict.

| Endpoint | Contract |
| --- | --- |
| `PATCH /api/v1/api-keys/{id}` | Include `scopes`, `server_ids` or both. Omitted fields stay unchanged. `server_ids: []` explicitly grants all servers. Nulls, empty scopes and unknown scopes are rejected. |
| `POST /api/v1/api-keys/{id}/rotate` | Send `expected_revision`. The private `no-store` response includes `data.key` and `data.api_key`. Rotation advances the revision without changing `permissions_updated_at`. |

Upgrades preserve existing grants and hash-only keys. Rotation makes an old hash-only key recoverable under its new value. A database that entirely lacks the scopes column receives the historical six-scope baseline. Existing null or empty scopes stay restricted. Deleted server IDs never broaden access. Review key IDs flagged at startup for missing `services:read`. That grant is no longer added automatically. [Upgrade safeguards](deployment.md#upgrade-the-hub)

## Standalone setup

Skip this section for Codex and DSH. Install the **entire** [skills/talus](../skills/talus/) directory including `scripts/` and `references/`. Keep credentials outside that directory and outside the AI workspace. Run the next two commands **yourself in a trusted host terminal**. Substitute your actual paths and HTTPS URL.

```bash
node /absolute/path/to/talus/scripts/broker.mjs configure \
  --url https://talus.example.com --config "$HOME/.config/talus/standalone.json"
```

Enter the API key at the hidden prompt. The broker needs an interactive terminal for input and standard error. Keep the following process running.

```bash
node /absolute/path/to/talus/scripts/broker.mjs \
  --config "$HOME/.config/talus/standalone.json"
```

Pass only the **printed descriptor path** and the **request script path** to the AI execution environment. Never share the contents of the descriptor or private configuration. Replace the example paths below.

```bash
export TALUS_BROKER='/path/printed/by/the/broker'
export TALUS_REQUEST='/absolute/path/to/talus/scripts/request.mjs'
```

- Requests use a local Unix socket or Windows named pipe. A cloud worker needs a broker it can reach in its own environment. A path on your laptop alone cannot connect it.
- The owner-only JSON configuration has just `url` and `apiKey`. Use a regular file up to 64 KiB with no symlinks in the path, mode `0600` on Unix and a nonempty key of visible ASCII characters without spaces. Windows uses inherited ACLs. File permissions do not encrypt credentials or isolate processes sharing the same user. Use separate accounts or stronger host isolation where needed.
- Repeat `configure` privately when credentials change. The broker rereads them on each request. After restarting it, supply the newly printed descriptor path. The descriptor carries a local access token. Treat it and upload state as private.
- The bundled tools ignore legacy `TALUS_URL` and `TALUS_API_KEY` variables. The Hub's `.env` and `AGENT_HUB_URL` serve other purposes.

## Verify the connection

In either plugin try this read-only request.

> Use the Talus skill and talus_request to list authorized servers and their status. Report the IDs you actually received. Do not execute SSH commands.

For a standalone installation, run the following in the environment with the two paths above.

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/version
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers
```

Version is public. Only a successful protected request verifies access. `{"data":[]}` is a valid empty list. For a service-only key use `/api/v1/services`. A cached name or a description of a request alone cannot verify connectivity.

## Check command results

Replace **7** throughout the examples with an authorized server ID. If you use a plugin, set the two paths in the **same shell invocation** as the helper. These variables contain paths only.

- In [Codex](../plugins/codex/README.md#how-requests-work), call `talus_transfer_setup`. Set `TALUS_REQUEST` and `TALUS_BROKER` to the two quoted paths it returns. Request new paths if the MCP process restarts.
- In the [DSH host shell](../plugins/dsh/README.md#configure-in-the-plugin-page), run `export TALUS_REQUEST="$DSH_TALUS_HELPER" TALUS_BROKER="$DSH_TALUS_BROKER"` before each example.

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method POST --path /api/v1/servers/7/exec \
  --json '{"command":"whoami","timeout":60,"output_stream_limit":8192}' \
  --check-exit
```

| Signal | Interpretation |
| --- | --- |
| HTTP 200 | Read `data.exit_code`, `stdout_truncated` and `stderr_truncated`. The plugins also expose `exec.outcome` and `exec.exit_code` when available. A nonzero exit means failure. |
| Helper exit 3 with `--check-exit` | Remote command failed. The JSON response is preserved. Without this flag HTTP success can still exit 0 locally. |
| Helper exit 1, 2, 124 or 130 | Client or invalid response, HTTP error, client timeout or interruption respectively. Distinguish these from a remote `data.exit_code`. |
| Timeout, cancellation, lost response, 499, 502 or 504 | **Outcome unknown.** Check the job, logs and target before retrying. A daemon may still be working. A later successful probe proves only current connectivity. |

- The Hub timeout includes SSH setup. Defaults are 30 seconds and a 300-second maximum. The client budgets at least 30 seconds, adding five seconds to the requested timeout up to 300 seconds. A 240-second request gets 245000 ms. An explicit `timeout_ms` or `--timeout-ms` overrides the client default. A host or proxy may stop earlier.
- For text tools and helper stdout the client requests at most 64 KiB per stream. The text response limit is 1 MiB. For a larger result select `--output FILE --check-exit` **before** execution. This stores the JSON response. Hub limits still apply. Raw API requests may lower `output_stream_limit`, omit it or send zero for the server default. Negative values are invalid.
- Limit searches by bytes as well as lines. A single minified line may exhaust the response. Avoid large Base64 arguments. For approved long work use a job runner or the [private log and polling example](../skills/talus/references/exec.md). Never replay a write to recover its output.

## Resume an upload

Use SFTP for file bytes. This example requires `files:write`, a local `data.bin` and a writable remote directory. Choose a fresh private directory **once per upload**, outside the checkout. Stop if creation fails. Keep its path for recovery.

```bash
umask 077
state_dir="$(mktemp -d "$HOME/talus-upload.XXXXXXXX")" &&
  printf '%s\n' "$state_dir"
```

Start with `--upload-state` on the **first** attempt. Keep the same state path if you need to resume.

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method POST --path /api/v1/servers/7/sftp/upload \
  --query 'path=/home/deploy/data.bin' --query 'overwrite=false' \
  --data-file ./data.bin --upload-state "${state_dir:?}/upload.json"
```

After an interruption, if the saved state exists, check the confirmed offset. In a new shell set `state_dir` to the previous directory first.

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method POST --path /api/v1/servers/7/sftp/uploads/status \
  --upload-state "${state_dir:?}/upload.json"
```

- If incomplete, repeat **only the upload command**. Keep the same Hub, key, server, SSH route, destination, overwrite choice and file content. The helper asks for the actual offset and sends sequential 512 KiB chunks. A normal upload without a state file starts a one-shot transfer.
- Each resumable exchange defaults to 120 seconds, including final verification. `--timeout-ms 300000` can raise that per-request client limit. The full file limit is 64 MiB. Publication requires a matching SHA-256. A confirmed finish removes the local state. If `completed:true` is reported, the file was already published.
- Avoid simultaneous transfers on the same server. On `429 sftp_busy` let the previous operation finish. If no state was saved, inspect the target before starting again. For expired tickets or cleanup see [upload recovery](../skills/talus/references/files.md#resume-an-upload).

### File API

All paths use `/api/v1/servers/{id}/sftp`. JWT users and scoped API keys must use a trusted SSH route. Binary uploads use raw bytes. For a download use a fresh local destination and keep the ETag for `If-Range`.

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers/7/sftp/entries --query 'path=/home/deploy'
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers/7/sftp/download \
  --query 'path=/home/deploy/data.bin' --output downloaded.bin --headers-output downloaded.headers
```

Check `truncated` on listings. Verify length, checksum or ZIP integrity after a download. Remote reads can fail after headers. Use content versions for text edits. Usage logs omit file contents, upload tickets and remote path strings. See [all 15 endpoints](../skills/talus/references/files.md#endpoints), [browser limits](operations.md#edit-and-publish-safely) and the [monitoring API](../skills/talus/references/metrics.md).

## Call a registered service

Discover existing integrations before using SSH to manage a service. The service only needs to be reachable from the Hub.

1. `GET /api/v1/services` lists allowed services. Use `?server_id=7` for a specific server.
2. `GET /api/v1/services/{id}` returns its full `usage_guide`. In the Web UI document allowed endpoints, placeholder names, required headers and examples. Keep secret values out of the guide.
3. `POST /api/v1/services/{id}/relay` forwards the approved call. Follow the [placeholder and streaming rules](operations.md#service-relay). The response carries the upstream status and body directly.

## Troubleshooting

| Symptom | Check first |
| --- | --- |
| Tool missing | Enable the plugin in the right host or profile, verify Node.js is on PATH and open a new session. For standalone installs keep the entire skill directory. |
| Names missing | Verify both read scopes, the server restriction and the host's lookup settings. Query live if the cache may be stale. |
| Broker unavailable | Start it on the execution host and supply the current descriptor path. Keep the credential file private. |
| DSH cannot save a key | Open the DSH page via HTTPS or localhost in a secure browser context. |
| TLS or connection error | Check the URL, certificate chain, DNS and reachability from the broker host. Keep verification enabled. |
| 401 or 403 | Check key validity and target instance, then scope, server selection and administrator-only restrictions. Reading a service does not grant relay access. |
| Untrusted or changed host key | Verify the fingerprint independently and confirm it in the [console](operations.md#ssh-routes). |
| Repeated SSH failures | Stop bursts against that server, back off and check current connectivity with one small read-only probe. Preserve `error.reason` and `request_id` when available. |
| Stale metrics | Check [deployment, contact, collection and freshness](operations.md#monitoring) independently. |
