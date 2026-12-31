# Tests

[Home](../README.md) · [简体中文](README.zh-CN.md) · [Development environment](../docs/development.md) · [Gates](#running) · [Plugins](#suites) · [Coverage report](coverage.md)

Run commands from the repository root. Start with `bash tests/run.sh --list` to inspect registered runs. For a specific change use the [verification table](../docs/development.md#verification).

| Goal | Command or entry point |
| --- | --- |
| Check documentation | `git diff --check`, `node tests/render-coverage.mjs --check` and `bash tests/static/adapters-removed.sh --repo`. Check relative links separately. |
| Verify acceptance tooling and release rules | `node --test tests/coverage-tools.test.mjs tests/release-policy.test.mjs` |
| Test the frontend with Node and a mock API | [Frontend test guide](../frontend/tests/README.md) |
| Test the broker, Codex or DSH | [Plugin suites](#suites) with local HTTPS fixtures |
| Validate a phase | [Prepare an isolated database](../docs/development.md#isolated-database-tests) for M1–M4 or use [native Windows](#windows-monitoring-coverage) for M5 |
| Read a previous result | Use the execution record for the commit in `tests/.artifacts/`. The generated coverage report describes implemented cases. |

## Single machine source

`tests/coverage.json` (schema `schema_version: 1`) is the only machine-readable
source. It defines:

- `runs[]` — executable unit of work: `run_id`, `suite`, `runner`, `cwd`,
  `command` (argv array), `timeout_seconds`, `environment`.
- `cases[]` — one entry per acceptance case (`TC-XX-YY`): requirement ids,
  `spec_ref`, English `scenario`, and one or more `implementations[]`.
- `gates{}` — pre-registered run sets per phase (`M1`–`M5`).
- `scan_exemptions[]` — exact paths exempt from the static content scan.

Each `spec_ref` is a repository file path followed by an RFC 6901 JSON Pointer
to that case's English `scenario` in `coverage.json`; the inventory is
self-contained and does not require separate planning documents.

`tests/coverage.md` is **generated** from `coverage.json` and must never be
edited by hand:

```bash
node tests/render-coverage.mjs          # regenerate
node tests/render-coverage.mjs --check   # CI: fail on drift
```

## Running

Choose one gate for your change. For M1–M4 point `TEST_DATABASE_URL` at an [isolated TimescaleDB instance](../docs/development.md#isolated-database-tests) before you start.

| Phase | Coverage | Additional requirements |
| --- | --- | --- |
| M1 | Inventory, static checks, migration, setup, session revocation, service discovery and credential injection | Local Hub and upstream fixtures started by the tests |
| M2 | Race detection and real HTTP, WebSocket and SSH handlers | Permission to create temporary databases and a controlled SSH peer |
| M3 | Monitoring, agent deployment, charts and final image | Docker, arm64 execution or emulation, Chromium |
| M4 | Frontend, running Hub, database and SSH peer | Chromium, Go, Node.js and curl. The tests start local services. |
| M5 | Service and scheduled task lifecycle | [Native Windows administrator session](#windows-monitoring-coverage) |

```bash
bash tests/run.sh --gate M1                               # pre-registered phase gate (recommended)
bash tests/run.sh --gate M2                               # isolated DB, race, real HTTP/WS/SSH terminal chain
bash tests/run.sh --gate M3                               # monitoring, charts, agent deployment and image checks
bash tests/run.sh --gate M4                               # terminal UI and real frontend + Hub browser flow
bash tests/run.sh --suite fast --phase M1                 # classification, scoped to a phase
bash tests/run.sh --suite integration --phase M2
bash tests/run.sh --suite ui --phase M3
bash tests/run.sh --suite e2e --phase M4
bash tests/run.sh --list                                  # list runs and gates
```

`--suite` without `--phase` checks every required item mapped to
a selected run, across all phases. Pass `--phase` to scope the blocking rule to
one phase's requirements. Use `--gate` for normal phase verification.

### What counts as a pass

1. `coverage.json` must validate: schema, unique ids, real requirement ids,
   referenced runs, existing implementation paths and Go test symbols, statuses, commands, and
   exemptions (a non-fixture exemption must be an existing file, not a
   directory).
2. A **gate** must cover every in-scope required case with one of its runs;
   dropping a run that covers a required case fails the gate.
3. Every **required** implementation in scope must be `implemented` or `manual`.
   A `planned` required item **blocks** gate and suite alike.
4. A required **manual** run must have `tests/evidence/<run_id>.json` with
   matching `run_id`, `status: passed`, a non-empty `evidence` list, an ancestor
   `commit`, and existing `covers` paths. Changes to covered code invalidate
   reuse; documentation-only changes are allowed. Missing or stale evidence
   stays `pending` and blocks.
5. A selected run whose `environment.requires` is unmet fails explicitly; it is
   never silently skipped and never counted as passing.
6. Go runs use native `go test -json -count=1` events. Every in-scope required
   implementation must emit a passing event from its declared package and test
   symbol. A missing test, a skipped test, or a skipped subscenario fails even
   when Go itself exits zero. Execution artifacts preserve these checks.
7. Node and browser runs must write fresh, run-scoped reports identifying each
   required implementation by source file and test name, with a passing result.
   A same-named test in another file cannot satisfy the check. Filtering required
   UI scenarios is rejected; zero executed cases do not count as passing.

Each invocation writes `tests/.artifacts/exec-<execution_id>.json` with the selector, commit, timestamps, per-run status and environment. Check that record before claiming a pass. A case can remain `implemented` in `automation_status` even when a particular invocation skipped it or has no evidence.

## Suites

Run these from the repository root with Node.js 24.22.3, OpenSSL and `tar`. Install the DSH dependencies before testing that plugin.

```bash
node plugins/codex/scripts/sync-skills.mjs --check
node plugins/dsh/scripts/sync-skills.mjs --check
node --test tests/talus-private-client.test.mjs
node --test tests/talus-codex.test.mjs
npm ci --ignore-scripts --prefix plugins/dsh
npm --prefix plugins/dsh test
```

The Codex CLI check requires `TALUS_CODEX_CLI` to point to the executable. For DSH installation checks place the pinned CLI and pnpm on `PATH` and run `node plugins/dsh/scripts/install-smoke.mjs`. See the [CI setup](../.github/workflows/ci.yml) for tool versions.

The optional `dsh-plugin` integration run is independent of M1–M5. It packs the plugin and loads the extracted archive through the real Cordis and DSH skill services without a model request or a live Talus instance. The separate **DSH and Codex plugins** CI job also runs these
checks, including native credential updates, legacy-secret cleanup, directory
visibility and preference changes against a local HTTPS server with a trusted
test CA. It also runs the portable
skill's `node --test tests/talus-private-client.test.mjs` suite (the optional
`talus-private-client` integration run), covering private IPC, TLS enforcement,
bounded transfers, cancellation and scoped, size-limited directory snapshots.
It also checks command exits and truncation independently of HTTP status,
interrupts, Hub and credential changes, and recovery after a partial upload or
lost completion response.
These tests additionally require `openssl`.
The same job installs the pinned official DSH CLI and pnpm in a separate scratch
directory and runs `node scripts/install-smoke.mjs` in `plugins/dsh` with those
tools on `PATH`. This `dsh-install-smoke` run exercises package and local-directory
installs in clean profiles. A real agent sends two turns to a local test
adapter. The check verifies the directory in both model requests, confirms
that restricting the tool hides cached names, and dispatches an HTTPS tool
request. See the [DSH guide](../plugins/dsh/README.md).

The optional `codex-plugin` integration run uses Node.js 24+ and OpenSSL.
Run `node --test tests/talus-codex.test.mjs` to check the portable plugin,
MCP transport, transfers and both hook events with a local HTTPS fixture.
The hook checks include refresh, concurrent sessions, credential rotation
and cache privacy.
The same CI job sets
`TALUS_CODEX_CLI` to the pinned Codex executable path to also install the local
marketplace, discover the skill and untrusted hooks and call a tool through a
fresh Codex profile.
No model turn or account is needed. See the [Codex guide](../plugins/codex/README.md).
The independent **Plugin skill sync** workflow checks the skill, license and
icon of both packages even on documentation-only pull requests.

| Suite | Needs | Notes |
| --- | --- | --- |
| `fast` | Go toolchain, Node | Adapter static check, coverage validation, Go unit tests, frontend Node tests |
| `integration` | `TEST_DATABASE_URL`; Docker for image checks | Migration/lock/interrupt/concurrency subset; TimescaleDB and image-artifact checks |
| `ui` | Playwright + Chromium | Production build against mock APIs; manual screen-reader records are listed separately |
| `e2e` | `TEST_DATABASE_URL`, Go, Node, curl; Playwright + Chromium for the browser flow | M2 starts real HTTP/WS handlers and a controlled SSH peer in Go; M4 builds and starts its own frontend, Hub, scratch database and SSH peer |

Mock-API browser checks are **UI regressions**, not real E2E. Deployment
verification is automated: M1's `deploy-verify` run starts the current Hub in an
isolated process, with its own temporary database and a local HTTP upstream. It
checks bootstrap/restart, session revocation, scoped service discovery, usage
guides, credential injection, and Relay modes. It needs no personal server,
public endpoint, historical commit or checked-in deployment evidence. The
optional screen-reader review still uses manual evidence.

M2 explicitly includes `go-race` and `terminal-e2e`. The latter drives the real
authentication and terminal handlers over HTTP/WebSocket against PostgreSQL and
a controlled SSH server; it is a protocol E2E test, not a mock browser test or a
substitute for M4's frontend flow. Each acceptance case may have several
required implementations, with an English `verification` explaining the behavior
each one proves. A constants-only test does not prove bounded cancellation.

Set `TEST_DATABASE_URL` to an isolated TimescaleDB instance for M1–M4 and the
complete Go suite. The full-process startup regression creates a uniquely named
database, runs the actual Hub entrypoint and migrations, verifies password
revocation across a restart, and drops only that database afterward. The test
database role therefore needs `CREATEDB` and permission to install the
TimescaleDB extension. The supplied database's tables are not migrated by this
startup test; other database tests use their own temporary schemas. CI uses the
same TimescaleDB PostgreSQL 16 image family as `docker-compose.yml` with a
test-only superuser. M1's migration prerequisite tests are separately indexed
as `TC-02-03`, so skipping their database setup cannot satisfy the gate.

CI runs M1–M4 separately and publishes fresh execution artifacts for the checked
out commit. M1 requires both isolated Hub acceptance tests to execute and pass;
a missing database or a skipped test blocks the gate. Squash/rebase merges need
no historical deployment record. These local checks do not access or authorize
deployment to a personal server. M4's browser flow also starts a local Hub and
does not require an external Hub URL.

## Release automation

```bash
node --test tests/release-policy.test.mjs
```

The separate **Release policy** CI job runs these checks for PRs, main and tags.
They use temporary Git repositories and simulated GitHub/registry responses to
exercise tag ancestry, immutability, stable/RC/test isolation, failed-CI and
evidence rejection, draft retries, numeric version ordering and out-of-order
promotion, recovery before the first enrolled release, edited titles and
idempotent label initialization. They never publish a real tag, Release or registry
image. The workflow also gates registry writes on the application suites and CodeQL. See the
[release runbook](../docs/releasing.md) for live-event verification and recovery.

## Static scan exemptions

`tests/static/adapters-removed.sh` reads `scan_exemptions` from
`coverage.json`. Exemptions are exact file paths (only `negative_fixture` may
declare a directory prefix); wildcards are rejected. Currently only the checker
itself is exempt because it must contain the banned patterns. Negative fixtures
are generated in temporary directories; they are not repository exemptions.
Any additional exemption must name an existing file and explain its purpose.
Exemptions affect the content scan only;
they never bypass the "adapter directory must not exist" assertion.

## System settings coverage

M4 also covers `REQ-10` / `TC-10-*`: the real Hub settings API and restart,
atomic database/audit persistence, immutable runtime snapshots, retention
confirmation, live login limits, and the settings browser flow. The native
Go suite runs these backend tests; `ui-charts` includes the settings browser
suite. See [system settings](../docs/system-settings.md) for the configuration contract.

## Windows monitoring coverage

M4 includes `REQ-11` / `TC-11-*` for PE artifact validation, Windows SSH probing,
verified deployment and cleanup metadata, and Windows-specific metric labels.
`M5` is the native Windows administrator gate (`REQ-12` / `TC-12-*`), run by
`.github/workflows/windows-agent.yml` on Windows Server 2022 and 2025:

```powershell
$env:TALUS_WINDOWS_INTEGRATION='1'
node tests/run-suites.mjs --gate M5
```

It starts real Windows services and scheduled tasks, collects metrics, exercises
configuration upgrades and rollback, and verifies detached removal. The CI workflow
requires this gate before publishing an image. Running M1–M4 on Linux or merely
cross-compiling the Windows executable does not satisfy M5. Execution records are
uploaded separately per Windows runner. Server 2019 needs deployment-specific
acceptance; it is not covered by these hosted runners.
