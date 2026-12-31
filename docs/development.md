# Development guide

[Home](../README.md) · [简体中文](development.zh-CN.md) · [Architecture](architecture.md) · [Verification](#verification) · [Startup failures](#common-startup-failures)

| Goal | Start here |
| --- | --- |
| Run the full stack locally | [Compose](#first-startup-with-compose) |
| Iterate on Go and React with Vite hot reload | [Separate processes](#run-the-backend-and-frontend-separately) |
| Check a change before review | [Choose tests](#verification) and review the [acceptance gates](../tests/README.md) |
| Configure a deployment | [Deployment](deployment.md) and [system settings](system-settings.md) |

## Prerequisites

Use Linux or WSL 2 with Bash for the commands below. Docker Compose provides the simplest complete-stack setup. Native Windows agent verification is a separate workflow described in [Windows monitoring](windows-monitoring.md#native-verification); WSL testing does not replace it.

| Tool | Requirement / source |
| --- | --- |
| Go | Follow [backend/go.mod](../backend/go.mod), currently Go 1.27.3; allow toolchain downloads if dependencies require them |
| Node.js and npm | Use Node 24, matching CI and the Docker build; install frontend dependencies with `npm ci` |
| Docker and Compose v2 | Database and complete-stack development; image acceptance also needs Docker |
| Database | TimescaleDB on PostgreSQL 16, matching [docker-compose.yml](../docker-compose.yml); plain PostgreSQL lacks the required extension |
| Shell tools | Bash, `sh`, `sha256sum`, Git, curl and OpenSSL; agent builds use `sha256sum` |
| Browser tests | The project's Playwright dependency and Chromium; install them when running browser checks |

## First startup with Compose

Follow the [source quick start](../README.md#quick-start) through administrator setup. Use an independent development `.env`. Leave `AGENT_HUB_URL` empty until you want monitoring. An empty dashboard is expected. [Startup checks](deployment.md#startup-checks) cover health, version and setup state.

Compose builds the current checkout but does not watch the source. Run these from the repository root after code changes.

```bash
docker compose up -d --no-deps --build --wait hub
docker compose logs --tail 80 hub
```

Use `docker compose stop` to preserve the database. Avoid `down -v` on data you intend to keep. For a real node, follow [SSH host-key verification](../README.md#4-add-a-server).

## Run the backend and frontend separately

Start each block at the repository root. Stop the Compose Hub if it occupies port 8080. Use a **development-only** checkout and a fresh [local configuration](../README.md#2-configure) with four independent random hex values, including a bootstrap token for this separate database. Treat `.env` as executable Bash input here. Source only a file you created and reviewed. Keep it out of Git.

### 1. Start a development database

```bash
(
  set -e
  source ./.env
  POSTGRES_PASSWORD="${DB_PASSWORD:?}" docker run -d --name talus-dev-db \
    -p 127.0.0.1:54329:5432 \
    -e POSTGRES_USER=talus_dev -e POSTGRES_PASSWORD -e POSTGRES_DB=talus_dev \
    timescale/timescaledb:latest-pg16
)
```

Repeat this check until the database accepts connections.

```bash
docker exec talus-dev-db pg_isready -h 127.0.0.1 -U talus_dev -d talus_dev
```

Reuse the same container with `docker start talus-dev-db`. A replacement will not automatically reuse the data. Use Compose's named volume for a database you need to keep.

### 2. Build all monitoring agents

```bash
sh backend/build/agents.sh dev bin/agents
(cd backend && go run ./cmd/agentverify -version-in-binary bin/agents)
```

The script resolves its output relative to `backend/`; these commands create `backend/bin/agents`, which Git ignores. The Hub validates the manifest and all Linux amd64/arm64 and Windows amd64 binaries at startup, even when monitoring is disabled. Rebuild them after agent changes. This setup uses `dev`; custom versioned builds must keep Hub, agent and manifest versions consistent.

### 3. Start the Hub

The standalone process needs explicit environment variables. This subshell loads them only for this run.

```bash
(
  set -ea
  source ./.env
  set +a
  export DATABASE_URL="postgres://talus_dev:$DB_PASSWORD@127.0.0.1:54329/talus_dev?sslmode=disable"
  export AGENT_ARTIFACTS_DIR="$(pwd)/backend/bin/agents"
  export PORT=8080
  unset STATIC_DIR
  cd backend
  go run ./cmd/server
)
```

The standalone Hub listens on all interfaces on the specified port. Use an isolated development host and restrict inbound access. Verify [health and version](deployment.md#startup-checks) from a second terminal. Restart the process after Go changes, preserving the original database and master key.

### 4. Start Vite in another terminal

```bash
cd frontend
npm ci
VITE_API_BASE_URL=http://127.0.0.1:8080 npm run dev -- --host 127.0.0.1
```

Open the URL Vite prints. For a fresh database complete `/setup` there, clear `BOOTSTRAP_TOKEN` in `.env` and restart the Go process. `VITE_API_BASE_URL` is the Hub base URL without `/api/v1` or a trailing slash. Both REST requests and terminal WebSockets use it. Vite has no API proxy configured, so omitting this value directs requests to the frontend server. Restart Vite after changing environment variables.

For a shared remote development environment, use a Hub address reachable by the browser; browser `localhost` refers to the browser's machine. A monitored node separately needs a reachable `AGENT_HUB_URL`. Existing database overrides take precedence over environment settings; inspect System settings when a changed environment value appears ineffective.

### 5. Check the production frontend build

```bash
(cd frontend && npm run build)
```

For same-origin local serving, stop the Go process and restart it with `STATIC_DIR` pointing to the absolute `frontend/dist` path. Build without a production `VITE_API_BASE_URL` override for same-origin serving and mock-API browser tests. Vite environment values are compiled into the bundle, so changing the Hub environment cannot change an already-built frontend.

## Verification

Commands below run from the repository root unless the command changes directory. Check [package scripts](../frontend/package.json), [CI](../.github/workflows/ci.yml) and the [test inventory](../tests/coverage.json) for executable definitions.

| Change | Local checks |
| --- | --- |
| Go behavior | Format changed files with `gofmt -w`; run affected packages/tests using `go test` from `backend/`; run `go vet ./...` and `go build ./...` as appropriate |
| Database, authentication, migrations or concurrency | Supply an isolated `TEST_DATABASE_URL`; run affected tests and relevant M1/M2/M4 gates; use `go test -race` for concurrency changes |
| Portable skill or plugin | Run both plugin `scripts/sync-skills.mjs` scripts with Node after editing the shared skill, then use `--check` and the [plugin suites](../tests/README.md#suites) |
| Frontend logic or API decoding | `(cd frontend && npm run lint && npm test && npm run build)` |
| User interactions, terminal, files or settings | Install Chromium with `(cd frontend && npx playwright install --with-deps chromium)`; run `(cd frontend && npm run test:ui)` or the relevant documented browser suite |
| Agent artifacts or monitoring | Build/verify the agents and run relevant M3/M4 checks; native Windows lifecycle changes also need M5 |
| Locale text | `node frontend/tests/i18n-locale.test.mjs`; review meaning and interpolation in both languages |
| Documentation | `git diff --check`, relative-link checks, `node tests/render-coverage.mjs --check`, `bash tests/static/adapters-removed.sh --repo` |
| Release automation | `node --test tests/release-policy.test.mjs` |

CI also runs golangci-lint with [backend/.golangci.yml](../backend/.golangci.yml); its tool version is pinned in the workflow. Local focused checks do not replace required acceptance checks. Report missing prerequisites and skipped tests explicitly. Some native Go tests skip without a database; a successful process exit alone does not satisfy the unified acceptance gates.

### Isolated database tests

Create a separate test database once using the development container above.

```bash
docker exec talus-dev-db createdb -U talus_dev talus_test
```

Run these checks from the same checkout.

```bash
(
  set -e
  source ./.env
  export TEST_DATABASE_URL="postgres://talus_dev:$DB_PASSWORD@127.0.0.1:54329/talus_test?sslmode=disable"
  bash tests/run.sh --list
  bash tests/run.sh --gate M1
)
```

Install frontend dependencies first. The test role needs `CREATEDB` and permission to install TimescaleDB; startup tests create their own temporary databases and other tests use temporary schemas. Never point this variable at production. M3 additionally needs image-building support, including arm64 execution/emulation; browser gates need Chromium. Read [tests/README.md](../tests/README.md) before selecting M1–M5 or suites. Execution records go to `tests/.artifacts/`; `tests/coverage.md` describes implemented coverage, not a particular passing run.

## Making a change

1. Start from current `main` on a topic branch and inspect the affected paths in the [architecture map](architecture.md). Preserve unrelated local work.
2. For an API change, follow routes and authorization through handler, service and repository, then update frontend decoding/types and any affected Talus skill contract. For a setting, inspect the whitelist, runtime snapshot, UI, deployment mapping and configuration documentation together.
3. Keep product text in both locale files. Use the shared API client and query/session handling; preserve structured error reasons and account-change cleanup.
4. Add or update meaningful behavior coverage for changed contracts and failure paths. Register acceptance changes in `tests/coverage.json`, then regenerate with `node tests/render-coverage.mjs`; never edit the generated Markdown directly.
5. Update affected English/Chinese documentation together and run the selected checks. Review the diff for secrets, generated output and unrelated changes.
6. Describe the problem, resulting behavior, compatibility implications and checks actually run in the PR. English or Chinese is sufficient. Optionally add user-facing notes and upgrade steps in the template's corresponding language block; CI collects supplied notes into the Release draft, where maintainers complete translations. Version tags, the block format and publication follow the separate [release guide](releasing.md#pull-request-notes).

## Documentation ownership

Keep onboarding in the [README](../README.md). Put procedures in [deployment](deployment.md), [console operations](operations.md) or [AI integration](ai.md). Maintain parameters in [system settings](system-settings.md), long-lived design decisions in [architecture](architecture.md) and implementation history in Git. Keep source and image Compose mappings aligned. When the portable skill changes, sync the plugins from the shared source. Installed plugin guides must work outside a repository checkout.

Check the same commands and limitations in both languages and link the translations. The locale test only covers product strings. Review Markdown links and meaning locally. The [main CI filter](../.github/workflows/ci.yml) skips changes limited to Markdown, `docs/` and the license on ordinary PRs. The [plugin workflow](../.github/workflows/dsh-skill-sync.yml) is separate.

## Common startup failures

| Symptom | Check |
| --- | --- |
| Agent manifest/binary validation fails | Rebuild all three artifacts; verify the absolute directory and matching versions |
| TimescaleDB extension or migration fails | Use the TimescaleDB image and a suitable database role; inspect Hub logs |
| Browser API requests return Vite HTML/404 | Set the Hub base URL in Vite's environment and restart Vite |
| Existing credentials stop decrypting | Restore the original master key for that database; generating another key does not recover data |
| Settings ignore an environment change | Inspect saved database overrides and restart/recreate the appropriate process/container |
| Monitoring remains unconfigured or unreachable | Check node-reachable Hub URL, host-key confirmation and platform prerequisites; HTTP health alone does not verify SSH or agent reporting |
