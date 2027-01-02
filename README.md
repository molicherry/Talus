# Talus

English · [简体中文](docs/README.zh-CN.md) · [Quick start](#quick-start) · [Deploy from GHCR](docs/deployment.md) · [Connect an AI tool](docs/ai.md) · [Upgrade](docs/deployment.md#upgrade-the-hub)

Talus is a self-hosted console for one administrator. Manage Linux servers over SSH, move files over SFTP, and monitor Linux and Windows Server from the same dashboard.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-en-dark.png">
  <img src="docs/images/dashboard-en-light.png" alt="Talus dashboard with three example servers, their CPU, memory and disk use, monitoring status and terminal shortcuts">
</picture>

## Features

| Task | Where to start |
| --- | --- |
| Find a host or switch pages with the keyboard | <a name="navigate-the-console"></a>[Dashboard filters and shortcuts](docs/operations.md#navigate-the-console) |
| Connect to a host directly, through an SSH jump host or via SOCKS5 | [SSH routes and fingerprint checks](docs/operations.md#ssh-routes) |
| Open a browser terminal, resume a transfer or edit a file alongside the shell | <a name="7-manage-files-over-sftp"></a>[Terminal and files](docs/operations.md#terminal-and-files) |
| Check live metrics, history and gaps in collection | [Monitoring](docs/operations.md#monitoring) · [Windows requirements](docs/windows-monitoring.md) |
| Call a registered service with credentials stored in Talus | <a name="5-proxy-a-service"></a>[Service relay](docs/operations.md#service-relay) |
| Give an AI tool access to selected servers and actions | <a name="2-create-an-api-key"></a>[API keys and plugins](docs/ai.md) |
| Check who accessed a resource or changed a setting | <a name="6-view-usage-logs"></a><a name="security"></a>[Security and usage logs](docs/operations.md#security-and-usage-logs) |

## Quick start

<a name="prerequisites"></a>Use this path for a **new local installation from source**. You need Git, Docker with Compose v2, OpenSSL and curl. The stack includes PostgreSQL 16 with TimescaleDB. You can explore the console before adding any servers.

> Already running Talus? [Back up and upgrade your existing installation](docs/deployment.md#upgrade-the-hub). Keep its original database and master key.

### 1. Clone

```bash
git clone https://github.com/molicherry/Talus.git &&
  cd Talus &&
  cp -n .env.example .env &&
  chmod 600 .env
```

### 2. Configure

Open `.env` in a trusted editor. Run `openssl rand -hex 32` **separately for each row** and paste each result into the corresponding empty field. Keep these values out of chat, logs and Git.

| Field | Purpose |
| --- | --- |
| `DB_PASSWORD` | Password for the bundled database |
| `VPSMANAGER_MASTER_KEY` | Decrypts stored credentials. Back it up securely, separately from the database. |
| `JWT_SECRET` | Signs login sessions. Keep it across restarts. |
| `BOOTSTRAP_TOKEN` | Proves ownership when creating the first administrator |

<a name="3-start-build-from-source"></a>

### 3. Start and sign in

```bash
docker compose config --quiet &&
  docker compose up -d --build --wait &&
  curl -fsS http://127.0.0.1:8080/healthz
```

Look for `"status":"ok"`. Open [first-time setup](http://127.0.0.1:8080/setup) **on the Docker host**, enter `BOOTSTRAP_TOKEN` and choose an administrator username and password. Once the account exists, clear the token in `.env` and run `docker compose up -d --no-deps --wait hub` to apply the change.

The default port listens on loopback. For a remote host, <a name="https-and-reverse-proxy-access"></a><a name="reverse-proxy-timeouts"></a>[configure HTTPS](docs/deployment.md#https-and-reverse-proxy-access) before signing in. If startup or setup fails, see [startup checks](docs/deployment.md#startup-checks).

### 4. Add a server

1. In **Credentials**, save the SSH username and password or private key.
2. In **Servers**, add the host and SSH port, select the credential and save. **Test connection** checks the saved route.
3. Compare the displayed SHA-256 host fingerprint with an independent trusted source before confirming it. Verify the jump host and target separately.
4. Open **Terminal** and run `whoami` to confirm the account. For monitoring, set the HTTPS address reachable **from the node** in **System settings → Monitoring**.

SSH and SFTP work without the monitoring agent. The agent reports over outbound WSS or HTTPS. No additional inbound port is needed on the node. [Console walkthrough](docs/operations.md)

## AI integration

<a name="1-prepare-the-talus-instance"></a>[Set up HTTPS and create a dedicated key](docs/ai.md#create-an-api-key) limited to `servers:read` and one server. The default scope selection also allows commands and terminals. Give the key only to the trusted host's credential store or hidden setup prompt.

| Integration | Install and configure | Name lookup |
| --- | --- | --- |
| Codex | <a name="codex"></a>[Local marketplace](plugins/codex/README.md) | Optional, after reviewing and trusting the hooks |
| DeepSeek Harness | <a name="deepseek-harness-dsh"></a>[DSH plugin](plugins/dsh/README.md) | Enabled by default for eligible sessions |
| Other tools | <a name="3-install-the-complete-skill"></a><a name="4-configure-the-host-broker-for-other-ai-tools"></a>[Standalone skill and local broker](docs/ai.md#standalone-setup) | Request a scoped inventory through the helper |

Hub and plugin updates are separate. [Check which component to upgrade](docs/ai.md#what-to-update) for command outcomes, output limits and resumable uploads. The bundled tools ignore legacy `TALUS_URL` and `TALUS_API_KEY` variables.

<a name="5-verify-the-connection-and-skill-loading"></a><a name="example-prompts"></a>[Verify access](docs/ai.md#verify-the-connection) · [Command results](docs/ai.md#check-command-results) · <a name="file-api"></a><a name="file-api-examples"></a>[File API and examples](docs/ai.md#file-api) · <a name="services-prefer-talus-relay-for-registered-services"></a>[Service calls](docs/ai.md#call-a-registered-service) · <a name="6-troubleshoot"></a>[Troubleshooting](docs/ai.md#troubleshooting)

## Configuration

Saved settings override deployment environment values, which override built-in defaults. [System settings](docs/system-settings.md) lists all 19 editable parameters, deployment-only secrets and restart requirements.

- <a name="production-deployment-ghcr-images"></a>[Deploy a GHCR image](docs/deployment.md#install-a-published-image) · <a name="docker-upgrades-and-encrypted-data"></a>[Back up and upgrade](docs/deployment.md#upgrade-the-hub) · <a name="update-notifications"></a>[Update notifications](docs/deployment.md#update-notifications)
- <a name="monitoring-agent-upgrades"></a>[Agent upgrades and retries](docs/operations.md#monitoring-agent-upgrades) · [Restore settings](docs/system-settings.md#why-a-change-may-be-missing) · [Audit backfill](docs/system-settings.md#legacy-usage-backfill)

## Development

[Local setup](docs/development.md) · <a name="architecture"></a><a name="tech-stack"></a>[Architecture](docs/architecture.md) · <a name="tests"></a>[Tests](tests/README.md) · <a name="releasing"></a>[Release process](docs/releasing.md) · <a name="license"></a>[MIT license](LICENSE)
