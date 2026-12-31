# Deploy, upgrade and recover Talus

[Home](../README.md) · [简体中文](deployment.zh-CN.md) · [Settings reference](system-settings.md) · [Upgrade an existing Hub](#upgrade-the-hub)

| Starting point | Use | How the Hub version is chosen |
| --- | --- | --- |
| Run a published image without compiling | [GHCR deployment](#install-a-published-image) | `TALUS_VERSION` in the image example |
| Build the code in your checkout | [Source quick start](../README.md#quick-start) | The checked-out code. `VERSION` labels the build. |
| Keep existing servers, credentials and history | [Upgrade the Hub](#upgrade-the-hub) | Keep your current Compose project, volume and secrets |

## Install a published image

Use a new private directory on the Docker host. Save [docker-compose.prod.yml](examples/docker-compose.prod.yml) and [.env.example](../.env.example) there. Download the **raw files** from GitHub, or copy them from a checkout. Use the same directory for all commands below.

```bash
cp -n .env.example .env && chmod 600 .env
```

1. Set the [four independent secrets](../README.md#2-configure) in `.env`. The example inserts `DB_PASSWORD` into a PostgreSQL URL. A random hex password avoids URL escaping issues.
2. Choose a [published GHCR tag](https://github.com/molicherry/Talus/pkgs/container/talus). Set `TALUS_VERSION` to the full tag including `v` to pin it. If omitted, `latest` follows the promoted stable release. A merge into `main` alone does not publish an image.
3. Validate without printing the resolved credentials, then start both services.

```bash
docker compose -f docker-compose.prod.yml config --quiet &&
  docker compose -f docker-compose.prod.yml pull &&
  docker compose -f docker-compose.prod.yml up -d --wait
```

Open [setup](http://127.0.0.1:8080/setup) from the Docker host, or use the [HTTPS endpoint](#https-and-reverse-proxy-access) for a remote installation. Enter the independent `BOOTSTRAP_TOKEN` in the form. Choose a username of 3–64 bytes and a password of 8–64 bytes.

After setup, clear `BOOTSTRAP_TOKEN` in `.env` and recreate the Hub. Existing accounts continue to work.

```bash
docker compose -f docker-compose.prod.yml up -d --no-deps --wait hub
```

## Startup checks

Run on the Docker host. Replace `8080` if you changed `PORT`. These checks work for both installations.

```bash
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS http://127.0.0.1:8080/api/v1/version
curl -fsS http://127.0.0.1:8080/api/v1/auth/setup
```

| Result | Next step |
| --- | --- |
| `data.status` is `ok` | The Hub is serving requests. Compare `data.version` with your deployment. Check SSH and monitoring separately. |
| `needed: true` and `bootstrap_enabled: true` | Create the administrator at `/setup`. Never place the token in a URL. |
| `needed: true` and `bootstrap_enabled: false` | Set a new, independent 32–256 byte token in `.env` and recreate the Hub. Setup has its own limit of 30 requests per IP per minute. |
| `needed: false` | Use `/login`. Ordinary login authenticates an existing account. |
| `413` on setup, login or password change | Keep the entire JSON body within 8 KiB including whitespace. Field limits still apply. |
| Empty setup appears after an upgrade | Stop and check the Compose project and database volume before creating anything. |
| No response or repeated restarts | Check `docker compose -f docker-compose.prod.yml ps` and `docker compose -f docker-compose.prod.yml logs --tail 80 hub`. For source builds omit `-f docker-compose.prod.yml`. |

For custom builds, include all [three agent binaries and their manifest](releasing.md#required-agent-artifacts), even for a Linux-only fleet. Review [settings recovery](system-settings.md#recover-invalid-overrides) if startup reports an invalid stored revision.

## HTTPS and reverse-proxy access

Both examples publish the Hub on `127.0.0.1`. Point a local reverse proxy at the published port, or use `hub:8080` inside the same Docker network. Use HTTPS for remote management and encrypt any untrusted hop to the Hub. Preserve `frame-ancestors` and `X-Frame-Options`. Only enable `TRUST_PROXY` when clients cannot bypass the proxy and it **overwrites** `X-Forwarded-For`.

| Path | Proxy budget and forwarding |
| --- | --- |
| `POST /api/v1/servers/*/exec` and `POST /api/v1/services/*/relay` | Allow at least 330 seconds for a 300-second request plus cleanup. Disable response buffering for streamed relay calls. |
| `/api/v1/servers/*/sftp/*` | Allow 30 seconds for metadata and 630 seconds for transfers. Accept at least 64 MiB request bodies. Disable response buffering for downloads and ZIPs. |
| `/api/v1/servers/*/terminal` and `/api/v1/agent/connect` | Forward WebSocket upgrades and keep long-lived sessions open. [Terminal protocol](operations.md#terminal-protocol) |
| `/api/v1/agent/artifacts/*` | Forward HEAD, Range, If-Range and ETag. Pass the exact binary bytes through. |
| Other ordinary HTTP routes | Allow at least 15 seconds. Forward `/api/v1/agent/report` for HTTPS fallback. |

SFTP transfers have a ten-minute total budget and a 30-second HTTP read/write idle timeout. A longer proxy timeout cannot extend the Hub's own deadlines.

Configure the HTTPS URL reachable **from the managed nodes** in **System settings → Monitoring**. Keep `AGENT_ALLOW_HTTP` off on public networks. The Hub's SSH route, agent callback and [plugin connection](ai.md) are independent. The secure local console can work even when a node cannot reach the Hub.

## Upgrade the Hub

Schedule downtime. Read the [release notes](https://github.com/molicherry/Talus/releases) for every version you will cross. Keep the existing project directory, Compose project name and database volume. Preserve the original `.env`, especially `VPSMANAGER_MASTER_KEY` and `JWT_SECRET`. Do not generate a new master key for an existing database.

### 1. Stop writers and back up

Stop **every old Hub** and its WebSocket sessions. Leave the database running. The migration advisory lock cannot stop an older binary from writing. The examples assume Bash and the bundled database names.

```bash
# For a source build, set COMPOSE_FILE=docker-compose.yml instead.
export COMPOSE_FILE=docker-compose.prod.yml
umask 077
docker compose config --quiet &&
  docker compose stop hub &&
  backup_dir="$(mktemp -d "$HOME/talus-backup.XXXXXXXX")" &&
  docker compose exec -T db pg_dump -U vpsmanager -d vpsmanager -Fc > "$backup_dir/talus.dump" &&
  docker compose exec -T db pg_restore --list < "$backup_dir/talus.dump" > "$backup_dir/contents.txt" &&
  printf 'Backup directory: %s\n' "$backup_dir"
```

Stop on any error. Listing the archive checks readability only. Verify a restore in an isolated database with the original master key before relying on it. Keep a protected copy away from this host. Never remove the live database volume during an upgrade.

### Test the backup in isolation

Use a **separate test stack** with the same PostgreSQL and TimescaleDB versions and the same database roles. In a new shell, switch to the test project. For the image example run `export COMPOSE_FILE=docker-compose.prod.yml` there. Start only its `db` service with `docker compose up -d --wait db`. Set `backup_dir` to the directory holding the archive copy. Verify with `docker compose ps` that only the isolated database is running. Check that the archive has content and create a fresh database before restoring. If any step fails, stop and investigate before trying again in a fresh database.

```bash
test -s "${backup_dir:?}/talus.dump" &&
  docker compose exec -T db createdb -U vpsmanager talus_restore_check &&
  docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U vpsmanager -d talus_restore_check \
    -c 'CREATE EXTENSION IF NOT EXISTS timescaledb;' &&
  docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U vpsmanager -d talus_restore_check \
    -c 'SELECT timescaledb_pre_restore();' &&
  docker compose exec -T db pg_restore --exit-on-error -U vpsmanager \
    -d talus_restore_check < "$backup_dir/talus.dump" &&
  docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U vpsmanager -d talus_restore_check \
    -c 'SELECT timescaledb_post_restore();'
```

Use a full archive and a single restore process. An isolated Hub with the original master key and `DATABASE_URL` pointing to `talus_restore_check` can verify login and decryption. Block outbound connections to production nodes and services during the test. Dispose of the test data securely. Return to the **original project and shell** for the upgrade.

### 2. Replace the Hub

**Image deployment.** Set the desired `TALUS_VERSION` in `.env`. In the same shell as the backup, run the following.

```bash
docker compose pull hub &&
  docker compose up -d --no-deps --wait hub
```

**Source deployment.** Check out the intended version. Keep `COMPOSE_FILE=docker-compose.yml` and rebuild the Hub.

```bash
docker compose up -d --no-deps --build --wait hub
```

### 3. Verify the result

Run the [startup checks](#startup-checks). Confirm your existing login, inventory, a trusted SSH connection and recent monitoring data. Use `docker compose logs --tail 80 hub` to review migration and agent warnings. If needed, follow the [legacy audit backfill procedure](system-settings.md#legacy-usage-backfill). Run `unset COMPOSE_FILE` before leaving this project.

### Encrypted records and rollback

Startup adds the version columns and migrates SSH credentials, SOCKS5 passwords, service credentials and recoverable API keys, including soft-deleted rows. Each record is verified before salt, ciphertext and version commit together. Legacy hash-only API keys keep their authentication hashes. Startup validates existing v2 records too. Allow time for a large database before HTTP, monitoring and SSH start.

If startup fails, use the logged table, record ID and failure stage to correct the cause. Keep the original master key and restart. Completed records are verified and skipped.

> **Rollback boundary**
>
> Once even one record has migrated, a legacy Argon2id-only Hub may no longer read the database. Restore the pre-upgrade backup with its original key and a compatible Hub. This loses writes after the backup. Do not roll back to a binary that ignores proxy routes, regrants scopes, or lacks JWT and terminal revocation.

## Update notifications

The sidebar and mobile drawer show **New version** when the Hub finds a newer stable GitHub Release. A stable image is promoted separately. Updating the Hub does not replace [locally installed plugins](ai.md#what-to-update).

- The Hub checks the GitHub API at startup and every six hours after success. It needs outbound access and no token. Drafts, candidates and test releases are ignored.
- On failure it retains the previous result and retries after 5, 15, 30 and then 60 minutes, honoring longer rate limits. The first failure, changed error and recovery are logged.
- Visible pages poll the authenticated `GET /api/v1/updates` cache every five minutes. Private ETags allow 304 responses. With no update, the response omits release notes.
- The dialog renders [localized Markdown](releasing.md#loading-bilingual-release-notes) without raw HTML or images. Use **All releases and upgrade notes** when skipping versions.
- Source builds need a release tag in `VERSION` for upstream checks. A changing commit hash enables only the stale-tab reload prompt. The default `dev` disables both.
