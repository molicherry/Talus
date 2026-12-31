# Talus

[中文文档](docs/README.zh-CN.md)

> The bronze guardian of your server fleet. Monitor, command, and connect — all from one place.

**Talus** is a self-hosted, single-user platform for managing Linux servers and monitoring Windows Server. SSH/SFTP installs a resident monitoring agent automatically; nodes report over outbound WSS/HTTPS without opening additional inbound ports.

## Features

- **Server Inventory** — Register your VPS and bare-metal hosts by name, IP, and SSH port.
- **SSH Connection Routes** — Choose direct, a single SSH jump host, or SOCKS5 per server. Commands, browser terminals, file operations and agent bootstrap use the same SSH route; artifact pulls and resident monitoring use the node's independent outbound connection.
- **Credential Vault** — Store SSH passwords and private keys encrypted with AES-256-GCM at rest.
- **Remote Shell** — Execute commands on any server and see stdout, stderr, and exit codes.
- **Interactive Terminal** — Open a full PTY session in your browser (xterm.js, resize-aware, WebSocket-backed).
- **Windows Monitoring** — Native x64 service, automatic OpenSSH deployment, verified upgrades with rollback, and machine-wide uninstall. Windows paging files are labeled separately; Linux load averages are not applicable. [Setup and support scope](docs/windows-monitoring.md).
- **Live Monitoring** — CPU, memory, disk, load, swap, network, and disk I/O charts with 15m / 1h / 6h / 24h / 7d / 30d time ranges, average/peak views, and accessible data tables. A resident agent collects every five seconds by default, buffers samples across outages, and reports over WSS with HTTPS fallback. Connection, collection and storage states are displayed separately.
- **API Keys** — Create scoped API keys with per-server access control. Two-dimensional permissions (what actions × which servers). Keys are encrypted at rest and can be copied on demand. Rate-limited reveal with audit logging.
- **SFTP Files** — Browse files alongside SSH, upload/download with resume, transfer folders, and edit UTF-8 text with version conflict checks. Scoped file APIs share SSH credentials, verified host keys and proxy routes.
- **Service Proxy** — Register external services (Grafana, Portainer, etc.) with encrypted credentials. Proxy API requests through Talus with credential injection and placeholder substitution. Edit forms load existing credentials with show/hide toggle and copy support.

## Architecture

```
 Browser                  Talus Hub                    Target Servers
┌──────────┐    HTTP/WS    ┌──────────────┐    SSH     ┌──────────┐
│  React   │ ◄──────────► │  Go backend  │ ◄────────► │ Linux/Win│
│  SPA     │              │  (chi, GORM) │            │  servers │
└──────────┘              │              │            └──────────┘
                          │  PostgreSQL  │
                          │  + Timescale │
                          └──────────────┘
```

- **Management and monitoring**: The Hub uses SSH for management and agent installation. Resident agents call back to `AGENT_HUB_URL` over WSS/HTTPS for monitoring.
- **Resident agent**: The verified binary runs as a systemd system/user service on Linux or a native Windows service, with a private persistent outbox (24h / 64 MiB). Samples are removed only after transactional, deduplicated storage acknowledges them. Linux requires a running systemd manager and `flock`; user services require lingering for the SSH account. Windows requires an administrator SSH account, PowerShell 5.1+ and Task Scheduler. Talus does not elevate an unprivileged login automatically.
- **Credentials**: Encrypted at rest with a master key you control. Secret values are omitted from list responses; authenticated administrators can reveal them through dedicated, audited endpoints.

## Quick Start

### Prerequisites

- Docker & Docker Compose
- Linux or Windows Server x64 nodes with SSH access; the SSH `sftp` subsystem must be enabled for file transfers and initial monitoring-agent deployment or updates.

### 1. Clone

```bash
git clone https://github.com/molicherry/Talus.git
cd Talus
```

### 2. Configure

Copy `.env.example` to `.env` and set real secrets — the stack refuses to start
without them:

```bash
cp .env.example .env
```

```env
DB_PASSWORD=<your-postgres-password>
VPSMANAGER_MASTER_KEY=<openssl rand -hex 32>
JWT_SECRET=<openssl rand -hex 32>
BOOTSTRAP_TOKEN=<another independent openssl rand -hex 32>
```

After first login, open **System settings → Monitoring** and enter the Hub HTTPS
address reachable from the managed nodes. You may also set `AGENT_HUB_URL` in
`.env` before deployment. Leaving it empty skips automatic agent installation.
Linux installation needs running systemd, `flock`, and SFTP; non-root SSH accounts
also need user lingering. Windows installation needs an administrator SSH account,
Windows PowerShell 5.1+, SFTP, and Task Scheduler. See [Windows monitoring](docs/windows-monitoring.md).

### 3. Start (build from source)

