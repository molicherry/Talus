# Frontend tests

[Home](../../README.md) · [简体中文](README.zh-CN.md) · [Development](../../docs/development.md) · [Acceptance gates](../../tests/README.md) · [Browser checks](#ui-regression-suite)

Start in `frontend/` with Node.js 24 and run `npm ci` once. The [package scripts](../package.json) run the following checks.

| Goal | Command |
| --- | --- |
| Check TypeScript helpers and locale files | `npm test` |
| Check browser behavior against a production build | `npm run test:ui` |
| Reuse a fresh build in `dist/` | `npm run test:ui:built` |
| Focus on usage logs or system settings | `npm run test:usage-ui` or `npm run test:settings-ui` |
| Verify the browser, Hub, database and SSH peer together | Run the [M4 acceptance gate](../../tests/README.md#running) from the repository root with an isolated database |

## Suites

[tests/run.sh](run.sh) compiles selected TypeScript modules with the project's `tsc`, rewrites local test imports and runs every `*.test.mjs` file in this directory with Node. When testing a new TypeScript module add its compile step as well as its test. Generated `.compiled-*.mjs` files are temporary. Avoid running two copies against the same checkout at once.

| Area | What the Node checks cover |
| --- | --- |
| Query and authentication | Deduplication, invalidation by key array, stale state, cancellation, render flags, unauthorized responses and account switches |
| API contracts | Error reasons, field messages, credential rows, key errors, route settings, usage-log decoding and session caches |
| Interface | English/Chinese keys and interpolation, favicon, monitoring series and chart axes |
| Terminal | Connection state, controls, preferences, input and message splitting |
| Updates | Release-note selection, fallback, timestamps, canonical URLs and cache revalidation |

`query-flags.test.mjs` exercises `computeQueryFlags` directly. A mounted React regression for `useMutation.reset` remains a coverage gap.

## UI regression suite

`ui-regressions.browser.mjs` exercises the production build in Chromium with
mock API responses and synthetic credentials. It never needs a running backend
or access to real servers. Browser checks use the pinned Playwright development dependency. Install Chromium once.

```bash
npx playwright install chromium
npm run test:ui
```

`npm run test:ui` builds once and runs the UI regression, usage log, terminal, file, settings and bootstrap browser suites. CI runs
`npm run test:ui:built` after its production build and Chromium installation.

The suite covers draft-key collisions and visibility state, delayed and failed
secret loads, retry/cancellation, all four refresh-error pages (including cached
empty data), deletion/password modal focus and pending states, the mobile
drawer, 44px mobile list controls, keyboard/touch charts, and theme contrast.
It also checks desktop sidebar persistence across reloads and breakpoints,
keyboard and permission handling in the page switcher, motion preferences,
scroll and draft preservation, filtering on refreshed dashboard data and
long inventory rows at 320px. The terminal suite verifies that sidebar changes
resize the PTY without reopening the socket or intercepting Ctrl+K. It also
checks that custom browser font sizes keep the navigation buttons, drawer
and terminal height aligned with the page layout.
Run it after building without a production `VITE_API_BASE_URL` override.

The main UI runner reads these optional environment variables.

- `PLAYWRIGHT_MODULE`: an existing Playwright module path instead of a local installation.
- `CHROMIUM_EXECUTABLE`: an existing Chromium executable instead of the bundled browser.
- `CHROMIUM_ARGS`: a JSON array of launch arguments for the local test environment.
- `UI_TEST_FILTER`: a regular expression selecting scenario names.
- `UI_TEST_PORT`: the local preview port (default `4177`).
- `UI_TEST_SCREENSHOTS`: a directory for optional inspection screenshots.

## Usage log tests

`npm test` also verifies filter normalization, exact string IDs and opaque
cursors, the frozen page store, 20-page LRU, 100-page cursor history,
changed-page rereads, update comparison, and the 50-entry/10-minute detail cache.

The production-build browser suite uses mocked APIs and no backend:

```bash
npm run test:usage-ui
```

It supports the same optional Playwright/Chromium environment overrides as the
main UI suite. It checks frozen time ranges and cached previous pages,
URL-linked on-demand details, running/terminal polling, first-page update
probes, current-session 403 cleanup, non-admin access, request filtering and
320/375/390 px mobile layouts, touch selection/detail/pagination, and custom
versus relative time refresh. The default preview port is 4178 (`UI_TEST_PORT` overrides it).

Identity-filter browser cases also cover name/prefix/deleted labels and URL
restoration, precise IDs above JavaScript's integer range, historical manual
IDs, PostgreSQL bigint bounds, numeric names, clearing and repeated selection,
keyboard retry, late-search cancellation, account-switch cleanup and a pending
label lookup superseded by a same-ID selection.

## File transfers

`files.browser.mjs` covers SFTP path handling, CRUD confirmation, binary transfer, cancellation, mobile layout, upload recovery after reload, discard, text-edit conflicts, recursive folder upload/ZIP download, and Range/If-Range download recovery. It is included in `test:ui:built`. Backend acceptance uses real local SSH/SFTP peers in [internal/testutil](../../backend/internal/testutil), with tests for route/host-key validation, exact bytes, timeouts, partial writes, permissions, upload recovery tokens and archive bounds.

## System settings

`npm run test:settings-ui` builds and runs `settings.browser.mjs`. It checks
explicit empty/false overrides, deployment reset, restart indicators,
retention confirmation, fields frozen during save, version conflicts,
non-admin access, and Chinese mobile layout. The suite uses mock APIs;
[settings_startup_test.go](../../backend/cmd/server/settings_startup_test.go) separately starts the real Hub
against an isolated database to verify authentication, audit, persistence,
restart and reset. Settings cases are indexed as `TC-10-*` in the M4 gate.
