# System settings and deployment variables

[Home](../README.md) · [简体中文](system-settings.zh-CN.md) · [Deployment](deployment.md) · [Editable settings](#editable-settings) · [Settings API](#settings-api)

Open **System settings** (`/settings`) as an administrator. For each key Talus uses the first available value in this order.

1. An override saved in the database, including an explicit `false` or empty string where permitted.
2. The environment of the running Hub process.
3. The application's built-in default.

## Why a change may be missing

| What changed | What to do |
| --- | --- |
| Saved a setting in the console | Check its source, saved value, effective value and apply mode. See [the table below](#editable-settings). |
| Saved a capacity setting | Restart the Hub to allocate resources again. Use `docker compose restart hub`. |
| Edited a mapped variable in `.env` | Run `docker compose up -d --no-deps --wait hub` to recreate the container. A plain restart reuses the existing environment. |
| The environment changed but a saved value still wins | Select **Use deployment configuration** for that item and save. This removes its override and exposes the environment value or built-in default. |
| Changed an agent setting | Check each node's deployment and collection status in [Monitoring](operations.md#monitoring). The Hub may accept a setting before all nodes receive it. |

Commands above assume the source Compose file. For the [published image example](examples/docker-compose.prod.yml) add `-f docker-compose.prod.yml` immediately after `docker compose`.

For example, if the deployment supplies `MONITOR_INTERVAL=7` and you save `10` in the console, changing the environment to `9` and recreating the Hub leaves the interval at 10 seconds. Restoring the deployment value and saving changes it to 9 seconds.

A save commits settings and audit details together. A failure leaves the running configuration intact. If another tab saves the same revision first, copy your draft before reloading. Reloading discards the draft.

Other instances poll `revision` every five seconds. A read or validation failure keeps the previous valid snapshot, with a warning on the first failure and every minute until recovery. Recovery is logged. Use the API for normal writes. An emergency database repair must update the document and increment its revision in one transaction, guarding against concurrent changes.

## Editable settings

The 19 keys below can be set in either the console or the deployment. Ranges apply to console saves. Use the same ranges for environment values, which retain legacy parsing behavior.

| Key | Default and allowed values | Console group | Takes effect |
| --- | --- | --- | --- |
| `AGENT_HUB_URL` | Empty. Node-reachable HTTPS URL without credentials, query or fragment | Monitoring | After synchronization on each node |
| `MONITOR_INTERVAL` | `5`, 1–60 seconds | Monitoring | After the agent receives the interval |
| `AGENT_ALLOW_HTTP` | `false` | Monitoring → Advanced | After agent sync. Reserve HTTP for trusted private or test networks. |
| `SSH_TIMEOUT` | `10`, 1–300 seconds | SSH | New connections. A connection test still has at most 10 seconds. |
| `SSH_MAX_IDLE` | `300`, 1–86400 seconds | SSH → Advanced | Next idle eviction. Active leases continue. |
| `EXEC_TIMEOUT` | `30`, 1–300 seconds, at most `EXEC_TIMEOUT_MAX` | Command execution | New commands, including connection time |
| `EXEC_TIMEOUT_MAX` | `300`, 1–300 seconds, at least `EXEC_TIMEOUT` | Command execution → Advanced | Upper bound for new requests |
| `EXEC_OUTPUT_LIMIT` | `8388608`, 1–8388608 bytes | Command execution → Advanced | Combined stdout and stderr retained per new operation |
| `EXEC_OUTPUT_STREAM_LIMIT` | `4194304`, 1–4194304 bytes, at most the combined limit | Command execution → Advanced | Retained bytes per stream for new operations |
| `USAGE_LOG_RETENTION_DAYS` | `30`, 1–36500 days | Data retention | Future writes and cleanup. Shortening needs confirmation. |
| `USAGE_LOG_SENSITIVE_RETENTION_DAYS` | `90`, 1–36500 days | Data retention | Sensitive actions, deletions and settings changes. Shortening needs confirmation. |
| `METRICS_RETENTION_ENABLED` | `false` | Data retention → Advanced | Next cleanup. Dry run still prevents deletion. |
| `METRICS_RETENTION_DRY_RUN` | `true` | Data retention → Advanced | Deletion needs retention enabled, dry run off and explicit confirmation. |
| `LOGIN_RATE_LIMIT` | `10`, 1–10000 attempts per IP per minute | Login protection | Next login request. Counts in the current window persist. |
| `LOG_LEVEL` | `info`, one of `debug`, `info`, `warn`, `error` | Application logs | Immediately |
| `LOG_FORMAT` | `json` or `text` | Application logs → Advanced | Immediately for structured application logs |
| `DB_MAX_OPEN_CONNECTIONS` | `32`, 12–10000 | Capacity | **Hub restart** |
| `USAGE_LOG_WRITE_CONCURRENCY` | `4`, 1–10000 | Capacity | **Hub restart**. Also bounded by the database connection budget. |
| `USAGE_LOG_ACTIVE_LIMIT` | `4096`, 1–1000000 | Capacity | **Hub restart** |

### Capacity and operations in progress

- `DB_MAX_OPEN_CONNECTIONS` counts PostgreSQL connections per Hub. When all are busy, new work waits. Budget for every process, maintenance and PostgreSQL's own limit.
- `USAGE_LOG_ACTIVE_LIMIT` counts operations tracked in memory. `USAGE_LOG_WRITE_CONCURRENCY` limits concurrent log writes while leaving connections for other work.
- Each SSH operation keeps its original snapshot. The optional command timeout uses the default when blank and cannot exceed the configured maximum.
- Changing the agent address or interval triggers synchronization. An outdated installation is cancelled and rolled back before retrying. Clearing the address stops automatic installation and updates. Installed agents and historical metrics remain.

### Retention

Metric cleanup defaults to a dry run. Eligible data must be older than 35 days and satisfy aggregation requirements. The window is fixed. Extending retention cannot recover deleted data.

`retention_at` starts the retention clock. It records normal completion, completion of crash recovery, or the original event time for imported audit summaries. Cleanup adds the retention period once and skips active operations. Usage summaries for `settings.update` remain for at least 90 days, or longer under a longer sensitive-log policy. The usage cleaner leaves full change records in `audit_events` intact.

## Deployment-only values

| Variable | Default | Where it belongs |
| --- | --- | --- |
| `DATABASE_URL` | Required | Hub database connection string. Compose builds it from `DB_PASSWORD`. |
| `VPSMANAGER_MASTER_KEY` | Required | Hub credential encryption key. Keep the original for migrations and restores. |
| `JWT_SECRET` | Required | Hub signing secret for login and related session credentials |
| `BOOTSTRAP_TOKEN` | Empty, setup disabled | Independent random 32–256 byte value. Clear after setup and recreate the container. Existing accounts keep working. |
| `PORT` | `8080` | Standalone listener or the published host port in Compose. The container listens on 8080. |
| `AGENT_ARTIFACTS_DIR` | `/usr/local/bin` | Mount the matching manifest and all three [required agents](releasing.md#required-agent-artifacts). |
| `TRUST_PROXY` | `false` | Enable only behind a [trusted proxy](deployment.md#https-and-reverse-proxy-access) that overwrites forwarded client addresses. |
| `STATIC_DIR` | Empty for standalone, `/static` in the images | Hub directory containing the frontend build |
| `DB_PASSWORD` | Required in Compose | Initial PostgreSQL password and input to the Hub URL. Editing this alone will not rotate a password in an existing database. |
| `USAGE_LOG_LEGACY_WRITERS_DRAINED` | `false` | [Legacy usage backfill](#legacy-usage-backfill) |
| `SYSTEM_SETTINGS_IGNORE_INVALID_OVERRIDES` | `false` | Strict Boolean for [startup recovery](#recover-invalid-overrides) |
| `MONITOR_TOLERATED_ROUNDS` | `1` | Deprecated compatibility variable |
| `MONITOR_ALLOWED_LATENCY_SECONDS` | `0` | Deprecated compatibility variable |

Both [source](../docker-compose.yml) and [image](examples/docker-compose.prod.yml) examples pass all 19 settings, secrets, proxy and recovery switches. Extra directories, a different database URL or compatibility variables must be wired into the process environment or the service's `environment` section with matching mounts. Unmapped `.env` entries stay outside the container.

Resident agents use a 45-second contact timeout and a freshness window of three sampling intervals with a minimum of 15 seconds. The deprecated variables do not change these thresholds.

### Legacy usage backfill

`USAGE_LOG_LEGACY_WRITERS_DRAINED=true` asserts that **all legacy writers and their transactions have stopped**. The Hub cannot verify that assertion. New installations without historical logs need no action.

After stopping the old instances and draining transactions, set the flag and recreate the Hub to allow resumable import. Settings shows waiting, pending, completed or unavailable. Remove the flag and recreate the Hub after confirmed completion. Do not assert it just to dismiss a notice.

### Recover invalid overrides

Startup checks non-overridable fields, agent artifacts and the master key, prepares the schema and migrations, then merges the saved document and validates the result. A saved value can resolve a cross-field error such as `EXEC_TIMEOUT_MAX < EXEC_TIMEOUT`. An invalid final configuration stops startup before HTTP and background services start.

1. Find the failing `revision` and `key` in the logs. Values are omitted. Confirm the deployment configuration alone is valid and suspend other settings writes.
2. Set `SYSTEM_SETTINGS_IGNORE_INVALID_OVERRIDES=true` and recreate the Hub. A failed document validation bypasses the **entire** saved document for this startup. Valid overrides still apply. Database outages and invalid deployment values still block startup.
3. Review **all** fields on the recovery page before saving. The database document remains untouched until this save replaces it with a revision check and an audit record.
4. Remove the switch, recreate the Hub and check effective values on each instance. During normal operation an invalid newer revision leaves the last valid snapshot active.

## Build and image selection

| Variable | Purpose |
| --- | --- |
| `VERSION` | Source Docker build argument for Hub, agent and UI version. Defaults to `dev`. |
| `TALUS_VERSION` | GHCR tag in [the image example](examples/docker-compose.prod.yml), default `latest` |
| `GOPROXY` | Docker build argument for Go module downloads |
| `NPM_REGISTRY` | Docker build argument for npm downloads |
| `TARGETOS` and `TARGETARCH` | Target platform supplied by BuildKit |
| `VITE_APP_VERSION` | Frontend build version, injected from `VERSION` in Docker |
| `VITE_API_BASE_URL` | Frontend build setting for a separate API origin. Defaults to the same origin. Agents use `AGENT_HUB_URL`. |

## Settings API

Use an administrator JWT in `Authorization: Bearer <JWT>`. API keys, including wildcard keys, and non-administrators cannot read or write settings.

`GET /api/v1/settings` returns `data.revision`, `data.settings` and read-only migration status. Each item includes `key`, `value`, `effective_value`, `fallback_value`, `source`, `fallback_source` and `restart_required`. Sources are `database`, `environment` or `default`. Effective values describe this Hub process. Check agent status for rollout progress. In recovery mode `data.recovery` contains the failed `revision` and `key` until the next successful save.

`PUT /api/v1/settings` accepts a sparse update up to 32 KiB. Replace the example revision with the one just read. Omitted keys stay unchanged, and `null` removes an override.

```json
{
  "revision": 1,
  "values": {
    "AGENT_HUB_URL": "https://hub.example.com",
    "MONITOR_INTERVAL": 10,
    "LOG_LEVEL": null
  },
  "confirm_retention_change": false
}
```

| Result | Meaning |
| --- | --- |
| 200 | Updated revision and settings. A successful save clears recovery mode. |
| 400 | Check the JSON structure, top-level fields and request size. |
| 401 or 403 | Check the login and administrator role. |
| 409 conflict | Re-read the current revision before reapplying the change. |
| 409 `settings_retention_confirmation` | Review the shorter retention period or deletion policy before explicitly confirming. |
| 422 `settings_invalid` | Check the unknown or invalid setting in `error.params.key` when available. |

Filter usage logs for settings updates. Audit details retain old and new values and override states. Deployment secrets are excluded.