Custom/offline builds must bundle all three agent platforms, including Windows amd64; missing Windows artifacts prevent Hub startup. See [required release artifacts](docs/releasing.md#required-agent-artifacts).

The repository `docker-compose.yml` builds Talus from source:

```bash
docker compose up -d --build
```

The dashboard is at **<http://localhost:8080>**.

For a fresh database, open `/setup` and enter the independent `BOOTSTRAP_TOKEN`, a username and a password of at least 8 characters. Ordinary login never creates an account. An empty or missing bootstrap token disables initialization; existing accounts still log in normally. With an empty database, startup warns explicitly and `/setup` shows how to configure `BOOTSTRAP_TOKEN` instead of an unusable form. `GET /api/v1/auth/setup` reports both `needed` and `bootstrap_enabled`. Setup discovery/submission have an independent 30 requests/IP/minute budget, unaffected by the login quota. Remove `BOOTSTRAP_TOKEN` from the deployment after setup and restart the Hub. Never reuse `JWT_SECRET` or `VPSMANAGER_MASTER_KEY` as that token, or send it in a URL.

### Navigate the console

Use the panel button in the header to collapse or expand the desktop sidebar.
Your browser remembers the layout. Open terminals resize without reconnecting,
and unsaved forms keep their contents. On narrow screens, the menu button opens
a navigation drawer. The switch to the drawer follows your browser's default font size.

**Go to page** or **Ctrl+K** (**⌘K** on Mac)
searches the pages available to your account. Select with the arrow keys and
Enter. Editors and the remote terminal keep their own shortcuts. Page and
drawer animations respect your system’s reduced motion setting.

In **Dashboard**, select a status count to filter the cards. **Other** groups
checks in progress and unknown states. Select the same filter again or choose
the total to show all states. Search by name or host on the dashboard and the
server list. Filters apply locally and stay active across automatic refreshes.
The terminal shortcut on each card opens that server’s session.

### 4. Add a Server

1. Go to **Credentials** → **Add Credential** and save the SSH username and password or private key.
2. Go to **Servers** → **Add Server**, enter the name, host, SSH port, and description, and select that credential.
3. Test the saved connection, verify the presented host fingerprint against a trusted source, and confirm it in the Web UI. Jump and target hosts need separate confirmation.
4. Execute a command or open a terminal to verify SSH access. For monitoring, wait for automatic agent deployment and check connection, collection, and data freshness separately.

For servers behind an IP allowlist, choose a **Connection mode** in the server
form. **SSH jump host** selects an existing direct server with SSH credentials;
its SSH daemon must permit TCP forwarding to the target. **SOCKS5** accepts a
proxy host and port, with optional username/password authentication. Keep the
target's real host, SSH port, and SSH credentials in the server fields. The
target must allow the jump host or proxy's actual outbound IP.

Save the server, then use **Test connection** on its edit page to check a fresh
SSH handshake. The complete test, including queue waits and configuration reads,
uses the smaller of `SSH_TIMEOUT` and 10 seconds. Target names are resolved by
the jump host or SOCKS5 proxy.
Proxy failures never fall back to a direct connection. Passwords are encrypted
and are not returned by ordinary server reads; leave an unchanged proxy's
password blank to retain it. Changing its address or username requires a new
password. Connection changes apply to new operations; reconnect open terminals
to use the new route.

Only a signed-in administrator can change routes or test saved connections.
API keys can execute permitted operations on their allowed targets through the
administrator's configured route. Stop older Hub versions before enabling
proxy routes: older binaries do not understand them and would connect directly.

### 5. Proxy a Service

1. Go to **Services** → **Add Service**
2. Fill in the name, display name, and credential key-value pairs. Each credential needs a value. Set the base URL to an absolute HTTP or HTTPS URL with a host, such as `http://localhost:3000`. If the editor flags an older service's base URL when you save, correct it and save your edits again.
3. Optionally assign the service to a server for management and authorization scope — the relay calls the service base URL directly from the Hub; there is **no** SSH tunnel
4. Use the relay API to proxy requests through Talus — credentials are injected automatically, `{{key}}` placeholders are substituted. An omitted `mode` is a normal 30s request; pass `"mode": "bounded_stream"` for an explicit up-to-300s stream (30s header wait, 30s no-progress idle limit; the mode is not forwarded upstream)

Use unescaped path fragments for path placeholder values. Relay treats slashes as path separators, resolves `.` and `..` segments, and collapses consecutive slashes before URL-encoding the expanded path.
With `BACKEND_PATH` set to `v1/my orders`, a relay path of `/{{BACKEND_PATH}}?limit=10` appends `/v1/my%20orders?limit=10` to the service's base path.

Query placeholders insert stored values verbatim. Store any required query encoding with the credential, such as `%23` for a literal `#`. An unescaped `#` starts a fragment that the HTTP client omits. If the same value needs different forms in the path and query, use separate credential entries. For example, use `PATH_VALUE=a+b` and `QUERY_VALUE=a%2Bb` with `/x/{{PATH_VALUE}}?v={{QUERY_VALUE}}`.

### 6. View Usage Logs

Administrators can open **Usage Logs** for filtered operation history and details. Logs cover resource changes, sensitive reveals, SSH exec, service relay and terminal sessions, without recording secrets, commands or stream content. API keys cannot query this history.

### 7. Manage Files over SFTP

Talus file management uses the configured SSH account and SSH port. It reuses encrypted credentials, explicit host-key confirmation, direct/SOCKS5/jump routing, connection revisions and pool quotas. The target must enable its SSH `sftp` subsystem. File management requires no additional FTP server or target agent. These operations have the filesystem permissions of that SSH account; the API does not add a directory jail or `sudo` access.

Internal file uploads use the supervised SFTP transport, with no automatic shell-upload fallback. Agent installation uses the pinned SSH route for bootstrap, configuration, verification and activation; binaries are reused from the node's verified cache or pulled from the Hub over HTTPS, with SFTP fallback when a pull is unavailable. Linux staging files remain private (`0600`) until activation sets executable permissions. Windows restricts staging and cache ACLs to SYSTEM and local Administrators before uploading secrets, verifies SHA256, and uses a detached scheduled task for activation and rollback. This Windows monitoring support does not establish full Windows compatibility for the file browser or terminal; see [Windows monitoring](docs/windows-monitoring.md).

The terminal, file panel and text editor follow the global light/dark/system theme. Theme changes preserve the SSH session, terminal output and editor draft.

Open **Files** in the SSH toolbar. Desktop uses a split pane; phones switch between the terminal and files without reconnecting the terminal. Browse by path, upload or download files, create directories, rename/move entries, and delete files or empty directories. Upload replacement requires confirmation. New files use mode `0600`; replacement preserves the existing permission bits. The owner of a replacement file is the SSH account creating the temporary file.

Uploads use 1 MiB chunks and a SHA256 checksum of the complete file. Cancel pauses a resumable upload. Re-select the same local file to continue; the backend supplies the actual remote offset. **Discard partial upload** removes its temporary file without deleting the destination. The current tab remembers the upload across page reloads; logout, session expiry or an account change clears its recovery information. Authenticated encrypted recovery tokens expire after 24 hours and bind the uploader identity, server, SSH route, destination, size and checksum. They remain usable after a Hub restart when `JWT_SECRET`, credentials and connection configuration remain unchanged. New v2 tickets conceal the previous file digest and metadata. Existing signed v1 tickets are accepted only until their original expiry and are never reissued or extended; their previously disclosed data cannot be withdrawn. An expired token can still discard its own temporary file when the caller and SSH route match. Abandoned files whose route changed can be removed through normal file management by an account with delete permission.

Downloads use verified ranges. While the file panel stays open, a paused download can resume from the last complete 16 MiB chunk. Closing/reloading the panel releases those browser-held chunks; a new download then starts from the beginning. `If-Range` prevents mixing versions, and the browser verifies the completed download against its SHA256 ETag.

**Upload folder** preserves relative subdirectories and refuses to overwrite existing files automatically. Earlier successful files remain if a later file fails or the transfer is cancelled. Browser folder selection supplies files only, so empty local directories are not uploaded. **Download folder as ZIP** includes nested and empty remote directories, skips symbolic links/special files, and checks limits before starting the response.

**Edit text** supports UTF-8 text up to 1 MiB, preserves line endings and permission bits, and sends a content-hash version on save. A stale version returns `409 sftp_conflict`; the UI keeps the draft. Reloading or closing a dirty editor requires an explicit discard. Files are written through a same-directory temporary file. Because SFTP has no conditional rename, external writers can still race the final version check and rename; the version check is optimistic concurrency control rather than a filesystem-wide lock.

Transfer limits and lifecycle:

- 64 MiB per file and for the combined file contents in a directory ZIP/folder upload; ZIP metadata adds at most 2 MiB. Text editing is limited to 1 MiB.
- Directory responses show at most 2,000 entries or 2 MiB of metadata; directory protocol input is bounded to 8 MiB. ZIP manifests allow 2,000 entries and 32 levels of subdirectories. Oversized directories return a limit error or an explicit truncated listing.
- One active SFTP file API operation per server, sharing the existing SSH quota; other terminal/monitor leases keep their own transports. A reservation is released only after its SSH channel and workers settle.
- Metadata operations have a 25-second budget. Transfers have a 10-minute total budget and HTTP reads/writes use a 30-second idle deadline. Reverse proxies must also permit these transfer sizes/timeouts.
- Ordinary uploads clean temporary files on handled failures/cancellation where the remote remains reachable. Network loss can leave a temporary file. Resumable uploads keep temporary files for recovery until completion or explicit discard; token expiry does not remove remote temporary files. The original destination is not touched before commit.
- Overwrite requires `posix-rename@openssh.com`. Talus never deletes the original as an overwrite fallback. New-file publication prefers the atomic hard-link extension where available, otherwise uses the SFTP v3 no-clobber rename contract.
- Symbolic links are displayed and can be renamed/deleted, but file download/edit/overwrite do not intentionally follow them. Directory archives do not follow links. Filesystem isolation, when required, should be enforced by the target SSH account/chroot.

## Production Deployment (GHCR images)

Pre-built images are published to [GHCR](https://github.com/molicherry/Talus/pkgs/container/talus)
on every version tag (`v*`) by CI. To deploy without compiling, save the
compose file below as `docker-compose.prod.yml`:

```yaml
# docker-compose.prod.yml — deploy Talus from pre-built GHCR images
services:
  db:
    image: timescale/timescaledb:latest-pg16
    environment:
      POSTGRES_USER: vpsmanager
      POSTGRES_PASSWORD: ${DB_PASSWORD:?set DB_PASSWORD in .env}
      POSTGRES_DB: vpsmanager
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U vpsmanager"]
      interval: 5s
      timeout: 5s
      retries: 5
    restart: unless-stopped

  hub:
    image: ghcr.io/molicherry/talus:${TALUS_VERSION:-latest}
    ports:
      - "127.0.0.1:${PORT:-8080}:8080"
    environment:
      DATABASE_URL: postgres://vpsmanager:${DB_PASSWORD:?set DB_PASSWORD in .env}@db:5432/vpsmanager?sslmode=disable
      VPSMANAGER_MASTER_KEY: ${VPSMANAGER_MASTER_KEY:?set VPSMANAGER_MASTER_KEY in .env}
      JWT_SECRET: ${JWT_SECRET:?set JWT_SECRET in .env}
      BOOTSTRAP_TOKEN: ${BOOTSTRAP_TOKEN:-}
      PORT: 8080
      LOG_LEVEL: ${LOG_LEVEL:-info}
      LOG_FORMAT: ${LOG_FORMAT:-json}
      TRUST_PROXY: ${TRUST_PROXY:-false}
      DB_MAX_OPEN_CONNECTIONS: ${DB_MAX_OPEN_CONNECTIONS:-32}
      USAGE_LOG_WRITE_CONCURRENCY: ${USAGE_LOG_WRITE_CONCURRENCY:-4}
      USAGE_LOG_ACTIVE_LIMIT: ${USAGE_LOG_ACTIVE_LIMIT:-4096}
      USAGE_LOG_RETENTION_DAYS: ${USAGE_LOG_RETENTION_DAYS:-30}
      USAGE_LOG_SENSITIVE_RETENTION_DAYS: ${USAGE_LOG_SENSITIVE_RETENTION_DAYS:-90}
      USAGE_LOG_LEGACY_WRITERS_DRAINED: ${USAGE_LOG_LEGACY_WRITERS_DRAINED:-false}
      SYSTEM_SETTINGS_IGNORE_INVALID_OVERRIDES: ${SYSTEM_SETTINGS_IGNORE_INVALID_OVERRIDES:-false}
      AGENT_HUB_URL: ${AGENT_HUB_URL:-}
      AGENT_ALLOW_HTTP: ${AGENT_ALLOW_HTTP:-false}
      MONITOR_INTERVAL: ${MONITOR_INTERVAL:-5}
      SSH_TIMEOUT: ${SSH_TIMEOUT:-10}
      SSH_MAX_IDLE: ${SSH_MAX_IDLE:-300}
      EXEC_TIMEOUT: ${EXEC_TIMEOUT:-30}
      EXEC_TIMEOUT_MAX: ${EXEC_TIMEOUT_MAX:-300}
      EXEC_OUTPUT_LIMIT: ${EXEC_OUTPUT_LIMIT:-8388608}
      EXEC_OUTPUT_STREAM_LIMIT: ${EXEC_OUTPUT_STREAM_LIMIT:-4194304}
      LOGIN_RATE_LIMIT: ${LOGIN_RATE_LIMIT:-10}
      METRICS_RETENTION_ENABLED: ${METRICS_RETENTION_ENABLED:-false}
      METRICS_RETENTION_DRY_RUN: ${METRICS_RETENTION_DRY_RUN:-true}
    depends_on:
      db:
        condition: service_healthy
    restart: unless-stopped

volumes:
  pgdata:
```

Before deploying, copy `.env.example` to `.env` and configure the secrets below.
For monitoring, enter the node-reachable Hub HTTPS address in **System settings →
Monitoring** after login, or set `AGENT_HUB_URL` in `.env` before deployment.
Leave it empty if monitoring is not needed.

```bash
cp .env.example .env
# Edit .env: set DB_PASSWORD / VPSMANAGER_MASTER_KEY / JWT_SECRET;
# for a fresh database also set an independent BOOTSTRAP_TOKEN.
# optionally set AGENT_HUB_URL now, or configure it in System settings after login.
docker compose -f docker-compose.prod.yml up -d
```

**Upgrade to a new version:**

```bash
docker compose -f docker-compose.prod.yml stop hub
docker compose -f docker-compose.prod.yml exec -T db pg_dump -U vpsmanager -d vpsmanager -Fc > talus-before-upgrade.dump
docker compose -f docker-compose.prod.yml pull hub
docker compose -f docker-compose.prod.yml up -d --no-deps hub
```

When upgrading from a version without JWT revocation, stop every old Hub instance
and its WebSocket sessions before starting this version. Do not run those old
and new versions together. Subsequent upgrades and rollbacks must retain token
version checks and active session revocation.

### HTTPS and reverse-proxy access

The Compose examples bind the Hub port to loopback. Use HTTPS for remote management and node access; restrict direct HTTP access to the local proxy. A proxy in the same Docker network can use `hub:8080` without publishing the Hub host port. Encrypt the proxy-to-Hub segment too if it crosses an untrusted network. Set `AGENT_HUB_URL` to the node-reachable HTTPS URL; do not enable `AGENT_ALLOW_HTTP` for public deployments. Enable `TRUST_PROXY` only when direct access is restricted and a trusted proxy overwrites forwarded headers. The Hub refuses iframe embedding with HTTP `frame-ancestors` and `X-Frame-Options` headers; preserve these at the proxy.

### Reverse-proxy timeouts

Talus disables its global HTTP write timeout and applies per-route budgets, so a
300-second Exec or a bounded Relay stream is not cut off mid-response. Any proxy
in front of Talus (nginx, Traefik, Caddy, Cloudflare) must match that budget —
including room for result return and cleanup, so a 300-second route needs more
than 300 seconds at the proxy:

| Route | Minimum proxy timeout |
| --- | --- |
| `POST /api/v1/servers/*/exec`, `POST /api/v1/services/*/relay` | ≥ 330s |
| SFTP metadata / transfers | ≥ 30s / ≥ 630s |
| Other ordinary HTTP API routes | ≥ 15s |

SFTP transfers have a 10-minute total budget and a 30-second HTTP read/write idle
deadline. Allow file bodies of at least 64 MiB and disable response buffering for
SFTP file and ZIP downloads.

The optional JSON field `output_stream_limit` on `POST /api/v1/servers/{id}/exec`
lowers the number of bytes retained from each of stdout and stderr for one
command. Omit it or use zero for the server defaults. Negative values are
invalid. Both administrator limits still apply. The Hub drains the streams and
reports discarded bytes, truncation flags and `data.exit_code`. HTTP 200 may
carry a nonzero exit code. After a timeout or disconnect, check remote state
before running the command again.

Buffered responses must be disabled for `/api/v1/services/*/relay` so streamed
bodies are forwarded incrementally. Enable WebSocket upgrades for terminal
routes and configure their idle timeout for the intended interactive session
length; the ordinary HTTP timeout above does not define a terminal session limit.

The browser negotiates the `talus.terminal.v2` WebSocket subprotocol: terminal
output uses binary frames containing the original SSH bytes, while authentication,
input, resize, connection status and errors remain JSON. Decode binary output as
a UTF-8 stream across frame boundaries. Clients that omit the subprotocol retain
the JSON output format; incomplete UTF-8 characters are carried between reads.

Login, initial setup and password-change JSON bodies are limited to 8 KiB,
including whitespace and trailing bytes; an oversized body returns HTTP 413.
Browser terminal authentication must arrive within 10 seconds and fit in an
8-KiB WebSocket message. After authentication, client JSON messages are limited
to 64 KiB, including JSON escaping and UTF-8 encoding, for both browser and
API-key clients. The browser splits large pasted input into ordered messages;
other clients must do the same. Fragmenting one WebSocket message does not
bypass its limit. These limits do not replace the File API's transfer budgets.

Ready terminal sessions send WebSocket Ping and SSH `keepalive@openssh.com`
requests every 25 seconds. Browsers answer Ping automatically. An SSH request
without a reply within 10 seconds, or a missing WebSocket Pong for 35 seconds,
ends the session and discards its connection. An SSH rejection reply still counts
as a live peer. Probes stop and join during disconnect, cancellation or revocation.

## Tech Stack

| Layer | Technology |
| ------- | ----------- |
| Backend | Go, [chi](https://github.com/go-chi/chi), [GORM](https://gorm.io), [gorilla/websocket](https://github.com/gorilla/websocket), [golang-jwt](https://github.com/golang-jwt/jwt) |
| Frontend | React 19, TypeScript, [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com), [xterm.js](https://xtermjs.org) |
| Database | PostgreSQL 16 + [TimescaleDB](https://www.timescale.com) |
| Monitoring Agent | Go + [gopsutil](https://github.com/shirou/gopsutil) |
| Deployment | Docker Compose |

The workflow is informed by [EdgeSSH](https://github.com/aozorae/EdgeSSH): a file panel alongside the terminal, binary transfers, progress/cancellation and temporary-file publication. Talus implements the protocol through `github.com/pkg/sftp` on its Go backend.

## AI Integration

Talus ships with a portable [agent skill](skills/talus/SKILL.md) for server
management, SSH commands, monitoring, SFTP, and registered service requests over
REST. The skill uses a Node.js 24 request helper and a host-managed credential
broker. The host sends the existing `X-API-Key` header over HTTPS; the model
receives business results without receiving the key. MCP is optional.

### 1. Prepare the Talus instance

Deploy Talus using [Quick Start](#quick-start) or
[Production Deployment](#production-deployment-ghcr-images), then complete the
first administrator login. If you already have an instance, use it directly.
Add the servers/credentials you want the AI to use and confirm their SSH host
fingerprints in the Web UI. For service access, register the service, its
credentials, and a usage guide in **Services**.

Expose Talus at an HTTPS URL reachable from the broker host, with a certificate
trusted by that host. Existing HTTP deployments need TLS, for example at a
reverse proxy, before using this skill or either plugin. The broker does not
follow redirects or disable certificate verification. The AI runtime must be
able to reach the local broker socket; a remote/cloud worker needs a broker
in its execution environment, not a socket on your computer.

### 2. Create an API key

Open **Talus Web UI → API Keys** and create a key for the AI. Select scopes for
the intended tasks and, if appropriate, restrict access to particular servers:

| Task | Scopes to select |
| --- | --- |
| View servers and monitoring | `servers:read`, `metrics:read` |
| Discover services and read their guides | `services:read` |
| Call registered services | `services:read`, `services:relay` |
| Execute commands | `servers:read`, `servers:exec` |
| Manage files | `servers:read`, plus the needed `files:read`, `files:write`, `files:delete` |
| Add/update servers | `servers:read`, `servers:write`; `credentials:read` to discover existing credentials |

The default selection includes `servers:read`, `servers:exec`, `servers:terminal`,
`metrics:read`, `credentials:read`, and `services:read`; it is not read-only.
`servers:write`, `services:relay`, and file scopes require explicit selection.
No server restriction means access to all servers. Some operations, including
credential/service creation and host-key confirmation, still require the Web UI;
see the [skill's permission rules](skills/talus/SKILL.md#authentication-and-permissions).

Give this API key only to the host broker configuration, the Codex
plugin’s hidden prompt or the dsh credential form. It is separate from the administrator password, SSH
credentials, and the Hub's `JWT_SECRET`. Do not paste it into an AI conversation.

Administrators can edit an existing key in **API Keys → Edit permissions**. The original key stays valid; scopes and server access are updated in place. Key management (including list, create, delete and reveal) now requires an administrator JWT. API keys cannot modify themselves.

**Rotate key**, next to Copy, replaces the secret with a new cryptographically random value after confirmation. The old value immediately stops authenticating and its terminal sessions close; ID, name, ownership, permissions and server scope stay unchanged. Copy the replacement into applications that use the key. Legacy hash-only keys can also be rotated and then copied normally. `POST /api/v1/api-keys/{id}/rotate` requires an administrator JWT and `{ "expected_revision": "…" }`; it returns `{ "key": "…", "api_key": { … } }` inside the usual `data` envelope with `Cache-Control: no-store`. Rotation and its audit commit together, advancing `permissions_revision` without changing `permissions_updated_at`. A conflict or uncertain result requires reloading the list and checking the current key before another attempt.

`PATCH /api/v1/api-keys/{id}` accepts `expected_revision` (the decimal string from `permissions_revision`) and one or both of `scopes` / `server_ids`. Omitted fields stay unchanged; `server_ids: []` explicitly allows all servers. Null fields, empty scopes and unknown scopes are rejected. A stale revision returns 409; reload before saving again. Successful changes are audited atomically and close that key's preparing/active terminals. New requests use the saved permissions; requests already admitted may finish.

Upgrades preserve explicit legacy policies and hash-only keys without reissuing secrets. A database with no scopes column receives a fixed read/exec/terminal/metrics/credential/service-read baseline. Existing null/empty scopes are not filled, and removed server IDs do not become unrestricted access. The historical automatic `services:read` grant is retired: keys lacking that scope keep their current policy, even when an old migration marker is missing. Startup reports IDs to review; grant the scope explicitly if needed. Stop the old Hub and retain the database/master key before upgrading. Do not roll back to a binary that regrants scopes or lacks terminal revocation.

### 3. Install the complete skill

For Codex or DeepSeek Harness, use the corresponding plugin below. Each
includes the skill and host tools. Install the standalone skill only for other
clients to avoid duplicate entries.

Obtain `skills/talus/` from this repository or its downloaded source archive.
Install the entire directory using your AI tool's skill-loading mechanism:

```text
talus/
├── SKILL.md
├── references/
│   ├── files.md
│   └── metrics.md
└── scripts/
    ├── broker.mjs
    ├── request.mjs
    └── …
```

Keep all supporting scripts and references. The installed skill needs Node.js
24 or later, but not the rest of the application repository. Reload the skill
or start a new session after installation. Keep host credentials outside this
directory when replacing it for an update.

#### Codex

The [local Codex plugin](plugins/codex/README.md) includes the complete skill
and a stdio MCP server. With Node.js 24+ and a Codex CLI supporting local
marketplaces, run from the repository root in a trusted terminal. Replace
the example with your Talus HTTPS base URL.

```bash
codex plugin marketplace add .
codex plugin add talus@talus-plugins
node ./plugins/codex/server.mjs configure https://talus.example.com
```

Enter the key at the hidden prompt, then open a new Codex session. Use
`talus:talus` with `talus_request` for API calls and `talus_transfer_setup`
for binary transfers. You can skip the standalone broker setup in step 4.
For [automatic name lookup](plugins/codex/README.md#optional-automatic-name-lookup)
in local sessions, review both Talus hooks in `/hooks` or **Settings → Hooks**.
Trusting them shares permitted server and service names with the model in
every eligible conversation.

#### DeepSeek Harness (dsh)

The [Talus plugin for DeepSeek Harness](plugins/dsh/README.md) includes its own
host broker. With Node.js `^24.22.3 || >=26.13.1` and DSH 0.4.0-rc.2, run from the repository root:

```bash
npm ci --ignore-scripts --prefix ./plugins/dsh
dsh plugin --profile web add ./plugins/dsh
```

Directory installation links the directory; it does not install dependencies.
See the [plugin install guide](plugins/dsh/README.md#install) for extracted
directories and `.tgz` packages. Restart the target profile after installation,
open dsh over HTTPS or localhost, then open **Plugins → Talus** and
save the HTTPS URL and API key. The key is held by dsh's credentials service;
the model uses `talus_request`, while binary transfers use the bundled helper.
Saved settings apply to later requests without reinstalling or restarting.
No manual broker startup is required for dsh. Its plugin API is in preview;
the package declares compatibility with `~0.4.0-rc.2`.
The plugin [shares allowed server and service names](plugins/dsh/README.md#automatic-name-lookup)
with the model by default. You can disable this in **Plugins → Talus**.

### 4. Configure the host broker for other AI tools

The **user or host administrator** runs this setup in a trusted host terminal,
outside the AI session, using Node.js 24. Choose a private configuration path
outside the AI's accessible workspace:

```bash
node /absolute/path/to/talus/scripts/broker.mjs configure \
  --url https://talus.example.com --config /private/talus.json
```

Enter the API key at the hidden prompt. The command writes an owner-only JSON
file (`0600` on Unix); the key is not passed in arguments or environment
variables. Alternatively, the user may privately create an owner-only JSON file
with only `url` and `apiKey` string fields. The file must be a regular file of
at most 64 KiB, and neither it nor any ancestor may be a symlink. The API key
must be non-empty visible ASCII (`!` through `~`, with no spaces); the hidden
prompt ignores other characters. Interactive configuration requires a TTY for
both input and standard error. On Unix the file must be owned by the current
user and accessible only to that user. Do not ask the model to run credential
setup or to create, read, or fill this file. Start the broker on the host:

```bash
node /absolute/path/to/talus/scripts/broker.mjs --config /private/talus.json
```

Keep that host process running. It prints a **descriptor file path** that can be
given to the AI. The owner-only descriptor contains local connection information
and a broker capability token, not the Talus API key; do not publish its contents.
Supply only its path and the helper location to the AI runtime:

```bash
export TALUS_BROKER='/path/printed/by/the/broker'
export TALUS_REQUEST='/absolute/path/to/talus/scripts/request.mjs'
```

Requests cross a local Unix-domain socket or Windows named pipe. The broker
adds the key only to requests for the configured Talus HTTPS destination.
Windows pipe and file access controls depend on inherited ACLs; this broker does
not set or verify a dedicated pipe ACL. Restrict the Windows account and private
directory to trusted users. The local IPC and permission tests run on Linux; the
Windows pipe ACL boundary has not been verified by those tests. These
path variables can be inherited by the AI process; the private configuration
file and its contents must remain with the host. To change standalone broker
credentials, the user reruns the trusted-terminal `configure` command; subsequent
requests read the updated file. If the broker restarts, use its new descriptor.

`TALUS_URL` and `TALUS_API_KEY` remain conventions used by older external clients;
the skill and both plugins ignore them. Talus's backend
still uses its existing API-key authentication, without a new signing protocol.
The Hub deployment `.env` and node-facing `AGENT_HUB_URL` do not configure the
broker. Owner-only files are not encryption or a strong same-user boundary:
if the model can run arbitrary code as the host user and read its credential
directories, use OS keychain-backed storage or separate accounts/permissions
for stronger isolation.

### 5. Verify the connection and skill loading

From the AI execution environment, use only the broker/helper paths:

```bash
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/version
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers
```

The server listing needs `servers:read` and returns `{"data":[...]}`;
`{"data":[]}` is valid. For a service-only key, use `/api/v1/services` with
`services:read`. In Codex or dsh, ask the model to make the same requests with
`talus_request`; no key or manual broker paths are needed in the prompt.

Confirm the AI session has loaded `talus`, then ask:

> Use the talus skill and the host request tool to list my servers. Make a real request and report their names and status.

For a service-only key, ask it to list services and read a selected service's
usage guide. Confirm that it performs the request; describing an API call does
not verify a working connection.

### 6. Troubleshoot

| Symptom | Check |
| --- | --- |
| Skill, helper, or reference missing | Install the complete `talus/` directory and load it in the current session. |
| Broker unavailable | Have the host owner start it and supply the current descriptor path; do not inspect private credentials. |
| Missing Codex tools or credentials | Check the [plugin installation and private setup](plugins/codex/README.md#install), then open a new session. |
| Missing dsh credential | Fill it in **Plugins → Talus**; do not paste it into chat. |
| dsh page cannot save credentials | Open the dsh page over HTTPS or localhost; an HTTP page on a non-loopback host is not a secure browser context. |
| HTTP URL or TLS certificate rejected | Deploy HTTPS and correct the certificate or host trust store; never disable validation. |
| Connection refused, DNS failure, or timeout | Check connectivity from the broker host to the configured HTTPS address. |
| 401 | Have the host owner check the configured instance and whether its key was revoked. |
| 403 | Check scopes, server restrictions, and Web UI-only operations. Service listing does not grant `services:relay`. |
| SSH host key unverified/changed | Verify and confirm the fingerprint in the Web UI. |
| Monitoring missing or stale | Check the node-reachable `AGENT_HUB_URL`, agent prerequisites, and separate connection/collection/data states. |

### Services: prefer Talus relay for registered services

Registered services (Dokploy, Portainer, or any internal app) are proxied by
Talus. Their `base_url` must be reachable from the Hub and may remain private;
the AI only needs access to Talus. Credentials are substituted into the request
as specified by the service's usage guide. When operating a
service on a server, the AI should first check whether it is registered in
Talus (`GET /api/v1/services?server_id=<id>`); if it is, use it through relay.
If it is not registered, the AI may operate it directly on the server (and
consider registering it). The workflow for a registered service is:

```
GET /api/v1/services          → directory (name, description, guide excerpt)
GET /api/v1/services/{id}     → full usage_guide (per-service "skill")
POST /api/v1/services/{id}/relay → follow the guide to build the request
```

Every registered service can carry its own **usage guide** (`usage_guide`, markdown) —
written in the **Talus Web UI → Services → Add/Edit Service → Usage Guide** field. It
tells the AI how to use that service (endpoints, auth headers, request examples)
without hard-coding any service specifics into the shared skill.

### File API

Use a user JWT (`Authorization: Bearer …`) or an API key (`X-API-Key: …`). All routes enforce the API key's `server_ids`. The new scopes are opt-in; existing keys do not acquire file permissions automatically. A key with Exec or terminal access still has the underlying SSH account's command capabilities.

| Scope | Operations |
| --- | --- |
| `files:read` | List, stat, download, read text, directory ZIP |
| `files:write` | Upload, resume/status/discard own upload, mkdir, rename, save text |
| `files:delete` | Delete a file, link or empty directory |

API keys cannot approve an unverified or changed host key. An administrator must confirm it in the Web UI first. SFTP unavailability is reported explicitly; there is no shell-command fallback.

All paths below are relative to `/api/v1/servers/{id}/sftp`. Send remote paths in a URL-encoded query parameter or a JSON body. Normal responses use `{"data": ...}` and errors use `{"error":{"code":...,"reason":...,"message":...}}`. File and ZIP downloads are binary responses. Transfer bodies are binary, not base64 or JSON.

| Method and path | Request | Response |
| --- | --- | --- |
| `GET /entries?path=…` | Default path `.` | `path`, `parent`, `entries`, `truncated` |
| `GET /stat?path=…` | Remote path | `name`, `path`, `kind`, `size`, `mode`, `modified_at` |
| `GET /download?path=…` | Optional `Range`, `If-Range` headers | Binary, `ETag`, `Accept-Ranges`, `Content-Length`; `206` plus `Content-Range` when partial |
| `POST /upload?path=…&overwrite=false` | Raw bytes; Content-Length or `size` query | Uploaded size; one-shot upload, cancellation cleans partial data where possible |
| `POST /mkdir` | `{"path":"…","parents":false}` | Success; `parents:true` creates missing parents |
| `POST /rename` | `{"from":"…","to":"…"}` | Success; destination must not exist |
| `DELETE /entry?path=…` | Remote path | Deletes file/link or empty directory; no recursive delete |
| `GET /archive?path=…` | Remote directory | Streamed ZIP attachment |
| `GET /text?path=…` | Remote text file | `path`, `content`, `version` |
| `PUT /text` | `{"path":"…","content":"…","version":"sha256:…"}` | Saved text and new version; stale version is `409` |
| `POST /uploads/start` | `{"path":"…","size":123,"sha256":"64 hex digits","overwrite":false}` | Opaque authenticated-encrypted `token`, `path`, `size`, `offset`, `sha256`, `expires_at` |
| `POST /uploads/status` | `{"token":"…"}` | Actual offset and metadata; `completed:true` recovers a lost final acknowledgement |
| `PUT /uploads/chunk?offset=…&size=…` | Raw bytes, at most 1 MiB; `X-Upload-Token` header | Confirmed remote offset; stale offset is `409` |
| `POST /uploads/complete` | `{"token":"…"}` | Verifies total size/checksum and publishes; safe to retry after a lost acknowledgement |
| `DELETE /uploads` | `X-Upload-Token` header | Removes this uploader's temporary file |

Each chunk/status/complete request is authenticated again. Resume requires the same JWT user or API-key identity, not merely the same role. Changing the route/credentials makes an old upload token unusable for that new route. If a chunk request fails, query `/uploads/status` before retrying because some bytes may already have arrived.

Directory entries have `kind` equal to `file`, `directory`, `symlink` or `other`. File size and modified time are metadata, not a guarantee against concurrent external writes. Use the content version for editing and `If-Range` for resumed downloads. Downloads may abort after headers when a remote read fails; clients must check Content-Length/checksum or ZIP integrity rather than treating a partial body as success.

Usage logs record the operation, caller, server, outcome, route and bounded byte counts. They do not record file contents, recovery tokens or remote path strings.

#### File API examples

With the broker configured as described above:

```bash
# Browse with files:read.
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers/1/sftp/entries --query 'path=/home/deploy'

# Upload raw bytes with files:write; preserve existing destinations by default.
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method POST --path /api/v1/servers/1/sftp/upload \
  --query 'path=/home/deploy/data.bin' \
  --header 'Content-Type=application/octet-stream' --data-file data.bin

# Download with files:read; retain the ETag for later If-Range resumption.
node "$TALUS_REQUEST" --broker "$TALUS_BROKER" \
  --method GET --path /api/v1/servers/1/sftp/download \
  --query 'path=/home/deploy/data.bin' --output data.bin --headers-output data.headers
```

### Example prompts

```bash
"List all servers via Talus API"
"Check CPU metrics on server web-01"
"Run 'docker ps' on prod-db"
"Relay a request to the Grafana service"
```

## Configuration

Administrators can edit 19 parameters at **System settings** (`/settings`).
Deployment environment variables remain supported. Priority is **saved database
override → deployment environment → application default**. Each field displays
its source and deployment fallback. **Restore deployment configuration** removes
the override; an explicitly saved empty URL or `false` remains an override.
Changing `.env` requires recreating the Hub container (`docker compose up -d hub`);
it does not replace saved overrides. `docker compose restart hub` applies saved
capacity changes but does not reload a changed `.env`.

| Settings area | Parameters | Takes effect |
| --- | --- | --- |
| Monitoring | `AGENT_HUB_URL`, `MONITOR_INTERVAL`, advanced `AGENT_ALLOW_HTTP` | Agent configuration sync; inspect each node's status |
| SSH | `SSH_TIMEOUT`, advanced `SSH_MAX_IDLE` | New connections / next idle eviction |
| Command execution | `EXEC_TIMEOUT`, advanced `EXEC_TIMEOUT_MAX`, `EXEC_OUTPUT_LIMIT`, `EXEC_OUTPUT_STREAM_LIMIT` | New operations; active leases keep their snapshot |
| Data retention | `USAGE_LOG_RETENTION_DAYS`, `USAGE_LOG_SENSITIVE_RETENTION_DAYS`, advanced `METRICS_RETENTION_ENABLED`, `METRICS_RETENTION_DRY_RUN` | Next cleanup cycle; destructive changes require confirmation |
| Login protection | `LOGIN_RATE_LIMIT` | Next login attempt; existing window counts remain |
| Application logs | `LOG_LEVEL`, advanced `LOG_FORMAT` | Live |
| Capacity (advanced) | `DB_MAX_OPEN_CONNECTIONS`, `USAGE_LOG_WRITE_CONCURRENCY`, `USAGE_LOG_ACTIVE_LIMIT` | Hub restart; the UI shows current and saved values |

Only administrator JWT sessions may read or write settings; API keys are denied,
including wildcard keys. Saves use revision checks and commit the audit record
with the configuration in one transaction. The migration switch is read-only in
the UI. Infrastructure, secrets and migration assertions remain deployment-only.
The complete Chinese parameter/location reference is in
[系统参数与配置位置](docs/system-settings.zh-CN.md).

For custom containers, pass environment variables explicitly; `.env` alone does
not inject variables absent from Compose's `environment` section. The bundled
Compose and production examples pass all 19 settings.

| Variable | Default | Description |
| ---------- | --------- | ------------- |
| `DB_PASSWORD` | *(required)* | Compose PostgreSQL password; deployment only |
| `DATABASE_URL` | *(required)* | Hub database connection string; generated by bundled Compose; deployment only |
| `VPSMANAGER_MASTER_KEY` | *(required)* | Cryptographically random hex master key (32+ bytes); preserve across upgrades |
| `JWT_SECRET` | *(required)* | JWT signing secret |
| `BOOTSTRAP_TOKEN` | *(empty: setup disabled)* | Independent random 32–256 byte initialization proof; remove after setup. Existing accounts need no token |
| `PORT` | `8080` | HTTP server port |
| `LOG_LEVEL` | `info` | Log level: `debug`, `info`, `warn`, `error` |
| `LOG_FORMAT` | `json` | Application log format: `json` or `text` |
| `LOGIN_RATE_LIMIT` | `10` | Login attempts per client IP per minute |
| `TRUST_PROXY` | `false` | Trust the immediate proxy’s X-Forwarded-For value; deployment only |
| `STATIC_DIR` | unset (image: `/app/static`) | Frontend files to serve; deployment only |
| `DB_MAX_OPEN_CONNECTIONS` | `32` | Maximum open database connections, with a minimum of `12` |
| `USAGE_LOG_WRITE_CONCURRENCY` | `4` | Usage log write concurrency limit |
| `USAGE_LOG_ACTIVE_LIMIT` | `4096` | Maximum number of active operations tracked in memory |
| `USAGE_LOG_RETENTION_DAYS` | `30` | Ordinary usage log retention in days |
| `USAGE_LOG_SENSITIVE_RETENTION_DAYS` | `90` | Sensitive-operation and deletion log retention in days |
| `USAGE_LOG_LEGACY_WRITERS_DRAINED` | `false` | Set to `true` only after all legacy instances and their transactions have stopped to enable historical audit backfill; remove after completion is confirmed |
| `MONITOR_INTERVAL` | `5` | Resident metrics collection interval (1–60 seconds) |
| `AGENT_HUB_URL` | unset | Hub HTTPS address reachable from nodes; required for automatic resident monitoring |
| `AGENT_ALLOW_HTTP` | `false` | Explicit opt-in to HTTP for trusted test/private networks |
| `MONITOR_TOLERATED_ROUNDS` | `1` | Deprecated compatibility setting; resident contact uses a 45-second timeout |
| `MONITOR_ALLOWED_LATENCY_SECONDS` | `0` | Deprecated compatibility setting; resident data freshness uses three sampling intervals (minimum 15 seconds) |
| `AGENT_ARTIFACTS_DIR` | `/usr/local/bin` | Directory containing `agents-manifest.json` and Linux amd64/arm64 plus Windows amd64 agent binaries; validated at startup |
| `METRICS_RETENTION_ENABLED` | `false` | Enable cleanup of eligible raw and rollup metrics older than 35 days; deletion also requires dry-run mode to be disabled |
| `METRICS_RETENTION_DRY_RUN` | `true` | Report the cleanup plan without deleting; deletion requires `METRICS_RETENTION_ENABLED=true` and this value `false` |
| `SSH_TIMEOUT` | `10` | SSH connection timeout (seconds) |
| `SSH_MAX_IDLE` | `300` | Idle SSH connection lifetime (seconds) |
| `EXEC_TIMEOUT` | `30` | Default command budget (seconds), including SSH setup and execution; requests may override it up to the configured cap (300s by default) |
| `EXEC_TIMEOUT_MAX` | `300` | Maximum command budget (seconds); must be at least `EXEC_TIMEOUT` and at most `300` |
| `EXEC_OUTPUT_LIMIT` | `8388608` | Retained stdout + stderr limit (bytes); positive and at most 8 MiB |
| `EXEC_OUTPUT_STREAM_LIMIT` | `4194304` | Retained limit for each output stream (bytes); positive, at most 4 MiB, and no greater than `EXEC_OUTPUT_LIMIT` |

Resident contact expires after 45 seconds; data becomes stale after three sampling intervals (minimum 15 seconds). Collection errors and storage failures are shown separately.

### Monitoring agent upgrades

Resident monitoring does not schedule per-sample SSH commands. Installation/repair has a twelve-minute overall budget after transfer admission, including configuration and activation waits; waiting for initial transfer capacity does not consume it. The binary transfer stage has a shared five-minute budget for HTTP pull and any SFTP fallback, independent of the SSH command timeout ceiling.

Nodes first reuse a SHA256-verified cached or installed binary, then download the exact artifact bundled with the Hub from `AGENT_HUB_URL/api/v1/agent/artifacts/{sha256}`. This endpoint accepts node credentials only, supports HEAD/Range/ETag/If-Range, and serves no arbitrary paths or upstream URLs. The Hub caches manifest parsing and artifact verification while file identity, size and modification time remain unchanged, avoiding whole-file hashing for each resumed request. The private node cache retains one complete artifact and one partial download for the current digest; retries resume partial bytes and verify the complete SHA256 before activation. Configuration-only updates reuse the binary. Linux pulls need curl; missing curl or an unavailable HTTP path falls back to bounded, pipelined SFTP. Linux requires sha256sum or shasum; missing hash tools are reported before any binary transfer. Windows uses its built-in HTTP client. HTTPS certificate validation remains enabled; HTTP still requires explicit `AGENT_ALLOW_HTTP` opt-in. Reverse proxies must forward this artifact path and its Range/If-Range headers without transforming the response bytes.

Transfer and activation phases each allow four concurrent jobs, with at most sixteen admitted jobs and one installer per server. Activation waits release transfer capacity, so other nodes can continue staging. Pending installations and SSH cleanup remain owned until their workers finish.

Interrupted pulls that saved new bytes retry after thirty seconds and reset the consecutive busy count. HTTP 429/503 responses retry after thirty seconds for the first five consecutive busy outcomes; the sixth starts jittered exponential backoff from one minute, capped at fifteen minutes. Neither outcome increments the node failure count or switches to SFTP. A saturated artifact endpoint returns `503` with `Retry-After: 30`. Other failures use an independent jittered exponential backoff from one minute to fifteen minutes and end the busy streak. Success or a changed desired version/configuration/connection revision resets both counters. Counters are in memory; after a Hub restart the persisted last-attempt timestamp still enforces the one-minute minimum.

While waiting to retry, these transfer outcomes are stored as `deployment: pending` with `deployment_error: agent_artifact_resuming` or `agent_artifact_busy`. The UI shows “Waiting to resume download” or “Waiting for download capacity” without marking the deployment failed or actively installing. Connection, collection and stale-data warnings remain independent. Missing `AGENT_HUB_URL` is shown as setup required, with a link to System settings. Saving a new URL or interval queues node configuration updates; saving alone does not mean every node has adopted them. Existing metric history is retained.

Artifacts and configuration are verified before activation. Compatible resident agents keep reporting while an update is staged. The new service must contact the Hub after restart; failed activation restores the previous executable, configuration and service unit where available.

Deleting a server commits the record deletion and revokes its node credential, then attempts to uninstall the resident agent from its recorded locations using the current SSH credentials. This cleanup is attempted even after `AGENT_HUB_URL` is cleared or the SSH account changes. Deletion still succeeds if SSH is unreachable or remote cleanup fails; check Hub warnings and clean up remaining files/services manually when necessary. The Hub does not keep retrying deleted nodes. A Windows removal task that was successfully scheduled has its own bounded local retries; see [removal receipts and retries](docs/windows-monitoring.md#removal-receipts-and-retries). A concurrent delete that cannot acquire cleanup ownership succeeds only if the server was already deleted; otherwise it returns a conflict for retry.

During installation or migration of a managed node, installation locations are saved before remote files change and retained until the new service is healthy and previous installations are retired. Cleanup or metadata failures leave deployment failed and eligible for retry. On Linux, root can stop a previous owner's user unit; a downgraded login that cannot stop it cannot complete the migration. Legacy Linux installations without account records are discovered on the host; root checks account home directories rather than assuming the current login owns the service.

On Linux, cross-account user cleanup runs entirely as the installation owner and requires `runuser`; if that account cannot be resolved or switched to, its files remain and cleanup reports a failure. Lock files are never truncated, and symbolic links or non-regular locks are rejected. HOME aliases pointing to the same directory keep the active installation and its outbox. Moving the same account to a different physical HOME is rejected before remote files change; migrate that account's installation manually first. Windows installations are machine-wide and do not move when SSH administrators change.

### Docker upgrades and encrypted data

Existing initialized instances need no `BOOTSTRAP_TOKEN`; preserve their database, master key and JWT secret. Fresh databases now require a separate bootstrap token at `/setup`, rather than account creation through ordinary login. The Compose host port is now loopback-only: configure the HTTPS proxy before upgrading a deployment that previously used a remote HTTP port directly.

Keep the existing database volume and the original `.env`, especially `VPSMANAGER_MASTER_KEY`. Stop the old Hub before replacing it; upgrades assume a single Hub and a brief maintenance window. A database advisory lock serializes migration by new Hubs, but cannot stop an older binary from writing.

For an image-based Compose deployment, select the new image tag in your Compose configuration and run:

```bash
docker compose stop hub
docker compose exec -T db pg_dump -U vpsmanager -d vpsmanager -Fc > talus-before-upgrade.dump
docker compose pull hub
docker compose up -d --no-deps hub
docker compose logs -f hub
```

Verify the backup can be restored with the original master key. Do not remove the database volume. Source-build deployments use `docker compose up -d --no-deps --build hub` instead of pulling an image.

On startup the Hub adds the internal encryption-version columns, then automatically upgrades SSH credentials, service credentials, SOCKS5 passwords and recoverable API keys. It processes one record at a time, verifies the new ciphertext, and atomically commits its salt, ciphertext and version. Soft-deleted records are included. Historical API keys without recoverable raw values retain their existing authentication hash and do not need reissuing. HTTP, monitoring and SSH pools start only after migration completes. Docker health checks may remain in `starting` while migration runs; allow enough startup time for large databases.

If migration fails, startup stops and logs the table, record ID and failure stage without secret values. Keep the original master key and data, fix the cause, and restart: already committed records are verified and skipped, while remaining records are migrated. The same version checks also validate existing v2 ciphertext on subsequent starts, including after backup restoration.

Once any record has been upgraded, the original Argon2id-only image cannot read all credentials, even if startup later fails. To roll back, restore the pre-upgrade database backup with its original master key; changes made after that backup will be lost. Merely changing the image tag or master key is not a rollback. Future reverse migration would require a separate compatible tool.

## Security

- SSH private keys and passwords, SOCKS5 passwords, service credentials, and recoverable API key raw values use **AES-256-GCM** at rest. New records use purpose-separated **HKDF-SHA256** keys derived from `VPSMANAGER_MASTER_KEY`, which must be generated by a cryptographically secure random source (`openssl rand -hex 32`). Login passwords continue to use bcrypt. Legacy Argon2id-encrypted records are automatically upgraded before the Hub starts serving requests.
- Credential and API key values are **never returned** in list API responses (`json:"-"`). Dedicated JWT-only reveal endpoints decrypt on-demand with **audit logging** (slog structured JSON) and **rate limiting** (5 req/min per user).
- Target servers require **no additional inbound ports**; resident monitoring needs outbound access to the configured Hub HTTPS endpoint.
- Each resident agent uses a node-scoped credential encrypted at rest, independent from administrator/API keys. Installation uses the verified SSH route; normal sampling does not require SSH connectivity.
- Changing a password invalidates existing JWTs and actively closes that user's terminal sessions. API keys have a separate lifecycle.
- **Explicit SSH host-key confirmation**: on first connection, Talus records the presented SHA256 fingerprint and stops before SSH authentication. An administrator must verify it against a trusted source and confirm it before connecting. Jump and target hosts are confirmed separately. Existing trusted keys remain valid; changed keys block authentication until explicitly approved. Confirmation checks the displayed fingerprint and connection revision to reject stale requests.

## Development

Start with the [development guide](docs/development.md) ([简体中文](docs/development.zh-CN.md)) for local setup, frontend/backend iteration and verification. The [architecture guide](docs/architecture.md) maps module responsibilities and runtime flows; [AGENTS.md](AGENTS.md) provides repository guidance for coding agents.

## Tests

Use [the unified test entry point](tests/README.md) for the `fast`, `integration`,
`ui`, and `e2e` suites and the M1–M4 gates. M5 verifies native Windows monitoring
from an administrator session; CI runs it on Windows Server 2022 and 2025 and
requires both runs before publishing an image. See [Windows monitoring coverage](tests/README.md#windows-monitoring-coverage)
for its command and prerequisites. The generated
[test inventory](tests/coverage.md) lists scenarios, implementations, and commands.

M1's deployment check starts the current Hub with an owned temporary database
and a loopback HTTP upstream. It verifies bootstrap/restart, JWT revocation,
service discovery, usage guides, and Relay behavior without a personal server,
public endpoint, or historical deployment record. Set `TEST_DATABASE_URL` to an
isolated TimescaleDB test instance whose role can create temporary databases
and install the TimescaleDB extension.
A missing database or a skipped required test blocks the gate.

```bash
bash tests/run.sh --gate M1
```

## Update notifications

The sidebar shows **New version** next to the current version when a newer stable
GitHub Release is available. Open it to read the release notes and visit the
Release on GitHub. This also works in the mobile navigation drawer.
New Release descriptions include English and Simplified Chinese. The dialog
selects the UI language, falls back to the other language when needed, and appends
the shared changelog. Historical single-language notes remain readable; see the
[release-note loading rules](docs/releasing.md#loading-bilingual-release-notes).

The Hub checks on startup and every six hours after success. Failures retain the
last successful result and retry after 5, 15, 30, then 60 minutes, respecting any
longer GitHub rate-limit wait. The first failure or a changed error is logged at
Warn; recovery is logged once. The signed-in `GET /api/v1/updates` endpoint serves
cached results with private ETag revalidation. Pages check every five minutes while
visible; unchanged results use HTTP 304, and release notes are omitted when no
update is available. GitHub API access is required
from the Hub; no token is needed. Drafts, RCs and test releases are ignored.
Source builds must set `VERSION` to a release tag; `dev` and commit hashes skip
upstream checks. The separate **A new version has been deployed** banner still
prompts an old browser tab to reload after a deployment.
Release notes render Markdown with raw HTML and images disabled. Use **All releases
and upgrade notes** to check intervening upgrade requirements when skipping versions.

## Releasing

Maintainers: follow the [release and tag workflow](docs/releasing.md) for version
selection, draft review, immutable images and `latest` recovery.

## License

[MIT](LICENSE)
