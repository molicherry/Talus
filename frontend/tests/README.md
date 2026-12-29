# Frontend tests

Zero-dependency test suites (plain `node` + the project's own `tsc`) that guard
the hand-rolled replacements introduced during the frontend bundle-optimization
session. Run with:

```bash
npm test          # from frontend/
# or
bash tests/run.sh
```

## Suites

| File | Tests | Why it exists |
|------|-------|---------------|
| `query-layer.test.mjs` | The **actual compiled** `src/lib/query.ts` cache layer (dedup, retry, error, array-prefix invalidation, inactive-stale marking) | Guards 3 real bugs: (1) `invalidateQueries` matched JSON-string prefixes instead of queryKey **arrays**, (2) inactive (unmounted) entries weren't marked stale, (3) concurrent fetches weren't deduped |
| `i18n-locale.test.mjs` | The **actual** `src/i18n/locales/*.json` (en↔zh-CN key parity, no plural forms, simple `{{name}}` placeholders, no empty strings) | Guards locale drift: a zh-only key silently falls back to English (or worse, renders the raw key) — caught the real `terminal.disconnected` missing-in-en bug |
| `query-flags.test.mjs` | The **actual** `computeQueryFlags` render-flag logic extracted from `useQuery` | Guards the isLoading first-render-flash bug: a fresh enabled query must report `isLoading=true` on first render (react-query parity), a disabled one `false` |
| `credential-rows.test.mjs` | Credential draft validation and serialization | Guards duplicate-key overwrites, blank-row collisions, stable identities and literal object keys |
| `release-notes.test.mjs` | The actual compiled Release-body language selector | Covers bilingual selection, shared changelog, missing/empty translations, legacy notes, code examples and malformed block fallback |
| `release-update-api.test.mjs` | The actual Release API decoder and request options | Covers nanosecond UTC timestamps, nullable results, browser cache revalidation and canonical GitHub HTTPS links |

The `query-layer.test.mjs` suite compiles `src/lib/query.ts` to a gitignored
temp module first (the file is TypeScript with React imports, so it can't be
`import`ed directly by node). `tests/run.sh` handles that step.

> `query-flags.test.mjs` verifies the pure `computeQueryFlags` logic for query
> render flags. It does not mount React hooks or verify the `setState` path in
> `useMutation.reset`. A dedicated React-renderer regression for that reset path
> remains a coverage gap; historical manual browser checks have no retained
> evidence in this repository and are not a current automated test result.

## UI regression suite

`ui-regressions.browser.mjs` exercises the production build in Chromium with
mock API responses and synthetic credentials. It never needs a running backend
or access to real servers. The regular `npm test` suite remains dependency-free;
browser checks use the pinned Playwright development dependency:

```bash
npm ci
npx playwright install chromium
npm run test:ui
```

`npm run test:ui` builds once and runs all browser suites. CI runs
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

Optional environment variables:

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

`files.browser.mjs` covers SFTP path handling, CRUD confirmation, binary transfer, cancellation, mobile layout, upload recovery after reload, discard, text-edit conflicts, recursive folder upload/ZIP download, and Range/If-Range download recovery. It is included in `test:ui:built`. Backend acceptance uses real local SSH/SFTP peers in `internal/testutil`, with tests for route/host-key validation, exact bytes, timeouts, partial writes, permissions, signed recovery tokens and archive bounds.

## System settings

`npm run test:settings-ui` builds and runs `settings.browser.mjs`. It checks
explicit empty/false overrides, deployment reset, restart indicators,
retention confirmation, fields frozen during save, version conflicts,
non-admin access, and Chinese mobile layout. The suite uses mock APIs;
`backend/cmd/server/settings_startup_test.go` separately starts the real Hub
against an isolated database to verify authentication, audit, persistence,
restart and reset. Settings cases are indexed as `TC-10-*` in the M4 gate.
