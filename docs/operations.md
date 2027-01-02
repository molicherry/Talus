# Using the Talus console

[Home](../README.md) · [简体中文](operations.zh-CN.md) · [SSH](#ssh-routes) · [Files](#terminal-and-files) · [Monitoring](#monitoring) · [Services](#service-relay) · [Security](#security-and-usage-logs)

## Navigate the console

- Use the header button to collapse or expand the sidebar. Your browser remembers the layout. Open terminals resize without reconnecting and form drafts stay in place. Narrow windows use a drawer. Larger browser fonts bring the drawer in sooner.
- Select **Go to page** or press **Ctrl+K** (**⌘K** on Mac), then use the arrow keys and Enter. Only accessible pages appear. Editors and the terminal keep their own shortcuts. Page and drawer transitions respect reduced motion.
- On **Dashboard**, select a status count to filter cards. **Other** includes pending checks and unknown states. Select that count again or choose the total to reset. Search by name or host here or in **Servers**. Filters are local and survive automatic refreshes. The terminal shortcut opens that card's server.

## SSH routes

[Add a credential and server](../README.md#4-add-a-server). Always use the target's own hostname, SSH port and account. Choose the connection mode based on which source address the target permits.

| Mode | Requirement | Where the target name is resolved |
| --- | --- | --- |
| Direct | The target accepts SSH from the Hub | Hub |
| SSH jump host | A registered direct server with credentials. Its SSH daemon must allow TCP forwarding to the target. | Jump host |
| SOCKS5 | Proxy host and port, plus credentials if required. Allow the proxy's outbound IP at the target. | Proxy |

**Save first**, then choose **Test connection** on the edit page. A fresh handshake has the smaller of `SSH_TIMEOUT` and 10 seconds for the entire test, including configuration reads and queue time. A proxy failure stops the connection. It never triggers a direct retry.

1. The first connection stops before sending SSH authentication information. Compare the presented SHA-256 fingerprint with a trusted source, such as the host provider's console. Confirm the jump and target keys independently.
2. If the key changes, verify the replacement out of band before accepting it. Talus checks both the displayed fingerprint and the connection revision. Refresh an outdated prompt.
3. New operations use the saved route. Reconnect an existing terminal to switch it. An unchanged proxy retains its encrypted password when the password field is blank. Re-enter the password after changing its address or username.

Only a signed-in administrator can change or test a route. API keys use the configured route for their authorized targets. Stop old Hub versions before enabling proxy routes. Older binaries may connect directly.

## Terminal and files

Open **Terminal → Files**. Desktop layouts show both panes. On a phone, switching between panes keeps the SSH session. Changing the light, dark or system theme preserves terminal contents and editor drafts.

The target needs the SSH `sftp` subsystem. Talus uses the same account, port, trusted route and SSH pool limits as commands. No FTP server or monitoring agent is needed. File access follows the SSH account's permissions. Configure isolation on the host, for example with a restricted account or chroot. Talus provides no extra filesystem sandbox or `sudo`.

### Recover a transfer

| Action | What survives | What to do next |
| --- | --- | --- |
| Cancel a browser upload | The remote temporary file and, when session storage is available, this tab's upload state | Reselect the same file. Talus asks the server for the actual offset and verifies the whole SHA-256 before publishing. |
| Abandon an incomplete upload | The original destination stays intact | The temporary file is removed. Start a new upload if needed. |
| Refresh, sign out or change accounts | A refresh can retain upload state in this tab. Logout, session expiry and account changes clear it. | Keep the same identity, server, route and file when resuming. |
| Interrupt a browser download | Complete 16 MiB blocks while the panel stays open | Resume in that panel. Closing it or refreshing the page releases the buffered bytes. |

Browser uploads use 1 MiB chunks. Authenticated, encrypted v2 tickets last 24 hours and bind the user or API key, server, route, destination, size and digest. They hide the previous file's metadata and hash. Older signed v1 tickets expire on their original schedule and are never renewed. Information previously exposed cannot be withdrawn. Resumption across Hub restarts requires the original `JWT_SECRET`, credentials and route.

An expired ticket does not delete a partial file. The original caller can still abandon it through the original route. After a route change, inspect and remove leftovers with an account allowed to delete them. Ordinary uploads attempt cleanup on failure or cancellation when the host is reachable. Downloads use `Range`, `If-Range` and a SHA-256 ETag. For CLI uploads see [the helper recovery procedure](ai.md#resume-an-upload).

### Edit and publish safely

- Create directories, rename or move entries, delete files or empty directories. Symlinks can be listed, renamed and removed. File downloads, edits and overwrites do not intentionally follow them.
- New files use `0600`. Replacements retain permission bits and are owned by the account creating the temporary file. Overwrite needs confirmation and `posix-rename@openssh.com`. Talus never deletes the original first. New destinations use an atomic hard link where available, otherwise an SFTP v3 no-overwrite rename.
- **Edit text** preserves line endings and mode bits. A stale content hash returns `409 sftp_conflict` and keeps the draft. Save a copy before discarding or reloading it. Same-directory publication is optimistic. SFTP cannot prevent another writer changing the file between the last check and the rename.
- **Upload folder** keeps relative paths and completed files, skips empty local directories and never overwrites automatically. **Download folder ZIP** includes empty remote directories, skips symlinks and special files, and checks limits before responding.

| Operation | Limit |
| --- | --- |
| File, folder upload total or ZIP file contents | 64 MiB each. ZIP metadata gets a separate 2 MiB. |
| Text editor | 1 MiB UTF-8 |
| Directory listing | 2,000 entries or 2 MiB of metadata, 8 MiB protocol input. Check for truncation. |
| ZIP | 2,000 entries and 32 directory levels |
| Concurrency | One active file API operation per server until SSH channels and workers exit. Terminal and monitoring transports are separate. |
| Time | 25 seconds for metadata, 10 minutes for transfers, 30 seconds idle for HTTP reads or writes. [Proxy limits](deployment.md#https-and-reverse-proxy-access) |

The file panel and transfer workflow draw on [EdgeSSH](https://github.com/aozorae/EdgeSSH). Talus implements the protocol in Go with `github.com/pkg/sftp`.

### Terminal protocol

The browser negotiates `talus.terminal.v2`. Decode binary SSH output as one UTF-8 stream across frames. Authentication, input, resize, status and errors use JSON. Clients without the subprotocol retain JSON output, with partial UTF-8 characters carried between reads.

- Browser authentication must arrive within 10 seconds and fit in 8 KiB. Each subsequent client JSON message is limited to 64 KiB after escaping and UTF-8 encoding, including API-key clients. Split large pastes into ordered messages. Splitting a single message into WebSocket frames does not change the limit.
- Ready sessions send WebSocket Ping and SSH `keepalive@openssh.com` every 25 seconds. Browsers answer Ping automatically. Missing an SSH reply for 10 seconds or a Pong for 35 seconds ends the session and discards the connection. An explicit SSH rejection counts as a reply. Disconnect, cancellation and revocation stop the probes and wait for them to exit.

## Monitoring

Save the node-reachable Hub HTTPS URL under **System settings → Monitoring**. SSH bootstraps the agent. The resident service sends samples over outbound WSS with HTTPS fallback, independent of that route. No extra inbound monitoring port is required.

Open a server to review CPU, memory, swap or paging files, disk capacity and I/O, network traffic and Linux load. Choose 15 minutes, 1, 6 or 24 hours, or 7 or 30 days. Compare averages with peaks or open the accessible data table. [Metric definitions](../skills/talus/references/metrics.md)

| Check | What to verify |
| --- | --- |
| Deployment | Linux needs running systemd, `flock` and `sha256sum` or `shasum`. Non-root systemd user services also need lingering. Windows needs an administrator, OpenSSH/SFTP, PowerShell 5.1+ and Task Scheduler. [Windows setup](windows-monitoring.md) |
| Connection | Can the node reach and trust the configured Hub address? The contact timeout is 45 seconds. Browser access alone cannot verify this. |
| Collection | Check reported collection errors even while connected. The installer does not elevate an ordinary SSH account. |
| Data freshness | Check the last sample. The window is three sampling periods, with a 15-second minimum. Use history to distinguish a gap from zero activity. |

A private on-node queue retains up to 24 hours or 64 MiB of unsent samples. The agent removes acknowledged samples after the Hub confirms the database transaction. Clearing the URL stops automatic installation and updates, preserving installed agents and history.

### Monitoring agent upgrades

A saved URL or sampling interval queues synchronization. Check each node before assuming completion. A compatible agent can keep reporting while its replacement is prepared.

1. The installer reuses a SHA-256-verified binary or cache, then tries `/api/v1/agent/artifacts/{sha256}` at the configured Hub. Only node credentials work. The endpoint serves bundled artifacts and supports HEAD and [range resumption](deployment.md#https-and-reverse-proxy-access). The Hub caches verification while file identity, size and modification time match. A private node cache keeps one complete and one partial file for the digest.
2. Linux uses curl, Windows its native client. HTTPS certificate validation stays enabled. Missing curl or an unavailable download route permits bounded SFTP fallback. There is no shell upload fallback. Configuration-only updates reuse the binary.
3. The installer verifies full hashes before activation. Linux staging uses `0600` until activation. Windows restricts staging and cache ACLs to SYSTEM and local Administrators before secrets arrive. A scheduled task handles activation and rollback. The new service must authenticate to the Hub or the installer restores the previous executable, configuration and service files where available.

At most 16 jobs are admitted, one per node, with four transfers and four activations at a time. The 12-minute budget begins after transfer admission and includes activation waits. HTTP and SFTP share five minutes for the binary. Waiting to activate releases transfer capacity. Ownership lasts through cleanup.

| Status | Retry behavior |
| --- | --- |
| `pending` with `agent_artifact_resuming` | New bytes were saved. Retry after 30 seconds and clear the busy streak. |
| `pending` with `agent_artifact_busy` | HTTP 429/503. Retry after 30 seconds for the first five consecutive results. From the sixth, back off with jitter from 1 to 15 minutes. A saturated endpoint returns `503` and `Retry-After: 30`. |
| Other failures | Independent backoff with jitter from 1 to 15 minutes. The busy streak ends. |

The two pending states do not count as node failures or force SFTP. Connection, collection and freshness alerts remain independent. Success or a change of desired version, configuration or connection revision resets both counters. Across Hub restarts the stored last attempt still enforces a one-minute minimum.

### Change accounts or remove a node

Talus records installation paths before changing remote files. A migration stays incomplete until the new service is healthy and old copies have been retired. Failed cleanup or metadata writes can be retried.

- Linux root can stop a previous user's service and discover legacy installations in account home directories. Cross-user cleanup runs as the installation owner via `runuser`. If that fails, files stay in place. Lock files must be regular files and are never truncated. HOME aliases to the same directory keep the installation and queue. Moving the same user to a different physical HOME requires manual migration first.
- Windows installs machine-wide. Switching SSH administrators keeps the same location. See [removal receipts and retries](windows-monitoring.md#removal-receipts-and-retries).
- Deletion commits the record removal and revokes the node credential first. Talus attempts cleanup at recorded paths using the current SSH account even if the URL was cleared. Check warnings and remove leftovers if SSH failed. The Hub does not retry a deleted node. A successfully scheduled Windows removal has bounded local retries. A competing delete can return a conflict until the row is gone.

## Service relay

1. In **Services**, add a name, display name and absolute HTTP(S) base URL reachable **from the Hub**, such as `https://status.example.com/api`. Supply a value for each credential. Correct invalid URLs when editing older records.
2. Optionally associate a server for organization and authorization. The Hub calls the URL directly, without an SSH tunnel.
3. Call `POST /api/v1/services/{id}/relay`. The Hub substitutes `{{key}}` using stored credentials. For AI clients publish a [safe usage guide](ai.md#call-a-registered-service).

| Placeholder | Stored value | Request and result |
| --- | --- | --- |
| Path | `BACKEND_PATH=v1/my orders` | `/{{BACKEND_PATH}}?limit=10` appends `/v1/my%20orders?limit=10` to the base path. |
| Path and query | `PATH_VALUE=a+b` and `QUERY_VALUE=a%2Bb` | `/x/{{PATH_VALUE}}?v={{QUERY_VALUE}}` keeps the literal plus in both positions. |

Path values are raw fragments. Relay treats slashes as separators, normalizes repeated slashes and dot segments, then URL-encodes the path. Query values are inserted verbatim. Store `%23` for a literal `#` or the HTTP client will omit the fragment.

The default total budget is 30 seconds. Explicit `"mode": "bounded_stream"` allows 300 seconds, with 30 seconds each for response headers and idle progress. The mode stays inside Talus. Disable buffering at the [reverse proxy](deployment.md#https-and-reverse-proxy-access).

## Security and usage logs

Open **Usage logs** as an administrator to inspect resource changes, secret reveals, SSH execution, service calls and terminal sessions. API keys cannot query these logs. They omit secrets, commands, output, request and response bodies and terminal recordings.

- SSH secrets, SOCKS5 passwords, service credentials and recoverable API keys use AES-256-GCM at rest. HKDF-SHA256 derives purpose-specific keys from the master key. Login passwords use bcrypt. Keep an independent [backup and recovery plan](deployment.md#upgrade-the-hub).
- List responses exclude secret values. Dedicated reveal endpoints require login via JWT, record an audit event and allow five requests per user per minute.
- Password changes invalidate existing JWTs and close that user's terminals. [API keys](ai.md#create-an-api-key) have a separate lifecycle.
