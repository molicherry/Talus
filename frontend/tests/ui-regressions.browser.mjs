// Optional browser regression suite. Build first; all API traffic is mocked.
// See tests/README.md for browser setup and environment overrides.
import assert from "node:assert/strict";

import { nameSuite, recordCase, writeReport } from "./lib/case-report.mjs";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const root = fileURLToPath(new URL("../", import.meta.url));
const port = Number(process.env.UI_TEST_PORT ?? 4177);

const base = `http://127.0.0.1:${port}`;
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "preview",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--strictPort",
  ],
  { cwd: root, stdio: "pipe" },
);
let serverOutput = "";
server.stdout.on("data", (data) => {
  serverOutput += data;
});
server.stderr.on("data", (data) => {
  serverOutput += data;
});

async function until(check, description = "condition", timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(20);
  }
  throw new Error(`Timed out: ${description}`);
}
function gate() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
const valueIs = (locator, expected) =>
  until(async () => (await locator.inputValue()) === expected, `input value ${expected}`);
async function capture(page, name) {
  if (!process.env.UI_TEST_SCREENSHOTS) return;
  await mkdir(process.env.UI_TEST_SCREENSHOTS, { recursive: true });
  await page.screenshot({
    path: join(process.env.UI_TEST_SCREENSHOTS, `${name}.png`),
    fullPage: true,
  });
}
const timestamp = "2026-01-01T00:00:00Z";
const serverFixture = (id) => ({
  id,
  name: id === 1 ? "Alpha" : "Beta",
  host: `server-${id}.example.test`,
  port: 22,
  owner_id: 1,
  status: "online",
  created_at: timestamp,
  credential_id: 1,
  latest_metrics: { cpu_percent: 0, memory_percent: 25, disk_percent: 40 },
});
const serviceFixture = (id) => ({
  id,
  name: `service-${id}`,
  display_name: `Service ${id}`,
  base_url: "https://example.test",
  description: "original",
  created_at: timestamp,
  credential_hints: { token: "first hint", token2: "second hint" },
});

async function fixture(browser, mobile = false, role = "admin") {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
    locale: "en-US",
  });
  await context.addInitScript((role) => {
    localStorage.setItem(
      "auth_token",
      `test.${btoa(JSON.stringify({ uid: 1, username: "review-user", role, exp: Date.now() / 1000 + 3600 }))}.test`,
    );
    localStorage.setItem("i18nextLng", "en");
    localStorage.setItem("talus-theme", "light");
  }, role);
  const state = {
    servers: [serverFixture(1), serverFixture(2)],
    services: [serviceFixture(1), serviceFixture(2)],
    credentials: [
      {
        id: 1,
        name: "SSH example",
        auth_type: "password",
        username: "root",
        created_at: timestamp,
      },
    ],
    failReads: new Set(),
    writes: [],
    counts: new Map(),
    custom: null,
    errors: [],
  };
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const body = method === "PUT" || method === "POST" || method === "PATCH" ? request.postDataJSON() : undefined;
    const key = `${method} ${path}`;
    state.counts.set(key, (state.counts.get(key) ?? 0) + 1);
    if (method !== "GET") state.writes.push({ path, method, body });
    const reply = (data, status = 200) =>
      route
        .fulfill({
          status,
          contentType: "application/json",
          body: status === 204 ? "" : JSON.stringify(status >= 400 ? data : { data }),
        })
        .catch(() => {});
    if (state.custom && (await state.custom({ path, method, body, reply, url }))) return;
    if (path === "/api/v1/updates") return reply({
      current_version: "v0.12.0", latest_release: null, update_available: false, checked_at: null,
    });
    if (method === "GET" && state.failReads.has(path))
      return reply({ error: { reason: "internal_error", code: 503 } }, 503);
    if (path === "/api/v1/servers/summary" || path === "/api/v1/servers")
      return reply(state.servers);
    if (/\/servers\/\d+\/metrics$/.test(path)) {
      const stat = url.searchParams.get("stat") ?? "avg";
      const fromMs = Date.parse(url.searchParams.get("from"));
      const toMs = Date.parse(url.searchParams.get("to"));
      const requestedRaw = url.searchParams.get("interval") ?? "auto";
      // The backend resolves "auto" to the finest granularity the budget allows;
      // the mock mirrors that so the chart aligns to the same grid.
      const effective =
        requestedRaw === "auto"
          ? toMs - fromMs <= 3600000
            ? "1m"
            : toMs - fromMs <= 21600000
              ? "5m"
              : toMs - fromMs <= 86400000
                ? "15m"
                : toMs - fromMs <= 604800000
                  ? "1h"
                  : "6h"
          : requestedRaw;
      const requested = requestedRaw;
      const interval =
        { "1m": 60000, "5m": 300000, "15m": 900000, "1h": 3600000, "6h": 21600000 }[effective] ?? 60000;
      const first = Math.floor(fromMs / interval) * interval;
      const last = toMs;
      const points = [];
      for (let time = first, index = 0; time <= last; time += interval, index++) {
        if (index === 1) continue; // A gap must remain distinct from real zero.
        points.push({
          time: new Date(time).toISOString(),
          // The newest sample inside the bucket, not the bucket start.
          sampled_at: new Date(Math.min(time + interval - 1000, toMs)).toISOString(),
          cpu_percent: index === 0 ? 0 : 30,
          memory_percent: 25,
          disk_percent: 40,
          load_1: 1,
          load_5: 1,
          load_15: 1,
          swap_percent: 0,
          net_recv_rate: 1000,
          net_sent_rate: 2000,
          disk_read_rate: 3000,
          disk_write_rate: 4000,
          cpu_peak: index === 0 ? 0 : 60,
          memory_peak: 50,
          disk_peak: 80,
          swap_peak: 0,
          load_1_peak: 2,
          load_5_peak: 2,
          load_15_peak: 2,
          net_recv_peak: 5000,
          net_sent_peak: 6000,
          disk_read_peak: 7000,
          disk_write_peak: 8000,
          net_recv_coverage: 60,
          net_sent_coverage: 60,
          disk_read_coverage: 60,
          disk_write_coverage: 60,
          // Per-bucket statistics: the window average is sum/count, never the mean
          // of bucket means (F06).
          cpu_sum: index === 0 ? 0 : 30,
          cpu_count: 1,
          memory_percent_sum: 25,
          memory_percent_count: 1,
          disk_percent_sum: 40,
          disk_percent_count: 1,
          swap_percent_sum: 0,
          swap_percent_count: 1,
          load1_sum: 1,
          load1_count: 1,
          load5_sum: 1,
          load5_count: 1,
          load15_sum: 1,
          load15_count: 1,
        });
      }
      // The endpoint answers with the §4.2.1 envelope, never a bare array.
      return reply({
        server_id: 1,
        from: url.searchParams.get("from"),
        to: url.searchParams.get("to"),
        requested_interval: requested,
        actual_interval: effective,
        coarsen_reason: "",
        stat,
        coverage: 0.75,
        source: effective === "6h" ? "rollup" : "raw",
        downsampled: effective === "6h",
        points,
      });
    }
    if (/\/servers\/\d+$/.test(path)) {
      if (method === "DELETE") {
        state.servers = state.servers.filter((s) => s.id !== Number(path.split("/").at(-1)));
        return reply(null, 204);
      }
      return reply(state.servers.find((s) => s.id === Number(path.split("/").at(-1))));
    }
    if (path === "/api/v1/services") return reply(state.services);
    if (/\/services\/\d+\/credentials$/.test(path))
      return reply({ token: "first-example", token2: "second-example" });
    if (/\/services\/\d+$/.test(path)) {
      const id = Number(path.split("/").at(-1));
      if (method === "PUT")
        state.services = state.services.map((s) => (s.id === id ? { ...s, ...body } : s));
      return reply(state.services.find((s) => s.id === id));
    }
    if (path === "/api/v1/credentials") return reply(state.credentials);
    if (/\/credentials\/\d+\/reveal$/.test(path)) return reply({ password: "old-example" });
    if (/\/credentials\/\d+$/.test(path)) return reply({ ...state.credentials[0], ...body });
    if (path === "/api/v1/auth/password") return reply(null, 204);
    if (path === "/api/v1/api-keys") return reply([]);
    return reply({ version: "dev" });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => state.errors.push(error.message));
  return { page, context, state, goto: (path) => page.goto(`${base}${path}`) };
}

let browser;
let passed = 0;
let failed = 0;
async function test(name, run, mobile = false, role = "admin") {
  if (process.env.UI_TEST_FILTER && !new RegExp(process.env.UI_TEST_FILTER).test(name)) return;
  recordCase(name);
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
    args: JSON.parse(process.env.CHROMIUM_ARGS ?? "[]"),
  });
  const f = await fixture(browser, mobile, role);
  try {
    await run(f);
    assert.deepEqual(f.state.errors, [], "No uncaught page errors");
    passed++;
    console.log(`PASS ${name}`);
  } catch (error) {
    recordCase(name, false);
    failed++;
    console.error(`FAIL ${name}: ${error.stack}`);
  } finally {
    await f.context.close();
    await browser.close();
    browser = undefined;
  }
}

try {
  await until(async () => {
    if (server.exitCode !== null) throw new Error(serverOutput);
    return fetch(base)
      .then((r) => r.ok)
      .catch(() => false);
  }, "preview server");
  for (const mobile of [false, true]) {
    await test(`API key rotation confirms, replaces and copies (${mobile ? "mobile" : "desktop"})`, async ({ page, state, goto }) => {
      let key = { id: 7, name: "Automation", key_prefix: "abcdef01", scopes: ["servers:read"], server_ids: [99], created_at: timestamp, permissions_revision: "1" };
      const pending = gate();
      const raw = "synthetic-rotated-key-value";
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", { value: { writeText: async (value) => { window.copiedKey = value; } } });
      });
      state.custom = async ({ path, method, body, reply }) => {
        if (path === "/api/v1/api-keys" && method === "GET") { await reply([key]); return true; }
        if (path === "/api/v1/api-keys/7/rotate") {
          assert.deepEqual(body, { expected_revision: "1" });
          await pending.promise;
          key = { ...key, key_prefix: "12345678", permissions_revision: "2" };
          await reply({ key: raw, api_key: key }); return true;
        }
        if (path === "/api/v1/api-keys/7/reveal") { await reply(raw); return true; }
        return false;
      };
      await goto("/api-keys");
      const rotate = page.getByRole("button", { name: "Rotate key", exact: true });
      await rotate.click();
      assert.equal(state.writes.length, 0, "opening confirmation must not rotate");
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal(state.writes.length, 0, "cancelling must not rotate");
      await rotate.click();
      const confirm = page.getByRole("dialog", { name: "Rotate key", exact: true });
      await confirm.getByText(/old key will stop working immediately/).waitFor();
      await confirm.getByRole("button", { name: "Replace key", exact: true }).click();
      await until(() => state.writes.length === 1);
      assert.equal(await confirm.getByRole("button", { name: "Replacing…", exact: true }).isDisabled(), true);
      assert.equal(await confirm.getByRole("button", { name: "Cancel", exact: true }).isDisabled(), true);
      await page.keyboard.press("Escape");
      assert.equal(await confirm.isVisible(), true);
      pending.release();
      const result = page.getByRole("dialog", { name: "API key replaced", exact: true });
      await result.getByText(raw, { exact: true }).waitFor();
      await result.getByRole("button", { name: "Copy", exact: true }).click();
      assert.equal(await page.evaluate(() => window.copiedKey), raw);
      await result.getByRole("button", { name: "Close", exact: true }).click();
      await until(async () => (await page.locator("tbody").textContent()).includes("12345678"));
      assert.equal(await page.getByText(raw, { exact: true }).count(), 0, "raw key must not remain in list");
      await page.locator("tbody").getByRole("button", { name: "Copy", exact: true }).click();
      await until(() => state.counts.has("GET /api/v1/api-keys/7/reveal"));
      assert.deepEqual(key.scopes, ["servers:read"]);
      assert.deepEqual(key.server_ids, [99]);
      assert.equal(state.writes.length, 1, "rotation must not retry");
    }, mobile);
  }
  for (const mobile of [false, true]) {
    await test(`API key rotation preserves and advances an open edit draft (${mobile ? "mobile" : "desktop"})`, async ({ page, state, goto }) => {
      let key = { id: 7, name: "Draft key", key_prefix: "abcdef01", scopes: ["servers:read"], server_ids: [1], created_at: timestamp, permissions_revision: "1" };
      state.custom = async ({ path, method, body, reply }) => {
        if (path === "/api/v1/api-keys" && method === "GET") { await reply([key]); return true; }
        if (path.endsWith("/rotate")) {
          assert.equal(body.expected_revision, key.permissions_revision);
          key = { ...key, key_prefix: "12345678", permissions_revision: "2" };
          await reply({ key: "synthetic-rotated-draft-key", api_key: key }); return true;
        }
        if (path === "/api/v1/api-keys/7" && method === "PATCH") {
          if (body.expected_revision !== key.permissions_revision) await reply({ error: { code: 409, reason: "api_key_revision_conflict" } }, 409);
          else { key = { ...key, ...body, permissions_revision: "3" }; await reply(key); }
          return true;
        }
        return false;
      };
      await goto("/api-keys");
      await page.getByRole("button", { name: "Edit permissions", exact: true }).click();
      await page.getByLabel("Read metrics", { exact: true }).check();
      await page.getByLabel("Beta", { exact: true }).check();
      await page.getByRole("button", { name: "Rotate key", exact: true }).click();
      await page.getByRole("button", { name: "Replace key", exact: true }).click();
      await page.getByRole("dialog", { name: "API key replaced", exact: true }).getByRole("button", { name: "Close", exact: true }).click();
      assert.equal(await page.getByLabel("Read metrics", { exact: true }).isChecked(), true);
      assert.equal(await page.getByLabel("Beta", { exact: true }).isChecked(), true);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await until(() => state.writes.some((w) => w.method === "PATCH"));
      assert.deepEqual(state.writes.find((w) => w.method === "PATCH").body, { expected_revision: "2", scopes: ["servers:read", "metrics:read"], server_ids: [1, 2] });
      await until(async () => await page.getByRole("heading", { name: "Edit permissions: Draft key" }).count() === 0);
      assert.equal(key.permissions_revision, "3");
    }, mobile);
  }

  await test("API key rotation does not advance a draft past another administrator's edit", async ({ page, state, goto }) => {
    let keys = [7, 8].map((id) => ({ id, name: `Key ${id}`, key_prefix: `abcdef0${id}`, scopes: ["servers:read"], created_at: timestamp, permissions_revision: "1" }));
    state.custom = async ({ path, method, body, reply }) => {
      if (path === "/api/v1/api-keys" && method === "GET") { await reply(keys); return true; }
      if (path.endsWith("/rotate")) {
        const id = Number(path.split("/").at(-2));
        const current = keys.find((key) => key.id === id);
        assert.equal(body.expected_revision, current.permissions_revision);
        const updated = { ...current, key_prefix: `rotated${id}`, permissions_revision: String(Number(current.permissions_revision) + 1) };
        keys = keys.map((key) => key.id === id ? updated : key);
        await reply({ key: `synthetic-rotated-${id}`, api_key: updated }); return true;
      }
      if (path === "/api/v1/api-keys/7" && method === "PATCH") {
        if (body.expected_revision !== keys[0].permissions_revision) await reply({ error: { code: 409, reason: "api_key_revision_conflict" } }, 409);
        else { keys[0] = { ...keys[0], ...body }; await reply(keys[0]); }
        return true;
      }
      return false;
    };
    await goto("/api-keys");
    const firstRow = page.locator("tbody tr").filter({ hasText: "Key 7" });
    await firstRow.getByRole("button", { name: "Edit permissions", exact: true }).click();
    await page.getByLabel("Read metrics", { exact: true }).check();
    // Another administrator changes Key 7. Rotating Key 8 refreshes the list,
    // while Key 7's open draft must retain its original baseline.
    keys[0] = { ...keys[0], scopes: ["services:read"], permissions_revision: "2" };
    await page.locator("tbody tr").filter({ hasText: "Key 8" }).getByRole("button", { name: "Rotate key", exact: true }).click();
    await page.getByRole("button", { name: "Replace key", exact: true }).click();
    await page.getByRole("dialog", { name: "API key replaced", exact: true }).getByRole("button", { name: "Close", exact: true }).click();
    await firstRow.getByText("Read services", { exact: true }).waitFor();
    await firstRow.getByRole("button", { name: "Rotate key", exact: true }).click();
    await page.getByRole("button", { name: "Replace key", exact: true }).click();
    await page.getByRole("dialog", { name: "API key replaced", exact: true }).getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText(/These permissions were changed elsewhere/).waitFor();
    assert.equal(state.writes.find((w) => w.method === "PATCH").body.expected_revision, "1");
    assert.deepEqual(keys[0].scopes, ["services:read"], "rotation must not authorize overwriting another admin's policy");
    assert.equal(await page.getByLabel("Read metrics", { exact: true }).isChecked(), true);
    assert.equal(await page.getByRole("button", { name: "Save", exact: true }).isDisabled(), true);
  });

  for (const status of [409, 503]) {
    await test(`API key rotation requires reload after ${status}`, async ({ page, state, goto }) => {
      let key = { id: 7, name: "Shared", key_prefix: "abcdef01", scopes: ["servers:read"], created_at: timestamp, permissions_revision: "1" };
      let failReload = false;
      state.custom = async ({ path, method, reply }) => {
        if (path === "/api/v1/api-keys" && method === "GET") {
          if (failReload) await reply({ error: { reason: "unavailable", code: 503 } }, 503);
          else await reply([key]);
          return true;
        }
        if (path.endsWith("/rotate")) {
          key = { ...key, permissions_revision: "2" }; failReload = true;
          await reply({ error: { reason: status === 409 ? "api_key_revision_conflict" : "unavailable", code: status } }, status);
          return true;
        }
        return false;
      };
      await goto("/api-keys");
      const rotate = page.getByRole("button", { name: "Rotate key", exact: true });
      await rotate.click();
      await page.getByRole("button", { name: "Replace key", exact: true }).click();
      await page.getByText(/Reload the list before another replacement/).waitFor();
      assert.equal(await rotate.isDisabled(), true);
      await page.getByRole("button", { name: "Reload key list", exact: true }).click();
      await until(async () => !(await page.getByRole("button", { name: "Reload key list", exact: true }).isDisabled()));
      assert.equal(await rotate.isDisabled(), true, "failed reload must not allow another rotation");
      failReload = false;
      await page.getByRole("button", { name: "Reload key list", exact: true }).click();
      await until(async () => !(await rotate.isDisabled()));
      assert.equal(state.writes.length, 1, "uncertain/conflicting writes must not retry automatically");
    });
  }
  for (const mobile of [false, true]) {
    await test(`API key permissions preserve the key and omitted server scope (${mobile ? "mobile" : "desktop"})`, async ({ page, state, goto }) => {
      let key = { id: 7, name: "Legacy automation", key_prefix: "abcdef01", scopes: ["servers:read", "metrics:read"], server_ids: [1, 99], created_at: timestamp, permissions_revision: "1" };
      state.custom = async ({ path, method, body, reply }) => {
        if (path === "/api/v1/api-keys" && method === "GET") { await reply([key]); return true; }
        if (path === "/api/v1/api-keys/7" && method === "PATCH") {
          key = { ...key, ...body, permissions_revision: String(Number(key.permissions_revision) + 1) };
          await reply(key); return true;
        }
        return false;
      };
      await goto("/api-keys");
      await page.getByRole("button", { name: "Edit permissions", exact: true }).click();
      assert.equal(await page.getByLabel("Read servers", { exact: true }).isChecked(), true);
      assert.equal(await page.getByLabel("Unavailable server #99", { exact: true }).isChecked(), true);
      await page.getByLabel("Read metrics", { exact: true }).uncheck();
      await page.getByLabel("Read services", { exact: true }).check();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await until(() => state.writes.some((w) => w.method === "PATCH"));
      const first = state.writes.find((w) => w.method === "PATCH");
      assert.deepEqual(first.body, { expected_revision: "1", scopes: ["servers:read", "services:read"] });
      await until(async () => await page.getByRole("heading", { name: "Edit permissions: Legacy automation" }).count() === 0);
      await page.getByRole("button", { name: "Edit permissions", exact: true }).click();
      await page.getByRole("button", { name: "All servers", exact: true }).click();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await until(() => state.writes.filter((w) => w.method === "PATCH").length === 2);
      assert.deepEqual(state.writes.filter((w) => w.method === "PATCH")[1].body, { expected_revision: "2", server_ids: [] });
      assert.equal(state.counts.has("GET /api/v1/api-keys/7/reveal"), false, "editing must not reveal the key");
    }, mobile);
  }

  await test("API key permissions conflict preserves draft and reloads latest", async ({ page, state, goto }) => {
    let key = { id: 7, name: "Shared", key_prefix: "abcdef01", scopes: ["servers:read"], created_at: timestamp, permissions_revision: "1" };
    let conflict = true;
    state.custom = async ({ path, method, body, reply }) => {
      if (path === "/api/v1/api-keys" && method === "GET") { await reply([key]); return true; }
      if (path === "/api/v1/api-keys/7" && method === "PATCH") {
        if (conflict) {
          key = { ...key, scopes: ["services:read"], permissions_revision: "2" };
          await reply({ error: { code: 409, reason: "api_key_revision_conflict" } }, 409);
        } else { key = { ...key, ...body, permissions_revision: "3" }; await reply(key); }
        return true;
      }
      return false;
    };
    await goto("/api-keys");
    await page.getByRole("button", { name: "Edit permissions", exact: true }).click();
    await page.getByLabel("Read metrics", { exact: true }).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText(/These permissions were changed elsewhere/).waitFor();
    assert.equal(await page.getByLabel("Read metrics", { exact: true }).isChecked(), true);
    assert.equal(await page.getByRole("button", { name: "Save", exact: true }).isDisabled(), true);
    await page.getByRole("button", { name: "Load latest and discard draft" }).click();
    await until(async () => await page.getByLabel("Read services", { exact: true }).isChecked());
    assert.equal(await page.getByLabel("Read metrics", { exact: true }).isChecked(), false);
    conflict = false;
    await page.getByLabel("Read servers", { exact: true }).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await until(() => state.writes.filter((w) => w.method === "PATCH").length === 2);
    assert.equal(state.writes.filter((w) => w.method === "PATCH")[1].body.expected_revision, "2");
  });

  await test("API key permissions keep server restrictions when server loading fails", async ({ page, state, goto }) => {
    const key = { id: 7, name: "Restricted", key_prefix: "abcdef01", scopes: ["servers:read"], server_ids: [99], created_at: timestamp, permissions_revision: "1" };
    state.custom = async ({ path, method, body, reply }) => {
      if (path === "/api/v1/servers" || path === "/api/v1/servers/summary") { await reply({ error: { code: 503, reason: "unavailable" } }, 503); return true; }
      if (path === "/api/v1/api-keys" && method === "GET") { await reply([key]); return true; }
      if (path === "/api/v1/api-keys/7" && method === "PATCH") { await reply({ ...key, ...body, permissions_revision: "2" }); return true; }
      return false;
    };
    await goto("/api-keys");
    await page.getByRole("button", { name: "Edit permissions", exact: true }).click();
    await page.getByText(/Failed to load servers/).waitFor();
    await page.getByLabel("Read metrics", { exact: true }).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await until(() => state.writes.some((w) => w.method === "PATCH"));
    assert.equal(Object.hasOwn(state.writes.find((w) => w.method === "PATCH").body, "server_ids"), false);
  });

  await test("API key permissions preserve legacy wildcard and detect old backend", async ({ page, state, goto }) => {
    const legacy = { id: 7, name: "Wildcard", key_prefix: "abcdef01", scopes: ["*"], server_ids: [99], created_at: timestamp, permissions_revision: "1" };
    const oldBackend = { id: 8, name: "Old backend", key_prefix: "abcdef02", scopes: null, created_at: timestamp };
    state.custom = async ({ path, method, body, reply }) => {
      if (path === "/api/v1/api-keys" && method === "GET") { await reply([legacy, oldBackend]); return true; }
      if (path === "/api/v1/api-keys/7" && method === "PATCH") { await reply({ ...legacy, ...body, permissions_revision: "2" }); return true; }
      return false;
    };
    await goto("/api-keys");
    const buttons = page.getByRole("button", { name: "Edit permissions", exact: true });
    await until(async () => await buttons.count() === 2);
    assert.equal(await buttons.nth(1).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Rotate key", exact: true }).nth(1).isDisabled(), true);
    await buttons.first().click();
    await page.getByText(/This key has legacy scopes/).waitFor();
    await page.getByRole("button", { name: "All servers", exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await until(() => state.writes.some((w) => w.method === "PATCH"));
    assert.deepEqual(state.writes.find((w) => w.method === "PATCH").body, { expected_revision: "1", server_ids: [] });
  });

  for (const mobile of [false, true]) {
    await test(`upstream release badge opens notes and restores focus (${mobile ? "mobile" : "desktop"})`, async ({ page, state, goto }) => {
      state.custom = async ({ path, reply }) => {
        if (path !== "/api/v1/updates") return false;
        await reply({
          current_version: "v0.12.0", update_available: true, checked_at: timestamp,
          latest_release: {
            version: "v0.13.0", published_at: timestamp,
            notes: "## Highlights\n- **Improved** SSH routes\n\n`ssh server`\n\n[Pull request](https://github.com/molicherry/Talus/pull/1)\n\n[Unsafe](javascript:alert%281%29)\n\n![Remote image](https://example.test/image.png)\n\n<script>window.releaseInjected = true</script>",
            url: "https://github.com/molicherry/Talus/releases/tag/v0.13.0",
          },
        });
        return true;
      };
      await goto("/servers");
      if (mobile) await page.getByRole("button", { name: "Open navigation", exact: true }).click();
      const badge = page.getByRole("button", { name: "View new version v0.13.0", exact: true });
      await badge.waitFor();
      assert.equal(await page.locator('p[title="v0.12.0"]').textContent(), "v0.12.0", "sidebar uses the same deployed version as the dialog");
      const badgeBox = await badge.boundingBox();
      assert.ok(badgeBox.y + badgeBox.height <= page.viewportSize().height, "badge stays in the sidebar footer");
      await badge.click();
      const dialog = page.getByRole("dialog", { name: "New version v0.13.0 available" });
      await dialog.waitFor();
      assert.ok((await dialog.textContent()).includes("v0.12.0"));
      assert.ok((await dialog.textContent()).includes("Improved SSH routes"));
      assert.equal(await dialog.getByRole("heading", { name: "Highlights", exact: true }).count(), 1);
      assert.equal(await dialog.locator("li strong").textContent(), "Improved");
      assert.equal(await dialog.locator("code").textContent(), "ssh server");
      assert.equal(await dialog.locator("script, img").count(), 0);
      assert.equal(await dialog.locator('a[href^="javascript:"], a[href^="data:"]').count(), 0);
      assert.equal(await dialog.getByRole("link", { name: "Unsafe", exact: true }).count(), 0);
      assert.equal(await page.evaluate(() => window.releaseInjected), undefined, "raw HTML must never execute");
      assert.equal(await dialog.getByRole("link", { name: "All releases and upgrade notes" }).getAttribute("href"), "https://github.com/molicherry/Talus/releases");
      const link = dialog.getByRole("link", { name: "View on GitHub" });
      assert.equal(await link.getAttribute("href"), "https://github.com/molicherry/Talus/releases/tag/v0.13.0");
      assert.equal(await link.getAttribute("target"), "_blank");
      const box = await dialog.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width, "dialog fits the viewport");
      await capture(page, `release-update-${mobile ? "mobile" : "desktop"}`);
      await page.keyboard.press("Escape");
      await until(async () => !(await dialog.count()), "release dialog closes");
      assert.equal(await badge.evaluate(element => element === document.activeElement), true);
      if (mobile) {
        assert.equal(await page.getByRole("dialog", { name: "Talus", exact: true }).count(), 1, "drawer remains open behind the release dialog");
        await page.keyboard.press("Escape");
        await until(async () => !(await page.getByRole("dialog").count()), "drawer closes separately");
      }
    }, mobile);
  }
  for (const mobile of [false, true]) {
    await test(`upstream release notes follow the UI language without refetching (${mobile ? "mobile" : "desktop"})`, async ({ page, state, goto }) => {
      state.custom = async ({ path, reply }) => {
        if (path !== "/api/v1/updates") return false;
        await reply({
          current_version: "v0.12.0", update_available: true, checked_at: timestamp,
          latest_release: {
            version: "v0.13.0", published_at: timestamp,
            notes: "<!-- release-notes:en -->\n## English\nImproved SSH routes\n<!-- /release-notes:en -->\n\n<!-- release-notes:zh-CN -->\n## 简体中文\n改进 SSH 路线\n<!-- /release-notes:zh-CN -->\n\n## What's Changed\n* Shared PR list",
            url: "https://github.com/molicherry/Talus/releases/tag/v0.13.0",
          },
        });
        return true;
      };
      await goto("/servers");
      if (mobile) await page.locator('[aria-controls="mobile-navigation"]').click();
      await page.getByRole("button", { name: "View new version v0.13.0", exact: true }).click();
      const englishDialog = page.getByRole("dialog", { name: "New version v0.13.0 available" });
      await englishDialog.waitFor();
      const englishText = await englishDialog.textContent();
      assert.ok(englishText.includes("Improved SSH routes"));
      assert.ok(!englishText.includes("改进 SSH 路线"));
      assert.equal(englishText.split("Shared PR list").length, 2);
      assert.ok(!englishText.includes("<!-- release-notes:"));
      assert.equal(await englishDialog.getByRole("heading", { name: "English", exact: true }).count(), 0, "redundant language heading is hidden");
      await page.keyboard.press("Escape");
      await englishDialog.waitFor({ state: "detached" });
      if (mobile) {
        await page.keyboard.press("Escape");
        await page.locator("#mobile-navigation").waitFor({ state: "detached" });
      }
      await page.getByRole("button", { name: "中文", exact: true }).click();
      if (mobile) await page.locator('[aria-controls="mobile-navigation"]').click();
      await page.getByRole("button", { name: "查看新版本 v0.13.0", exact: true }).click();
      const chineseDialog = page.getByRole("dialog", { name: "发现新版本 v0.13.0" });
      await chineseDialog.waitFor();
      const chineseText = await chineseDialog.textContent();
      assert.ok(chineseText.includes("改进 SSH 路线"));
      assert.ok(!chineseText.includes("Improved SSH routes"));
      assert.equal(chineseText.split("Shared PR list").length, 2);
      assert.equal(state.counts.get("GET /api/v1/updates"), 1, "switching languages reuses the cached Release body");
    }, mobile);
  }
  for (const scenario of ["current", "unavailable"]) {
    await test(`upstream release check stays quiet when ${scenario}`, async ({ page, state, goto }) => {
      state.custom = async ({ path, reply }) => {
        if (path !== "/api/v1/updates") return false;
        if (scenario === "unavailable") await reply({ error: { reason: "internal_error", code: 503 } }, 503);
        else await reply({
          current_version: "v0.13.0", update_available: false, checked_at: timestamp,
          latest_release: {
            version: "v0.13.0", published_at: timestamp, notes: "",
            url: "https://github.com/molicherry/Talus/releases/tag/v0.13.0",
          },
        });
        return true;
      };
      await goto("/servers");
      await page.getByRole("button", { name: "Alpha", exact: true }).waitFor();
      await until(() => (state.counts.get("GET /api/v1/updates") ?? 0) === 1, "single cached update request");
      if (scenario === "current") await page.locator('p[title="v0.13.0"]').waitFor();
      assert.equal(await page.getByRole("button", { name: /^View new version/ }).count(), 0);
      assert.equal(await page.getByRole("dialog").count(), 0);
    });
  }
  for (const mobile of [false, true]) {
    await test(`upstream release refresh clears stale dialogs and upgrade badges (${mobile ? "mobile" : "desktop"})`, async ({ page, state, goto }) => {
      await page.clock.install();
      let available = true;
      let version = "v0.13.0";
      state.custom = async ({ path, reply }) => {
        if (path !== "/api/v1/updates") return false;
        await reply({
          current_version: available ? "v0.12.0" : version,
          update_available: available, checked_at: timestamp,
          latest_release: {
            version, published_at: timestamp,
            notes: available ? "## Highlights\n- Improved routes" : "",
            url: `https://github.com/molicherry/Talus/releases/tag/${version}`,
          },
        });
        return true;
      };
      await goto("/servers");
      if (mobile) await page.locator('[aria-controls="mobile-navigation"]').click();
      await page.getByRole("button", { name: "View new version v0.13.0", exact: true }).click();
      const first = page.getByRole("dialog", { name: "New version v0.13.0 available" });
      await first.waitFor();
      const refresh = async count => {
        await page.clock.fastForward(5 * 60 * 1000 + 1);
        await until(() => (state.counts.get("GET /api/v1/updates") ?? 0) >= count, "update status refresh");
      };
      available = false;
      await refresh(2);
      await first.waitFor({ state: "detached" });
      assert.equal(await page.getByRole("button", { name: /^View new version/ }).count(), 0, "badge disappears after upgrading");
      available = true;
      await refresh(3);
      const badge = page.getByRole("button", { name: "View new version v0.13.0", exact: true });
      await badge.waitFor();
      assert.equal(await first.count(), 0, "returning release must not reopen its dialog automatically");
      await badge.click();
      await first.waitFor();
      version = "v0.14.0";
      await refresh(4);
      await first.waitFor({ state: "detached" });
      await page.getByRole("button", { name: "View new version v0.14.0", exact: true }).waitFor();
      assert.equal(await page.getByRole("dialog", { name: "New version v0.14.0 available" }).count(), 0, "new release needs an explicit click");
    }, mobile);
  }
  for (const mobile of [false, true]) {
    await test(`resident monitoring separates live contact, partial collection and backfill (${mobile ? "mobile" : "desktop"})`, async ({ page, state, goto }) => {
      state.servers[0].monitoring = {
        connection: "online", collection: "partial", data: "stale", deployment: "ready",
        errors: { disk: "timeout", storage: "write_failed" },
        pending_samples: 8, dropped_samples: 2, version: "resident-test",
        last_contact_at: timestamp, last_sample_at: timestamp,
      };
      await goto("/servers/1");
      await page.getByText("Last collection: Partial failure", { exact: true }).waitFor();
      await page.getByText("Disk: Collection timed out", { exact: true }).waitFor();
      await page.getByText("8 samples awaiting storage confirmation · 2 samples dropped in total", { exact: true }).waitFor();
      assert.equal(await page.getByRole("status").filter({ hasText: "Online" }).count(), 1);
      state.servers[0].monitoring = { ...state.servers[0].monitoring, collection: "healthy", data: "backfilling", errors: {}, pending_samples: 4 };
      await until(async () => await page.getByText("Data: Backfilling", { exact: true }).count() === 1, "monitoring refresh", 8000);
      assert.equal(await page.getByText("Disk: Collection timed out", { exact: true }).count(), 0);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      assert.equal(overflow, false, "monitoring status overflows viewport");
      state.failReads.add("/api/v1/servers/1");
      await until(async () => await page.getByRole("alert").count() > 0, "failed refresh message", 12000);
      assert.equal(await page.getByText("Last collection: Healthy", { exact: true }).count(), 1, "failed refresh discarded monitoring status");
      await capture(page, `resident-monitoring-${mobile ? "mobile" : "desktop"}`);
    }, mobile);
  }

  for (const mobile of [false, true]) {
    await test(`resident monitoring covers connection and initial sample states (${mobile ? "mobile" : "desktop"})`, async ({ page, state, goto }) => {
      const base = { deployment: "ready", collection: "healthy", data: "stale", pending_samples: 0, dropped_samples: 0, last_sample_at: timestamp };
      const cases = [
        { status: { ...base, connection: "online", data: "fresh" }, communication: "Healthy", data: "Fresh", warning: false },
        { status: { ...base, connection: "online" }, communication: "Healthy", data: "Updates delayed", warning: true },
        { status: { ...base, connection: "reconnecting" }, communication: "Awaiting recovery", data: "Updates delayed", warning: true, disconnected: true },
        { status: { ...base, connection: "unreachable" }, communication: "Contact lost", data: "Updates delayed", warning: true, disconnected: true },
        { status: { ...base, connection: "unknown", collection: "unknown", last_sample_at: undefined }, communication: "Awaiting contact", data: "Waiting for a sample", warning: false },
        { status: { ...base, connection: "unknown", collection: "unknown", last_sample_at: undefined, deployment: "setup_required", deployment_error: "hub_url_required" }, communication: "Awaiting contact", data: "Waiting for a sample", warning: false, setup: true },
        { status: { ...base, connection: "unknown", collection: "unknown", last_sample_at: undefined, deployment: "pending" }, communication: "Awaiting contact", data: "Waiting for a sample", warning: false, deploymentLabel: "Awaiting deployment or configuration sync" },
        { status: { ...base, connection: "unknown", collection: "unknown", last_sample_at: undefined, deployment: "installing" }, communication: "Awaiting contact", data: "Waiting for a sample", warning: false, deploymentLabel: "Deploying agent" },
        { status: { ...base, connection: "online", data: "fresh", deployment: "pending", deployment_error: "agent_artifact_resuming" }, communication: "Healthy", data: "Fresh", warning: false, deploymentLabel: "Waiting to resume download", waitingTransfer: true, reasonText: "Download progress is saved; deployment will continue from the saved bytes." },
        { status: { ...base, connection: "online", deployment: "pending", deployment_error: "agent_artifact_resuming" }, communication: "Healthy", data: "Updates delayed", warning: true, deploymentLabel: "Waiting to resume download", waitingTransfer: true },
        { status: { ...base, connection: "unknown", collection: "unknown", last_sample_at: undefined, deployment: "pending", deployment_error: "agent_artifact_busy" }, communication: "Awaiting contact", data: "Waiting for a sample", warning: false, deploymentLabel: "Waiting for download capacity", waitingTransfer: true, reasonText: "The download service is busy; deployment will retry automatically." },
        { status: { ...base, connection: "unreachable", data: "fresh", deployment: "pending", deployment_error: "agent_artifact_resuming" }, communication: "Contact lost", data: "Fresh", warning: true, disconnected: true, deploymentLabel: "Waiting to resume download", waitingTransfer: true },
        { status: { ...base, connection: "online", collection: "failed", data: "fresh", deployment: "pending", deployment_error: "agent_artifact_busy" }, communication: "Healthy", data: "Fresh", warning: true, deploymentLabel: "Waiting for download capacity", waitingTransfer: true },
        { status: { ...base, connection: "online", data: "fresh", deployment: "failed", deployment_error: "agent_artifact_busy" }, communication: "Healthy", data: "Fresh", warning: true, deploymentLabel: "Agent deployment failed" },
        { status: { ...base, connection: "online", data: "fresh", deployment: "failed", deployment_error: "deployment_failed" }, communication: "Healthy", data: "Fresh", warning: true, deploymentLabel: "Agent deployment failed" },
        { status: { ...base, connection: "online", collection: "partial", errors: { spool: "write_failed", storage: "write_failed" } }, communication: "Healthy", data: "Updates delayed", warning: true, storage: true },
      ];
      for (const compact of [false, true]) {
        for (const c of cases) {
          state.servers[0].monitoring = c.status;
          state.servers[0].status = ({ online: "online", reconnecting: "checking", unreachable: "offline", unknown: "unknown" })[c.status.connection];
          // A peer with identical labels makes unscoped compact locators ambiguous.
          state.servers[1].monitoring = c.status;
          await goto(compact ? "/servers" : "/servers/1");
          const target = compact
            ? page.getByRole("row").filter({ has: page.getByRole("button", { name: state.servers[0].name, exact: true }) })
            : page.getByRole("main");
          const communication = target.getByText(`Agent communication: ${c.communication}`, { exact: true });
          await communication.waitFor();
          await target.getByText(`Data: ${c.data}`, { exact: true }).waitFor();
          const color = await communication.evaluate((element) => getComputedStyle(element).color);
          // Compare against the actual theme token, not a hard-coded color.
          const expectedColor = await communication.evaluate((element, warning) => {
            const probe = document.createElement("span");
            probe.style.color = `var(--color-${warning ? "warning" : "muted-foreground"})`;
            element.append(probe);
            const color = getComputedStyle(probe).color;
            probe.remove();
            return color;
          }, c.warning);
          assert.equal(color, expectedColor, `incorrect severity: ${JSON.stringify(c.status)}`);
          assert.equal(await target.getByText(/Check the agent service, Hub address/).count(), c.disconnected && !compact ? 1 : 0);
          assert.equal(await target.getByText(/Stored data cannot currently be confirmed/).count(), c.status.last_sample_at && c.status.data === "stale" ? 1 : 0);
          assert.equal(await target.getByText(/Last sample \(node clock\):/).count(), compact ? 0 : 1);
          if (c.deploymentLabel) await target.getByText(c.deploymentLabel, { exact: true }).waitFor();
          if (c.reasonText) await target.getByText(c.reasonText, { exact: true }).waitFor();
          if (c.waitingTransfer) {
            assert.equal(await target.getByText("Agent deployment failed", { exact: true }).count(), 0);
            assert.equal(await target.getByText("Deploying agent", { exact: true }).count(), 0);
          }
          if (c.setup) await target.getByRole("link", { name: "Configure monitoring" }).waitFor();
          if (c.storage && !compact) {
            await target.getByText(/Local buffer: The agent could not reliably save/).waitFor();
            await target.getByText(/Storage: The Hub could not confirm storage/).waitFor();
          }
        }
      }
    }, mobile);
  }

  await test("header scroll offset is scoped to the authenticated layout", async ({ page, state, goto }) => {
    // Keep the authenticated fixture: login is outside MainLayout either way.
    // SPA navigation exercises cleanup without re-running addInitScript or
    // replacing the document (which would hide a leaked html class).
    const navigate = (path) => page.evaluate((path) => {
      window.history.pushState({}, "", path);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, path);
    await goto("/servers/1");
    const header = page.locator("header");
    await header.waitFor();
    const height = (await header.boundingBox()).height;
    assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)), height);
    await navigate("/login");
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    assert.equal(await page.locator("header").count(), 0);
    const padding = await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop);
    assert.ok(padding === "auto" || parseFloat(padding) === 0, `login must not reserve a missing header: ${padding}`);
    await navigate("/servers/1");
    await header.waitFor();
    assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)), height, "remount restores the offset");

    state.custom = async ({ path, url, reply }) => {
      if (path !== "/api/v1/usage-logs") return false;
      const query = Object.fromEntries(url.searchParams);
      query.page_size = Number(query.page_size);
      await reply({ items: [], query, id_upper_bound: "9007199254742000", next_cursor: null, has_more: false, consistency: "bounded_keyset" });
      return true;
    };
    await page.setViewportSize({ width: 390, height: 844 });
    await navigate("/usage-logs");
    await page.getByRole("button", { name: "Show filters", exact: true }).click();
    // Allow start alignment without clamping at the end of this empty fixture.
    await page.addStyleTag({ content: 'body::after { content: ""; display: block; height: 100vh; }' });
    await page.getByRole("button", { name: "Apply filters", exact: true }).click();
    const results = page.locator('div[tabindex="-1"][aria-busy]');
    await until(() => results.evaluate(element => element === document.activeElement), "filtered results receive focus");
    const offset = await results.evaluate(element => ({
      margin: parseFloat(getComputedStyle(element).scrollMarginTop),
      padding: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
      top: element.getBoundingClientRect().top,
    }));
    assert.equal(offset.margin, offset.rem, "results preserve their additional one-rem margin");
    assert.equal(offset.padding, (await header.boundingBox()).height, "document reserves the header height");
    assert.ok(Math.abs(offset.top - offset.padding - offset.margin) <= 1, `results stack header padding and target margin: ${JSON.stringify(offset)}`);
  });

  await test("SSH connection routes save atomically; jump filtering and saved connection tests", async ({ page, state, goto }) => {
    state.servers[0] = { ...state.servers[0], connection: { mode: "direct" }, connection_revision: 7 };
    state.servers.push({ ...serverFixture(3), name: "Proxied", connection: { mode: "socks5" } },
      { ...serverFixture(4), name: "No credentials", credential_id: null },
      { ...serverFixture(5), name: "Changed key", host_key_mismatch: true });
    let rejectTest = true;
    state.custom = async ({ path, method, body, reply }) => {
      if (path === "/api/v1/servers/1" && method === "PUT") {
        state.servers[0] = { ...state.servers[0], ...body, connection_revision: 8 };
        await reply(state.servers[0]); return true;
      }
      if (path === "/api/v1/servers/1/connection/test") {
        await reply(rejectTest ? { error: { reason: "jump_forward_failed", params: { connection_stage: "jump_forward", role: "jump" } } } : { mode: "ssh_jump", latency_ms: 31, success: true }, rejectTest ? 502 : 200);
        return true;
      }
      return false;
    };
    await goto("/servers/1/edit");
    const testButton = page.getByRole("button", { name: "Test saved connection", exact: true });
    await until(() => testButton.isEnabled());
    await page.locator("#connection-mode").selectOption("ssh_jump");
    assert.equal(await testButton.isDisabled(), true);
    const choices = await page.locator("#connection-jump option").evaluateAll((options) => options.map((option) => ({ value: option.value, disabled: option.disabled })));
    assert.equal(choices.some((option) => option.value === "1"), false);
    assert.equal(choices.find((option) => option.value === "2").disabled, false);
    for (const id of ["3", "4", "5"]) assert.equal(choices.find((option) => option.value === id).disabled, true);
    await page.locator("#connection-jump").selectOption("2");
    await page.getByRole("button", { name: "Update Server", exact: true }).click();
    await until(() => testButton.isEnabled());
    const write = state.writes.find((write) => write.method === "PUT");
    assert.deepEqual(write.body.connection, { mode: "ssh_jump", jump_server_id: 2 });
    assert.equal(write.body.expected_connection_revision, 7);
    assert.equal(write.body.host, "server-1.example.test");
    assert.equal(write.body.port, 22);
    await testButton.click();
    await page.getByRole("status").filter({ hasText: "The SSH jump host could not forward" }).waitFor();
    assert.ok((await page.getByRole("status").filter({ hasText: "The SSH jump host could not forward" }).textContent()).includes("Jump host forwarding"));
    rejectTest = false;
    await testButton.click();
    await page.getByRole("status").filter({ hasText: "Connection succeeded (31 ms)." }).waitFor();
    assert.deepEqual(state.writes.filter((write) => write.path.endsWith("/connection/test")).map((write) => write.body), [{}, {}]);
  });
  await test("SOCKS5 secrets stay blank; endpoint changes require a password and mode switches clear secrets", async ({ page, state, goto }) => {
    state.servers[0] = { ...state.servers[0], connection_revision: 4, connection: { mode: "socks5", host: "proxy.test", port: 1080, auth_type: "username_password", username: "proxy-user", has_password: true } };
    state.custom = async ({ path, method, body, reply }) => {
      if (path === "/api/v1/servers/1" && method === "PUT") {
        const { password: _password, ...safe } = body.connection ?? state.servers[0].connection;
        state.servers[0] = { ...state.servers[0], ...body, connection: { ...safe, ...(safe.auth_type === "username_password" ? { has_password: true } : {}) }, connection_revision: state.servers[0].connection_revision + 1 };
        await reply(state.servers[0]); return true;
      }
      return false;
    };
    await goto("/servers/1/edit");
    await valueIs(page.locator("#connection-password"), "");
    assert.equal(await page.locator("#connection-password").getAttribute("placeholder"), "Saved; leave blank to keep");
    await page.locator("#connection-host").fill("other-proxy.test");
    await page.getByRole("button", { name: "Update Server", exact: true }).click();
    await page.getByText("Enter a password of 1–255 UTF-8 bytes", { exact: false }).waitFor();
    assert.equal(state.writes.some((write) => write.method === "PUT"), false);
    await page.locator("#connection-password").fill("new-proxy-password");
    await page.getByRole("button", { name: "Update Server", exact: true }).click();
    await until(() => page.locator("#connection-password").inputValue().then((value) => value === ""));
    const first = state.writes.find((write) => write.method === "PUT");
    assert.equal(first.body.connection.password, "new-proxy-password");
    assert.equal(first.body.expected_connection_revision, 4);
    await page.locator("#connection-auth").selectOption("none");
    await page.getByRole("button", { name: "Update Server", exact: true }).click();
    await until(() => state.writes.filter((write) => write.method === "PUT").length === 2);
    const second = state.writes.filter((write) => write.method === "PUT")[1];
    assert.deepEqual(second.body.connection, { mode: "socks5", host: "other-proxy.test", port: 1080, auth_type: "none" });
    await until(() => page.getByRole("button", { name: "Test saved connection", exact: true }).isEnabled());
    await page.locator("#connection-mode").selectOption("direct");
    await page.getByRole("button", { name: "Update Server", exact: true }).click();
    await until(() => state.writes.filter((write) => write.method === "PUT").length === 3);
    assert.deepEqual(state.writes.filter((write) => write.method === "PUT")[2].body.connection, { mode: "direct" });
  });
  await test("new server includes its route in the create request", async ({ page, state, goto }) => {
    state.custom = async ({ path, method, body, reply }) => {
      if (path === "/api/v1/servers" && method === "POST") { await reply({ ...serverFixture(9), ...body, connection_revision: 1 }); return true; }
      return false;
    };
    await goto("/servers/new");
    await page.locator("#name").fill("Private target");
    await page.locator("#host").fill("10.0.0.20");
    await page.locator("#connection-mode").selectOption("socks5");
    await page.locator("#connection-host").fill("proxy.test");
    await page.getByRole("button", { name: "Create Server", exact: true }).click();
    await until(() => state.writes.some((write) => write.path === "/api/v1/servers"));
    const created = state.writes.find((write) => write.path === "/api/v1/servers").body;
    assert.deepEqual(created.connection, { mode: "socks5", host: "proxy.test", port: 1080, auth_type: "none" });
    assert.equal(created.host, "10.0.0.20");
    assert.equal(Object.hasOwn(created, "expected_connection_revision"), false);
  });
  await test("connection conflict keeps draft and explains reload", async ({ page, state, goto }) => {
    state.custom = async ({ path, method, reply }) => {
      if (path === "/api/v1/servers/1" && method === "PUT") { await reply({ error: { reason: "connection_config_changed" } }, 409); return true; }
      return false;
    };
    await goto("/servers/1/edit");
    await page.locator("#connection-mode").selectOption("socks5");
    await page.locator("#connection-host").fill("draft-proxy.test");
    await page.getByRole("button", { name: "Update Server", exact: true }).click();
    await page.getByText("The connection configuration changed. Reload this page and retry.", { exact: true }).waitFor();
    assert.equal(await page.locator("#connection-host").inputValue(), "draft-proxy.test");
    assert.equal(await page.getByRole("button", { name: "Test saved connection", exact: true }).isDisabled(), true);
  });
  await test("a slow server save freezes every reset field until its response arrives", async ({ page, state, goto }) => {
    const save = gate();
    state.servers[0] = { ...state.servers[0], connection: { mode: "direct" }, connection_revision: 1 };
    state.custom = async ({ path, method, body, reply }) => {
      if (path === "/api/v1/servers/1" && method === "PUT") {
        await save.promise;
        state.servers[0] = { ...state.servers[0], ...body };
        await reply(state.servers[0]);
        return true;
      }
      return false;
    };
    await goto("/servers/1/edit");
    await page.locator("#name").fill("Submitted name");
    await page.locator("#host").fill("submitted.example.test");
    await page.getByRole("button", { name: "Update Server", exact: true }).click();
    await until(() => state.writes.some((write) => write.method === "PUT"));
    try {
      for (const field of ["name", "host", "port", "description", "notes", "credential_id", "connection-mode"]) {
        assert.equal(await page.locator(`#${field}`).isDisabled(), true, `${field} stays frozen during PUT`);
      }
      assert.equal(await page.getByRole("button", { name: "New credential", exact: true }).isDisabled(), true);
      // Attempt actual input while the old request is in flight. A disabled
      // control cannot accept a newer edit that its response would later reset.
      await page.locator("#host").click({ force: true });
      await page.keyboard.type("newer-edit");
      await valueIs(page.locator("#host"), "submitted.example.test");
      assert.equal(state.writes.filter((write) => write.method === "PUT").length, 1);
    } finally {
      save.release();
    }
    await until(() => page.locator("#host").isEnabled());
    await valueIs(page.locator("#name"), "Submitted name");
    await page.locator("#host").fill("after-save.example.test");
    await valueIs(page.locator("#host"), "after-save.example.test");
  });
  await test("a pending connection test cannot move from one cached server detail to another", async ({ page, state, goto }) => {
    const firstTest = gate();
    state.servers[0] = { ...state.servers[0], connection: { mode: "ssh_jump", jump_server_id: 2 }, connection_revision: 1 };
    state.servers[1] = { ...state.servers[1], connection: { mode: "direct" }, connection_revision: 1 };
    state.custom = async ({ path, method, reply }) => {
      if (path === "/api/v1/servers/1/connection/test" && method === "POST") {
        await firstTest.promise;
        await reply({ mode: "ssh_jump", latency_ms: 123, success: true });
        return true;
      }
      if (path === "/api/v1/servers/2/connection/test" && method === "POST") {
        await reply({ mode: "direct", latency_ms: 456, success: true });
        return true;
      }
      return false;
    };
    // Prime Beta's detail cache through client-side navigation, then visit
    // Alpha. The later jump link reuses the same mounted detail component.
    await goto("/servers");
    await page.getByRole("button", { name: "Beta", exact: true }).click();
    await page.getByRole("heading", { name: "Beta", exact: true }).waitFor();
    await page.getByRole("link", { name: "Servers", exact: true }).click();
    await page.getByRole("button", { name: "Alpha", exact: true }).click();
    await page.getByRole("heading", { name: "Alpha", exact: true }).waitFor();
    await page.getByRole("button", { name: "Test saved connection", exact: true }).click();
    await until(() => state.writes.some((write) => write.path === "/api/v1/servers/1/connection/test"));
    let readsBeforeLateResponse;
    try {
      await page.getByRole("link", { name: "Jump server #2", exact: true }).click();
      await page.getByRole("heading", { name: "Beta", exact: true }).waitFor();
      assert.equal(state.counts.get("GET /api/v1/servers/2"), 1, "Beta is already cached");
      assert.equal(await page.getByRole("button", { name: "Test saved connection", exact: true }).isEnabled(), true, "Alpha's pending state does not disable Beta");
      const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/servers/2" && response.request().method() === "GET");
      await page.getByRole("button", { name: "Test saved connection", exact: true }).click();
      await page.getByRole("status").filter({ hasText: "Connection succeeded (456 ms)." }).waitFor();
      await refreshed;
      await page.evaluate(() => new Promise(requestAnimationFrame));
      readsBeforeLateResponse = state.counts.get("GET /api/v1/servers/2") ?? 0;
    } finally {
      firstTest.release();
    }
    await until(() => (state.counts.get("GET /api/v1/servers/2") ?? 0) > readsBeforeLateResponse, "late Alpha callback has completed its query invalidation");
    assert.equal(await page.getByRole("status").filter({ hasText: "Connection succeeded (123 ms)." }).count(), 0);
    await page.getByRole("status").filter({ hasText: "Connection succeeded (456 ms)." }).waitFor();
  });
  await test("failed connection tests refresh host-key warnings and the editor revision", async ({ page, state, goto }) => {
    state.servers[0] = { ...state.servers[0], connection: { mode: "direct" }, connection_revision: 4, host_key_fingerprint: "SHA256:recorded-key" };
    let tests = 0;
    state.custom = async ({ path, method, body, reply }) => {
      if (path === "/api/v1/servers/1/connection/test" && method === "POST") {
        tests++;
        state.servers[0] = { ...state.servers[0], connection_revision: state.servers[0].connection_revision + 1,
          host_key_mismatch: true, host_key_mismatch_at: timestamp, host_key_seen_fingerprint: `SHA256:presented-key-${tests}` };
        await reply({ error: { reason: "ssh_host_key_mismatch", params: { stage: "target_host_key", role: "target" } } }, 502);
        return true;
      }
      if (path === "/api/v1/servers/1" && method === "PUT") {
        assert.equal(body.expected_connection_revision, state.servers[0].connection_revision, "save uses the failed handshake's new revision");
        state.servers[0] = { ...state.servers[0], ...body, connection_revision: state.servers[0].connection_revision + 1 };
        await reply(state.servers[0]);
        return true;
      }
      return false;
    };
    await goto("/servers/1");
    assert.equal(await page.getByRole("alert").count(), 0);
    await page.getByRole("button", { name: "Test saved connection", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "SHA256:presented-key-1" }).waitFor();
    await page.getByRole("link", { name: "Edit Server", exact: true }).click();
    await page.getByRole("button", { name: "Test saved connection", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "SSH host key changed" }).waitFor();
    await until(() => (state.counts.get("GET /api/v1/servers/1") ?? 0) >= 3);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await page.locator("#connection-mode").selectOption("socks5");
    await page.locator("#connection-host").fill("saved-after-warning.test");
    await page.getByRole("button", { name: "Update Server", exact: true }).click();
    await until(() => state.writes.some((write) => write.method === "PUT"));
    await until(() => page.getByRole("button", { name: "Test saved connection", exact: true }).isEnabled());
    assert.equal(state.writes.find((write) => write.method === "PUT").body.expected_connection_revision, 6);
    await valueIs(page.locator("#connection-host"), "saved-after-warning.test");
  });
  await test("late service secrets preserve edits; duplicate keys never overwrite rows", async ({
    page,
    state,
    goto,
  }) => {
    const pending = gate();
    state.custom = async ({ path, reply }) => {
      if (path.endsWith("/services/1/credentials")) {
        await pending.promise;
        await reply({ token: "first-example", token2: "second-example" });
        return true;
      }
    };
    await goto("/services/1/edit");
    await page.getByLabel("Name", { exact: true }).fill("renamed-service");
    await page.getByLabel("Description", { exact: true }).fill("typed while loading");
    assert.equal(
      await page.getByRole("button", { name: "Update Service", exact: true }).isDisabled(),
      true,
    );
    pending.release();
    await valueIs(page.getByLabel("Value 2", { exact: true }), "second-example");
    assert.equal(await page.getByLabel("Name", { exact: true }).inputValue(), "renamed-service");
    await capture(page, "service-editor");
    await page.getByLabel("Key 2", { exact: true }).fill("token");
    await valueIs(page.getByLabel("Value 1", { exact: true }), "first-example");
    await valueIs(page.getByLabel("Value 2", { exact: true }), "second-example");
    await page.getByRole("button", { name: "Update Service", exact: true }).click();
    await page.getByText("Key names must be unique.", { exact: true }).waitFor();
    assert.equal(state.writes.length, 0);
    await page.getByLabel("Key 2", { exact: true }).fill("renamed");
    await page.getByRole("button", { name: "Update Service", exact: true }).click();
    await until(() => state.writes.length === 1, "service update");
    assert.deepEqual(state.writes[0].body.credentials, {
      token: "first-example",
      renamed: "second-example",
    });
    assert.deepEqual(state.writes[0].body.credential_hints, {
      token: "first hint",
      renamed: "second hint",
    });
    assert.equal(state.writes[0].body.description, "typed while loading");
  });

  await test("service editor shows the invalid base URL and saves the corrected draft", async ({
    page, state, goto,
  }) => {
    const oldURL = "https://exa mple.test";
    state.services[0].base_url = oldURL;
    state.custom = async ({ method, path, body, reply }) => {
      if (method === "PUT" && path === "/api/v1/services/1" && body.base_url === oldURL) {
        await reply({
          error: {
            code: 422,
            reason: "validation_failed",
            message: "validation failed",
            details: [{
              field: "base_url",
              reason: "invalid_base_url",
              message: "base URL must be an absolute HTTP or HTTPS URL with a host",
            }],
          },
        }, 422);
        return true;
      }
    };

    await goto("/services/1/edit");
    const url = page.getByLabel("Base URL", { exact: true });
    const description = page.getByLabel("Description", { exact: true });
    const save = page.getByRole("button", { name: "Update Service", exact: true });
    await valueIs(url, oldURL);
    await description.fill("updated description");
    await save.click();
    const invalidURL = page.getByRole("textbox", {
      name: "Base URL",
      description: "Enter an absolute HTTP or HTTPS URL with a host",
      exact: true,
    });
    await invalidURL.waitFor();
    assert.equal(await invalidURL.getAttribute("aria-invalid"), "true");
    assert.equal(await invalidURL.evaluate((input) => input === document.activeElement), true);
    await valueIs(description, "updated description");

    const correctedURL = "https://fixed.example.test";
    await url.fill(correctedURL);
    await invalidURL.waitFor({ state: "hidden" });
    await save.click();
    await page.waitForURL("**/services");
    assert.deepEqual(state.writes.map(({ body }) => body.base_url), [oldURL, correctedURL]);
    assert.equal(state.services[0].description, "updated description");
  });

  await test("service editor shows every message for a field with several errors", async ({
    page, state, goto,
  }) => {
    state.custom = async ({ method, path, reply }) => {
      if (method === "PUT" && path === "/api/v1/services/1") {
        await reply({
          error: {
            code: 422,
            reason: "validation_failed",
            message: "validation failed",
            details: [
              {
                field: "credentials",
                reason: "credential_value_required",
                message: 'credential "token" requires a value',
                params: { key: "token" },
              },
              {
                field: "credentials",
                reason: "credential_value_required",
                message: 'credential "token2" requires a value',
                params: { key: "token2" },
              },
            ],
          },
        }, 422);
        return true;
      }
    };

    await goto("/services/1/edit");
    await page.getByRole("button", { name: "Update Service", exact: true }).click();
    const alert = page.getByRole("alert").filter({ hasText: "token2" });
    await alert.waitFor();
    // The UI renders the localized reason, not the server's English message.
    const text = (await alert.textContent()) ?? "";
    assert.ok(text.includes("\u201Ctoken\u201D"), `alert is missing the first field error: ${text}`);
    assert.ok(text.includes("\u201Ctoken2\u201D"), `alert is missing the second field error: ${text}`);
  });

  await test("service editor keeps the server reason when the URL changes during the request", async ({
    page, state, goto,
  }) => {
    const pending = gate();
    state.custom = async ({ method, path, reply }) => {
      if (method === "PUT" && path === "/api/v1/services/1") {
        await pending.promise;
        await reply({
          error: {
            code: 422,
            reason: "validation_failed",
            message: "validation failed",
            details: [{
              field: "base_url",
              reason: "invalid_base_url",
              message: "base URL must be an absolute HTTP or HTTPS URL with a host",
            }],
          },
        }, 422);
        return true;
      }
    };

    await goto("/services/1/edit");
    const url = page.getByLabel("Base URL", { exact: true });
    await valueIs(url, "https://example.test");
    await page.getByRole("button", { name: "Update Service", exact: true }).click();
    await url.fill("https://edited-during-request.test");
    pending.release();

    const alert = page.getByRole("alert").filter({ hasText: "absolute HTTP or HTTPS" });
    await alert.waitFor();
    // The edited input is not the value the server rejected, so it must stay valid.
    assert.equal(await url.getAttribute("aria-invalid"), "false");
    await valueIs(url, "https://edited-during-request.test");
  });

  await test("new credential rows remain independent and visibility follows row identity", async ({
    page,
    goto,
  }) => {
    await goto("/services/new");
    await page.getByRole("button", { name: "Add Key", exact: true }).click();
    await page.getByRole("button", { name: "Add Key", exact: true }).click();
    assert.notEqual(
      await page.getByLabel("Key 1", { exact: true }).getAttribute("id"),
      await page.getByLabel("Key 2", { exact: true }).getAttribute("id"),
    );
    await page.getByLabel("Value 1", { exact: true }).fill("one");
    await page.getByLabel("Value 2", { exact: true }).fill("two");
    await page.getByRole("button", { name: "Show", exact: true }).first().click();
    await page.getByRole("button", { name: "Remove", exact: true }).first().click();
    assert.equal(await page.getByLabel("Value 1", { exact: true }).inputValue(), "two");
    assert.equal(
      await page.getByLabel("Value 1", { exact: true }).getAttribute("type"),
      "password",
    );
  });

  await test("service secret failure blocks saving and retry retains metadata", async ({
    page,
    state,
    goto,
  }) => {
    state.failReads.add("/api/v1/services/1/credentials");
    await goto("/services/1/edit");
    await page.getByLabel("Name", { exact: true }).fill("kept-on-retry");
    await page.getByText(/Could not load saved credentials/).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Update Service", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await page.getByText("Either password or private key is required", { exact: true }).count(),
      0,
    );
    state.failReads.clear();
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await valueIs(page.getByLabel("Value 1", { exact: true }), "first-example");
    assert.equal(await page.getByLabel("Name", { exact: true }).inputValue(), "kept-on-retry");
  });

  await test("SSH reveal failure/retry preserves username and saves the new password", async ({
    page,
    state,
    goto,
  }) => {
    state.failReads.add("/api/v1/credentials/1/reveal");
    await goto("/credentials/1/edit");
    await page.getByText(/Could not load saved credentials/).waitFor();
    await page.getByLabel("Username", { exact: true }).fill("changed-user");
    assert.equal(await page.locator('button[type="submit"]').isDisabled(), true);
    state.failReads.clear();
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await valueIs(page.locator("#password"), "old-example");
    assert.equal(await page.getByLabel("Username", { exact: true }).inputValue(), "changed-user");
    await page.locator("#password").fill("new-example");
    await page.locator('button[type="submit"]').click();
    await until(() => state.writes.length === 1, "credential update");
    assert.deepEqual(state.writes[0].body, { username: "changed-user", password: "new-example" });
  });

  await test("a response from an abandoned service editor cannot fill the next editor", async ({
    page,
    state,
    goto,
  }) => {
    const pending = gate();
    state.custom = async ({ path, reply }) => {
      if (path.endsWith("/services/1/credentials")) {
        await pending.promise;
        await reply({ obsolete: "old" });
        return true;
      }
    };
    await goto("/services/1/edit");
    await page.getByLabel("Name", { exact: true }).fill("abandoned");
    await page.getByRole("link", { name: "Services", exact: true }).click();
    await page.getByRole("button", { name: "Edit service-2", exact: true }).click();
    await valueIs(page.getByLabel("Value 1", { exact: true }), "first-example");
    pending.release();
    await delay(100);
    assert.equal(await page.getByLabel("Name", { exact: true }).inputValue(), "service-2");
    assert.equal(await page.getByLabel("Key 1", { exact: true }).inputValue(), "token");
  });

  await test("failed credential metadata fetch displays a retryable error, not not-found", async ({
    page,
    state,
    goto,
  }) => {
    state.failReads.add("/api/v1/credentials");
    await goto("/credentials/1/edit");
    await page.getByRole("button", { name: "Retry", exact: true }).waitFor();
    assert.equal(await page.getByText("Credential not found", { exact: true }).count(), 0);
    state.failReads.clear();
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await valueIs(page.locator("#username"), "root");
  });

  for (const [route, label, endpoint, text] of [
    ["/", "Dashboard", "/api/v1/servers", "Alpha"],
    ["/servers", "Servers", "/api/v1/servers/summary", "Alpha"],
    ["/services", "Services", "/api/v1/services", "service-1"],
    ["/credentials", "Credentials", "/api/v1/credentials", "SSH example"],
  ]) {
    await test(`${label}: failed refresh preserves loaded content and can recover`, async ({
      page,
      state,
      goto,
    }) => {
      await page.clock.install();
      await goto(route);
      await page.getByText(text, { exact: true }).first().waitFor();
      state.failReads.add(endpoint);
      if (route === "/") await page.clock.fastForward(61000);
      else {
        await page.getByRole("link", { name: "API Keys", exact: true }).click();
        await page.clock.fastForward(61000);
        await page.getByRole("link", { name: label, exact: true }).click();
      }
      await page.getByText(/Refresh failed. Showing previously loaded data/).waitFor();
      assert.equal(await page.getByText(text, { exact: true }).first().isVisible(), true);
      state.failReads.clear();
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      await until(
        async () =>
          (await page.getByText(/Refresh failed. Showing previously loaded data/).count()) === 0,
        "successful refresh",
      );
    });
  }

  await test("cached empty list still shows a refresh failure", async ({ page, state, goto }) => {
    state.services = [];
    await page.clock.install();
    await goto("/services");
    await page.getByText(/No services/).waitFor();
    state.failReads.add("/api/v1/services");
    await page.getByRole("link", { name: "API Keys", exact: true }).click();
    await page.clock.fastForward(61000);
    await page.getByRole("link", { name: "Services", exact: true }).click();
    await page.getByText(/Refresh failed. Showing previously loaded data/).waitFor();
  });

  await test("delete modal restores focus and blocks every dismiss action while pending", async ({
    page,
    state,
    goto,
  }) => {
    const pending = gate();
    state.custom = async ({ method, path, reply }) => {
      if (method === "DELETE" && path === "/api/v1/servers/1") {
        await pending.promise;
        state.servers = state.servers.filter((s) => s.id !== 1);
        await reply(null, 204);
        return true;
      }
    };
    await goto("/servers");
    const trigger = page.getByRole("button", { name: "Delete Alpha", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await until(
      () =>
        dialog
          .getByRole("button", { name: "Cancel", exact: true })
          .evaluate((el) => el === document.activeElement),
      "cancel initially focused",
    );
    await page.keyboard.press("Escape");
    await until(
      () => trigger.evaluate((el) => el === document.activeElement),
      "delete trigger focus restored",
    );
    await trigger.click();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await until(() => state.writes.length === 1, "delete started");
    assert.equal(
      await dialog.getByRole("button", { name: "Cancel", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await dialog.getByRole("button", { name: "Close dialog", exact: true }).isDisabled(),
      true,
    );
    await page.keyboard.press("Escape");
    await page.mouse.click(5, 5);
    assert.equal(await dialog.isVisible(), true);
    assert.equal(state.writes.length, 1);
    pending.release();
    await dialog.waitFor({ state: "detached" });
  });

  await test("password dialog submits once with Enter, keeps failed input and resets on reopen", async ({
    page,
    state,
    goto,
  }) => {
    let pending = gate();
    let reject = true;
    state.custom = async ({ path, method, reply }) => {
      if (path === "/api/v1/auth/password" && method === "PUT") {
        await pending.promise;
        if (reject)
          await reply({ error: { code: 401, reason: "current_password_incorrect" } }, 401);
        else await reply(null, 204);
        return true;
      }
    };
    await goto("/");
    const trigger = page.getByRole("button", { name: "review-user", exact: true });
    const open = async () => {
      await trigger.click();
      await page.getByRole("button", { name: "Change Password", exact: true }).click();
    };
    await open();
    const dialog = page.getByRole("dialog");
    await valueIs(dialog.locator("#current-password"), "");
    assert.equal(
      await dialog.locator("#current-password").evaluate((el) => el === document.activeElement),
      true,
    );
    await dialog.locator("#current-password").fill("old-example");
    await dialog.locator("#new-password").fill("new-example");
    await dialog.locator("#new-password").press("Enter");
    await until(() => state.writes.length === 1, "password update started");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await page.mouse.click(5, 5);
    assert.equal(await dialog.isVisible(), true);
    assert.equal(state.writes.length, 1);
    pending.release();
    await dialog.getByText("Current password is incorrect", { exact: true }).waitFor();
    assert.equal(await dialog.locator("#new-password").inputValue(), "new-example");
    reject = false;
    pending = gate();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await until(() => state.writes.length === 2, "password retry started");
    pending.release();
    await dialog.waitFor({ state: "detached" });
    await until(
      () => trigger.evaluate((el) => el === document.activeElement),
      "account focus restored",
    );
    await open();
    assert.equal(await dialog.locator("#current-password").inputValue(), "");
    assert.equal(await dialog.locator("#new-password").inputValue(), "");
    await page.keyboard.press("Escape");
  });

  await test("desktop sidebar persists, labels collapsed links and preserves edit drafts across breakpoints", async ({ page, goto }) => {
    await goto("/servers/1/edit");
    const name = page.locator("#name");
    await valueIs(name, "Alpha");
    await name.fill("Unsubmitted name");
    await name.press("Control+k");
    assert.equal(await page.locator("dialog[open]").count(), 0, "editing owns Ctrl+K");
    const sidebar = page.locator("#desktop-navigation");
    const toggle = page.locator('[aria-controls="desktop-navigation"]');
    const width = async () => (await sidebar.boundingBox())?.width;
    const fullWidth = await width();
    assert.ok(fullWidth >= 200);
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await until(async () => (await width()) < 90, "icon rail");
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    const servers = sidebar.getByRole("link", { name: "Servers", exact: true });
    assert.equal(await servers.getAttribute("aria-current"), "page");
    await servers.hover();
    const label = servers.getByText("Servers", { exact: true });
    await label.waitFor();
    const box = await label.boundingBox();
    assert.ok(box.x >= await width(), "tooltip clears the collapsed rail");
    assert.ok(await label.evaluate(element => {
      const r = element.getBoundingClientRect();
      return document.elementFromPoint(r.left + 4, r.top + 4) === element;
    }), "tooltip is not clipped by the scroll container");
    await capture(page, "desktop-collapsed");
    await valueIs(name, "Unsubmitted name");
    await page.setViewportSize({ width: 390, height: 844 });
    await sidebar.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.locator("#mobile-navigation").getByText("Servers", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1280, height: 900 });
    await sidebar.waitFor();
    assert.ok((await width()) < 90, "mobile drawer does not change desktop preference");
    await valueIs(name, "Unsubmitted name");
    await servers.click();
    await page.getByRole("button", { name: "Delete Alpha" }).waitFor();
    await page.reload();
    await sidebar.waitFor();
    assert.ok((await width()) < 90, "reload restores the rail");
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await until(async () => (await width()) === fullWidth, "restored sidebar");
  });

  await test("page switcher follows navigation permissions, search and keyboard selection", async ({ page, goto }) => {
    await goto("/");
    const trigger = page.getByRole("button", { name: "Go to page" });
    await trigger.waitFor();
    assert.equal(await page.getByRole("link", { name: "System settings" }).count(), 0);
    await page.keyboard.press("Control+k");
    const field = page.getByRole("combobox", { name: "Search pages" });
    await field.waitFor();
    assert.ok(await field.evaluate(input => input === document.activeElement));
    assert.equal(await page.getByRole("option", { name: /System settings|Usage logs|API Keys/ }).count(), 0);
    await field.fill("not a page");
    await page.getByText("No matching pages").waitFor();
    await field.fill("SERV");
    assert.equal(await page.getByRole("option").count(), 2);
    await field.press("ArrowDown");
    assert.equal(await page.getByRole("option", { selected: true }).innerText(), "Services");
    await field.press("Enter");
    await page.waitForURL("**/services");
    await page.getByText("service-1", { exact: true }).first().waitFor();
    await trigger.click();
    await valueIs(field, "");
    await field.press("Escape");
    await until(() => trigger.evaluate(el => document.activeElement === el), "switcher restores focus");
  }, false, "user");

  await test("page motion follows path changes only, respects reduced motion and updates localized titles", async ({ page, goto }) => {
    await page.addInitScript(() => {
      window.routeAnimations = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        const animation = animate.apply(this, args);
        if (this.classList.contains("page-content")) {
          window.routeAnimations.push({ path: location.pathname, duration: animation.effect.getTiming().duration });
        }
        return animation;
      };
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await goto("/");
    await page.getByRole("link", { name: "Alpha", exact: true }).waitFor();
    await page.getByRole("link", { name: "Servers", exact: true }).click();
    await page.getByRole("button", { name: "Delete Alpha" }).waitFor();
    const animations = () => page.evaluate(() => window.routeAnimations);
    const played = await animations();
    assert.ok(played.some(a => a.path === "/servers" && a.duration > 0 && a.duration <= 300));
    await page.evaluate(() => {
      history.replaceState({}, "", "?query=1#main-content");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await page.getByRole("button", { name: "中文", exact: true }).click();
    await until(async () => (await page.title()) === "服务器 · Talus");
    assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
    assert.deepEqual(await animations(), played, "filters and layout changes stay still");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("link", { name: "仪表盘", exact: true }).click();
    await page.getByRole("link", { name: "Alpha", exact: true }).waitFor();
    assert.deepEqual(await animations(), played, "reduced motion disables route animation");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await goto("/login");
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    assert.ok((await animations()).some(a => a.path === "/login"));
    await page.getByRole("button", { name: "Light", exact: true }).click();
    assert.equal(await page.locator("html").evaluate(el => el.classList.contains("dark")), true);
  });

  await test("dashboard filters status and host locally, retains filters on refresh and keeps shortcuts clickable", async ({ page, state, goto }) => {
    await page.clock.install();
    state.servers[1].status = "offline";
    state.servers.push({ ...serverFixture(3), status: "checking", name: "Gamma" },
      { ...serverFixture(4), status: undefined, name: "Delta" });
    state.servers[0].monitoring = {
      deployment: "setup_required", deployment_error: "hub_url_required", connection: "unknown",
      collection: "unknown", data: "stale", pending_samples: 0, dropped_samples: 0,
    };
    await goto("/");
    const filters = page.getByRole("group", { name: "Filter by status" });
    const cards = page.getByRole("article");
    const search = page.getByRole("searchbox", { name: "Search name or host" });
    await filters.waitFor();
    // Let lazy routes finish loading before pausing the clock. Filtering should
    // never issue requests, even if the test takes longer than the poll interval.
    await page.clock.pauseAt(new Date(Date.now() + 1_000));
    assert.equal(await cards.count(), 4);
    await page.getByRole("link", { name: "Configure monitoring" }).click({ trial: true });
    await cards.first().getByRole("link", { name: "Terminal" }).click({ trial: true });
    const requests = () => state.counts.get("GET /api/v1/servers");
    const before = requests();
    await filters.getByRole("button", { name: /Other\s*2/ }).click();
    assert.deepEqual(await cards.locator("h3").allTextContents(), ["Gamma", "Delta"]);
    await filters.getByRole("button", { name: /Offline\s*1/ }).click();
    assert.deepEqual(await cards.locator("h3").allTextContents(), ["Beta"]);
    await search.fill("  SERVER-2.  ");
    assert.equal(await cards.count(), 1);
    await search.fill("Alpha");
    await page.getByText("No matching servers").waitFor();
    await page.getByRole("button", { name: "Clear search" }).click();
    assert.equal(await cards.count(), 1);
    assert.ok(await search.evaluate(el => el === document.activeElement));
    assert.equal(requests(), before, "filters require no additional request");
    state.servers[1].name = "Beta after poll";
    await page.clock.runFor(5_000);
    await cards.getByRole("link", { name: "Beta after poll" }).waitFor();
    assert.equal(await cards.count(), 1);
    assert.equal(requests(), before + 1, "one scheduled refresh");
    state.servers[1].status = "online";
    await page.getByRole("button", { name: "Refresh dashboard" }).click();
    await page.getByText("No matching servers").waitFor();
    assert.equal(requests(), before + 2, "one manual refresh");
    await page.clock.resume();
    assert.equal(await filters.getByRole("button", { name: /Offline\s*0/, pressed: true }).count(), 1);
    await page.getByRole("button", { name: "Reset filters" }).click();
    assert.equal(await cards.count(), 4);
    // The lightweight server summary always requires a status, even when unknown.
    state.servers[3].status = "unknown";
    await page.getByRole("link", { name: "Servers", exact: true }).click();
    await page.getByRole("button", { name: "Delete Alpha" }).waitFor();
    await search.fill("gAmMa");
    await page.getByRole("button", { name: "Delete Gamma" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Delete Alpha" }).count(), 0);
    await search.fill("absent");
    await page.getByRole("button", { name: "Reset filters" }).click();
    assert.equal(await page.getByRole("button", { name: "Delete Alpha" }).count(), 1);
    assert.equal(state.writes.length, 0);
  });

  await test("phone dashboard keeps statistics in one row and long identifiers inside the viewport", async ({ page, state, goto }) => {
    state.servers[0].name = "very-long-host-".repeat(7);
    state.servers[0].host = "very-long-network-".repeat(8) + ".test";
    await page.setViewportSize({ width: 320, height: 720 });
    await goto("/");
    const stats = page.getByRole("group", { name: "Filter by status" });
    await stats.waitFor();
    const positions = await stats.getByRole("button").evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
    assert.equal(positions.length, 3);
    assert.equal(new Set(positions).size, 1);
    assert.ok((await page.getByRole("article").first().boundingBox()).y < 410);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.getByRole("button", { name: "Go to page" }).click();
    await page.getByRole("option", { name: "Servers", exact: true }).click();
    await page.getByRole("button", { name: "Delete Beta" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }, true);

  await test("phone resource lists keep labels, long values and touch actions visible without horizontal scrolling", async ({ page, state, goto }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const longName = "inventory" + "a".repeat(72);
    state.servers[0].name = longName;
    state.servers[0].host = "long-subdomain-" + "b".repeat(42) + ".example.test";
    state.services[0].base_url = "https://example.test/" + "c".repeat(80);
    state.credentials[0].key_fingerprint = "SHA256:" + "d".repeat(43);
    state.custom = async ({ path, reply }) => {
      if (path !== "/api/v1/api-keys") return false;
      await reply([{ id: 7, name: longName, key_prefix: "abcdef01",
        scopes: ["servers:read", "metrics:read", "files:read", "services:read"], server_ids: [1],
        created_at: timestamp, permissions_revision: "1" }]);
      return true;
    };
    for (const [url, labels, actions, target] of [
      ["/servers", ["Host", "Status"], 2, longName],
      ["/services", ["Base URL"], 2, "service-1"],
      ["/credentials", ["Username"], 2, "SSH example"],
      ["/api-keys", ["Created"], 4, longName],
    ]) {
      await goto(url);
      const table = page.locator(".resource-list");
      const row = table.locator("tbody tr").first();
      await row.waitFor();
      assert.equal(await table.evaluate(el => el.scrollWidth <= el.clientWidth), true, url);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, url);
      for (const label of labels) assert.ok(await row.locator(".cell-label").filter({ hasText: label }).first().isVisible(), url + " " + label);
      const buttons = row.locator("td:last-child").locator("button, a");
      assert.equal(await buttons.count(), actions);
      for (const action of await buttons.all()) {
        const rect = await action.boundingBox();
        assert.ok(rect.x >= 0 && rect.x + rect.width <= 320 && rect.width >= 44 && rect.height >= 44, url + " " + JSON.stringify(rect));
      }
      await buttons.last().click();
      const confirmation = page.getByRole("dialog");
      await confirmation.waitFor();
      assert.ok((await confirmation.innerText()).includes(target), url + " identifies the deletion target");
      assert.ok(await confirmation.evaluate(el => el.scrollWidth <= el.clientWidth), url + " wraps long names");
      await page.keyboard.press("Escape");
      await confirmation.waitFor({ state: "detached" });
      assert.equal(state.writes.length, 0);
    }
  }, true);

  await test("new page navigation resets long scroll while sidebar and in-page changes preserve position", async ({ page, goto, state }) => {
    state.servers = Array.from({ length: 24 }, (_, i) => ({ ...serverFixture(i + 1), name: "Host " + i }));
    await goto("/");
    await page.getByRole("link", { name: "Host 23", exact: true }).waitFor();
    // Locator.click scrolls sticky controls into view before pointerdown. Use
    // their visible coordinates so only the app can change the scroll position.
    const clickInPlace = async target => {
      const { x, y, width, height } = await target.boundingBox();
      await page.mouse.click(x + width / 2, y + height / 2);
    };
    await page.evaluate(() => window.scrollTo(0, 320));
    await clickInPlace(page.getByRole("button", { name: "Collapse sidebar" }));
    await until(async () => (await page.locator("#desktop-navigation").boundingBox()).width < 90);
    assert.equal(await page.evaluate(() => scrollY), 320, "sidebar changes must retain scroll");
    await clickInPlace(page.getByRole("link", { name: "Servers", exact: true }));
    await page.getByRole("button", { name: "Delete Host 23", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => scrollY), 0);
    await page.evaluate(() => window.scrollTo(0, 250));
    await page.evaluate(() => {
      history.replaceState({}, "", "?view=servers");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await until(async () => await page.title() === "Servers · Talus");
    assert.ok(await page.evaluate(() => scrollY > 150));
    const skip = page.getByRole("link", { name: "Skip to content" });
    await skip.focus();
    await page.keyboard.press("Enter");
    assert.ok(await page.getByRole("main").evaluate(element => document.activeElement === element));
    assert.equal(await page.evaluate(() => location.hash), "");
  });

  await test(
    "mobile navigation traps/restores focus, hides closed links and survives resizing",
    async ({ page, goto }) => {
      await goto("/servers");
      await page.getByRole("button", { name: "Delete Alpha", exact: true }).waitFor();
      assert.equal(await page.locator("aside, #mobile-navigation").count(), 0);
      const menu = page.getByRole("button", { name: "Open navigation", exact: true });
      await menu.click();
      const drawer = page.getByRole("dialog");
      await capture(page, "mobile-navigation");
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press("Tab");
        assert.equal(await drawer.evaluate((el) => el.contains(document.activeElement)), true);
      }
      assert.equal(await page.evaluate(() => document.body.style.overflow), "hidden");
      await page.keyboard.press("Escape");
      await until(
        () => menu.evaluate((el) => el === document.activeElement),
        "navigation focus restored",
      );
      assert.notEqual(await page.evaluate(() => document.body.style.overflow), "hidden");
      const button = await page
        .getByRole("button", { name: "Delete Alpha", exact: true })
        .boundingBox();
      assert.ok(button.width >= 44 && button.height >= 44);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      await capture(page, "mobile-servers");
      await menu.click();
      await page.setViewportSize({ width: 1280, height: 900 });
      await drawer.waitFor({ state: "detached" });
      assert.notEqual(await page.evaluate(() => document.body.style.overflow), "hidden");
      assert.equal(await page.locator("aside nav").count(), 1);
    },
    true,
  );

  await test(
    "monitoring exposes the range/axis/statistic vocabulary with a data table",
    async ({ page, goto }) => {
      await goto("/servers/1");
      for (const [title, series] of [["CPU Usage", "CPU"], ["Memory Usage", "Memory"], ["Disk Usage", "Disk"], ["Swap Usage", "Swap"]]) {
        const chart = page.getByRole("slider", { name: title, exact: true });
        await chart.waitFor();
        await chart.focus();
        await page.keyboard.press("End");
        const value = await chart.getAttribute("aria-valuetext");
        assert.ok(value.includes(`${series}:`), `${title} must plot its own series`);
        const description = await page.locator(`#${await chart.getAttribute("aria-describedby")}`).textContent();
        assert.equal(description.split(title).length - 1, 1, "description names its metric once");
        assert.ok(!description.includes("Usage (%)"), "single chart description must not repeat the combined axis title");
        for (const other of ["CPU", "Memory", "Disk", "Swap"].filter((name) => name !== series)) {
          assert.ok(!value.includes(`${other}:`), `${title} must not mix in ${other}`);
        }
      }
      const cpuBox = await page.getByRole("slider", { name: "CPU Usage", exact: true }).boundingBox();
      const memoryBox = await page.getByRole("slider", { name: "Memory Usage", exact: true }).boundingBox();
      assert.ok(Math.abs(cpuBox.y - memoryBox.y) < 1 && memoryBox.x > cpuBox.x, "desktop usage charts use two columns");
      await page.getByRole("button", { name: "中文", exact: true }).click();
      const chineseCPU = page.getByRole("slider", { name: "CPU 使用率", exact: true });
      await chineseCPU.waitFor();
      assert.match(await page.locator(`#${await chineseCPU.getAttribute("aria-describedby")}`).textContent(), /^CPU 使用率。范围/);
      await page.getByRole("button", { name: "EN", exact: true }).click();

      // Ranges: 15m and 30d are offered; 30d asks for the 6h granularity and is
      // shown as downsampled instead of implying minute resolution.
      const thirtyDays = page.getByRole("button", { name: "30d", exact: true });
      await thirtyDays.click();
      assert.equal(await thirtyDays.getAttribute("aria-pressed"), "true");
      const notice = page.locator('p[role="status"]').filter({ hasText: /6h/ });
      await notice.waitFor();

      // Freshness comes from the real sample time, so a 6h bucket that started
      // hours ago must not be reported as hours stale (R18).
      const describedByLarge = await page.getByRole("slider").first().getAttribute("aria-describedby");
      const largeDescription = await page.locator(`#${describedByLarge}`).textContent();
      const freshness = /freshness (\d+)/.exec(largeDescription);
      assert.ok(freshness, `no freshness in: ${largeDescription}`);
      assert.ok(Number(freshness[1]) <= 5, `freshness = ${freshness[1]} minutes, want the latest sample`);

      // The axis choice changes what the chart plots and how it is labelled.
      await page.getByRole("button", { name: "Throughput", exact: true }).click();
      assert.equal(
        await page.getByRole("button", { name: "Throughput", exact: true }).getAttribute("aria-pressed"),
        "true",
      );

      // The statistic is a page-level choice, and it applies to the cards as
      // well as the chart: the mock reports 30% average but 60% peak for CPU.
      const peak = page.getByRole("button", { name: "Peak", exact: true });
      await peak.click();
      assert.equal(await peak.getAttribute("aria-pressed"), "true");
      await page.getByRole("slider").first().waitFor();
      // The mock reports 30% average and 60% peak for CPU, so the card grid must
      // show both: the peak as the current value and the average under Avg.
      const cards = page.locator("div.grid", { hasText: "CPU Usage" }).first();
      await cards.waitFor();
      await page.waitForTimeout(150);
      const cardText = await cards.textContent();
      assert.match(cardText, /60\.0%/, `the card must follow the peak column: ${cardText}`);
      // The average column stays the average of the average buckets (the mock's
      // first bucket is a real zero), so it must not jump to the peak value.
      assert.match(cardText, /29\.\d%/, `the average column must stay the average: ${cardText}`);

      // Series must stay distinguishable without colour: more than one dash
      // pattern has to be rendered.
      const dashes = await page
        .locator("svg line[stroke-dasharray]")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("stroke-dasharray")));
      assert.ok(
        new Set(dashes.filter(Boolean)).size >= 2,
        `expected distinct dash patterns, got ${JSON.stringify(dashes)}`,
      );

      // The semantic data table carries the same numbers, and a missing bucket
      // reads as a dash rather than as zero.
      await page.getByRole("button", { name: "Show data table", exact: true }).click();
      // The toggle's label flips, so assert the expanded state on the new name.
      const opened = page.getByRole("button", { name: "Hide data table", exact: true });
      assert.equal(await opened.getAttribute("aria-expanded"), "true");
      const table = page.locator("#monitoring-data-table table");
      await table.waitFor();
      assert.equal(await table.locator("caption").count(), 1);
      assert.ok((await table.locator("thead th").count()) >= 2);
      const rows = await table.locator("tbody tr").count();
      assert.ok(rows > 1, `expected multiple rows, got ${rows}`);
      // Switch back to the percentage axis to assert the zero-versus-missing
      // distinction on values that are not rates: bucket 0 is a real zero and
      // bucket 1 was deliberately omitted from the mock.
      await page.getByRole("button", { name: "Usage (%)", exact: true }).click();
      await page.getByRole("button", { name: "Average", exact: true }).click();
      await page.waitForTimeout(200);
      const percentTable = page.locator("#monitoring-data-table table");
      const firstRow = await percentTable.locator("tbody tr").nth(0).locator("td").allInnerTexts();
      assert.ok(
        firstRow.some((cell) => cell.trim() === "0.0%"),
        `a real zero must stay visible as 0: ${JSON.stringify(firstRow)}`,
      );
      const secondRow = await percentTable.locator("tbody tr").nth(1).locator("td").allInnerTexts();
      assert.ok(
        secondRow.every((cell) => cell.trim() !== "0.0%"),
        `a missing bucket must not become zero: ${JSON.stringify(secondRow)}`,
      );
    },
  );

  await test(
    "monitoring controls stay reachable and touch-sized at 375px",
    async ({ page, goto }) => {
      await page.setViewportSize({ width: 375, height: 844 });
      await goto("/servers/1");
      for (const name of ["15m", "Usage (%)", "Average"]) {
        const control = page.getByRole("button", { name, exact: true });
        await control.waitFor();
        const box = await control.boundingBox();
        assert.ok(box && box.height >= 44, `${name} is only ${box?.height}px tall, want >= 44px`);
      }
      const cpu = page.getByRole("slider", { name: "CPU Usage", exact: true });
      const memory = page.getByRole("slider", { name: "Memory Usage", exact: true });
      await memory.waitFor();
      const cpuBox = await cpu.boundingBox();
      const memoryBox = await memory.boundingBox();
      assert.ok(Math.abs(cpuBox.x - memoryBox.x) < 1 && memoryBox.y > cpuBox.y + cpuBox.height, "mobile usage charts stack vertically");
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const header = await page.locator("header").boundingBox();
      assert.ok(Math.abs(header.y) < 1 && header.height > 0, "global header stays at the top after scrolling");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await capture(page, "monitoring-mobile-sticky-header");
    },
    true,
  );

  await test("series toggles, chart description and the paged data view are keyboard accessible", async ({
    page,
    goto,
  }) => {
    await goto("/servers/1");
    const chart = page.getByRole("slider").first();
    await chart.waitFor();

    // The chart announces its own configuration (§4.5): range, granularity,
    // statistic, unit and freshness, not just a usage hint.
    const describedBy = await chart.getAttribute("aria-describedby");
    const description = await page.locator(`#${describedBy}`).textContent();
    for (const needle of ["granularity", "statistic", "unit", "freshness"]) {
      assert.ok(description.includes(needle), `chart description lacks "${needle}": ${description}`);
    }
    assert.match(description, /granularity 1m/, description);

    // Series toggles: a keyboard-operable group that exposes its pressed state
    // and actually removes the series from the plot.
    const toggle = page.getByRole("button", { name: "CPU", exact: true });
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    const pathsBefore = await page.locator('svg path[fill="none"]').count();
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    assert.equal(
      await page.locator('svg path[fill="none"]').count(),
      pathsBefore - 1,
      "a hidden series must stop being drawn",
    );
    await toggle.focus();
    await page.keyboard.press("Space");
    assert.equal(await toggle.getAttribute("aria-pressed"), "true", "Space must toggle the series");
    assert.equal(await page.locator('svg path[fill="none"]').count(), pathsBefore);

    // The data view pages at 50 rows and names what it contains.
    await page.getByRole("button", { name: "7d", exact: true }).click();
    await page.getByRole("button", { name: "Show data table", exact: true }).click();
    // Scope paging controls and announcements to this card; the sidebar also
    // has a polite live region for release notifications.
    const dataCard = page.locator("#monitoring-data-table").locator("..");
    const table = dataCard.getByRole("table");
    await table.waitFor();
    const caption = await table.locator("caption").textContent();
    for (const needle of ["granularity", "statistic", "unit"]) {
      assert.ok(caption.includes(needle), `caption lacks "${needle}": ${caption}`);
    }
    const headers = await table.locator("thead th").allInnerTexts();
    assert.ok(headers.includes("Coverage"), `coverage column missing: ${JSON.stringify(headers)}`);

    const firstPageRows = await table.locator("tbody tr").count();
    assert.equal(firstPageRows, 50, "the first page holds exactly 50 rows");
    const firstCell = await table.locator("tbody tr").first().locator("td").last().innerText();
    assert.match(firstCell, /%|sampled|no sample/, `coverage cell = ${firstCell}`);

    const pager = dataCard.getByRole("button", { name: "Next page", exact: true });
    await pager.click();
    const pageAnnouncement = dataCard.locator('span[aria-live="polite"]');
    await until(async () => /^Page 2 of \d+$/.test(await pageAnnouncement.innerText()), "second page announcement");
    assert.equal(await table.locator("tbody tr").count(), 50);

    // Paging to the end keeps the remainder and disables Next.
    let guard = 0;
    while (!(await pager.isDisabled()) && guard++ < 10) {
      await pager.click();
      await page.waitForTimeout(50);
    }
    const lastPageRows = await table.locator("tbody tr").count();
    assert.ok(lastPageRows > 0 && lastPageRows <= 50, `last page rows = ${lastPageRows}`);
    assert.equal(await pager.isDisabled(), true, "Next must be disabled on the last page");
    assert.equal(
      await dataCard.getByRole("button", { name: "Previous page", exact: true }).isEnabled(),
      true,
    );
  });

  await test("Windows monitoring labels paging files and disables Linux load", async ({ page, state, goto }) => {
    state.servers[0].os = "windows Microsoft Windows Server 2022 Standard";
    await goto("/servers/1");
    await page.getByText("Paging File Usage", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Load", exact: true }).isDisabled(), true);
    await page.getByText("Not applicable: Windows does not provide Linux load averages.", { exact: true }).waitFor();
    assert.equal(await page.getByText("Swap Usage", { exact: true }).count(), 0);
    await page.getByRole("button", { name: /data table/i }).click();
    await page.getByRole("columnheader", { name: "Paging File", exact: true }).waitFor();
  });

  await test("a late response from the previous range never replaces the current one", async ({
    page,
    state,
    goto,
  }) => {
    const pending = gate();
    let held = false;
    state.custom = async ({ path, url, reply }) => {
      if (!/\/metrics$/.test(path)) return false;
      // Hold the first (1h/1m) response until after the 6h request resolves.
      if (!held && url.searchParams.get("interval") === "1m") {
        held = true;
        await pending.promise;
        const interval = 60000;
        const first = Math.floor(Date.parse(url.searchParams.get("from")) / interval) * interval;
        const points = [];
        for (let time = first; time <= Date.parse(url.searchParams.get("to")); time += interval) {
          points.push({
            time: new Date(time).toISOString(),
            cpu_percent: 99,
            memory_percent: 99,
            disk_percent: 99,
            swap_percent: 99,
            load_1: 9,
            load_5: 9,
            load_15: 9,
            net_recv_rate: 9,
            net_sent_rate: 9,
            disk_read_rate: 9,
            disk_write_rate: 9,
          });
        }
        await reply({
          server_id: 1,
          from: url.searchParams.get("from"),
          to: url.searchParams.get("to"),
          requested_interval: "1m",
          actual_interval: "1m",
          coarsen_reason: "",
          stat: "avg",
          coverage: 1,
          source: "raw",
          downsampled: false,
          points,
        });
        return true;
      }
      return false;
    };

    await goto("/servers/1");
    await page.getByRole("button", { name: "6h", exact: true }).click();
    // Let the newer request settle, then release the stale one.
    await page.getByRole("slider").first().waitFor();
    pending.release();
    await page.waitForTimeout(200);

    // The chart must still describe the 6h window: the stale 99% series would
    // produce value labels far above the mocked 30%.
    await page.getByRole("button", { name: "Show data table", exact: true }).click();
    const table = page.locator("#monitoring-data-table table");
    await table.waitFor();
    const cells = await table.locator("tbody tr").last().locator("td").allInnerTexts();
    assert.ok(
      cells.every((cell) => !cell.includes("99")),
      `stale response leaked into the table: ${JSON.stringify(cells)}`,
    );
  });

  await test("chart keyboard navigation distinguishes gaps/zero and handles range changes", async ({
    page,
    goto,
  }) => {
    await goto("/servers/1");
    const chart = page.getByRole("slider").first();
    await chart.focus();
    await page.keyboard.press("Home");
    assert.equal(await chart.getAttribute("aria-valuenow"), "0");
    // The chart now labels series with the axis vocabulary and formats the value
    // with its unit, so the announcement carries the real zero explicitly.
    assert.match(await chart.getAttribute("aria-valuetext"), /CPU: 0\.0%/);
    await capture(page, "monitoring-keyboard");
    await page.keyboard.press("ArrowRight");
    assert.equal(await chart.getAttribute("aria-valuenow"), "1");
    assert.match(await chart.getAttribute("aria-valuetext"), /No sample/);
    await page.keyboard.press("End");
    assert.equal(
      await chart.getAttribute("aria-valuenow"),
      await chart.getAttribute("aria-valuemax"),
    );
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "7d", exact: true }).click();
    await page.getByRole("slider").first().waitFor();
    assert.equal(
      await page.getByRole("button", { name: "7d", exact: true }).getAttribute("aria-pressed"),
      "true",
    );
  });

  await test(
    "touch chart supports horizontal drag without blocking vertical page scroll",
    async ({ page, context, goto }) => {
      await goto("/servers/1");
      const chart = page.getByRole("slider").first();
      const area = chart.locator('rect[fill="transparent"]');
      await area.scrollIntoViewIfNeeded();
      const box = await area.boundingBox();
      const client = await context.newCDPSession(page);
      const touch = (type, x, y) =>
        client.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
        });
      const y = box.y + box.height / 2;
      // A short interior drag exercises chart pointer capture without invoking
      // Chromium's page-level history gesture (which returns to about:blank).
      await touch("touchStart", box.x + box.width * 0.4, y);
      const before = Number(await chart.getAttribute("aria-valuenow"));
      await touch("touchMove", box.x + box.width * 0.6, y);
      await until(
        async () => Number(await chart.getAttribute("aria-valuenow")) > before,
        "touch drag changes selected timestamp",
      );
      await touch("touchEnd");
      assert.equal(new URL(page.url()).pathname, "/servers/1", "chart drag must stay on the server page");
      const scrollBefore = await page.evaluate(() => scrollY);
      await touch("touchStart", box.x + 30, y);
      for (let i = 1; i <= 5; i++) await touch("touchMove", box.x + 30, y - i * 12);
      await touch("touchEnd");
      await until(
        async () => (await page.evaluate(() => scrollY)) > scrollBefore,
        "vertical touch scroll",
      );
    },
    true,
  );

  await test("light/dark link and focus colors retain sufficient contrast", async ({
    page,
    goto,
  }) => {
    await goto("/servers");
    await page.getByRole("button", { name: "Alpha", exact: true }).waitFor();
    const contrast = (a, b) => {
      const luminance = (hex) => {
        hex = hex.replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, "#$1$1$2$2$3$3");
        const [r, g, b] = hex
          .match(/[a-f\d]{2}/gi)
          .map((v) => parseInt(v, 16) / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return r * 0.2126 + g * 0.7152 + b * 0.0722;
      };
      const [x, y] = [luminance(a), luminance(b)].sort((a, b) => b - a);
      return (x + 0.05) / (y + 0.05);
    };
    for (const dark of [false, true]) {
      const colors = await page.evaluate((dark) => {
        document.documentElement.classList.toggle("dark", dark);
        const style = getComputedStyle(document.documentElement);
        return Object.fromEntries(
          ["link", "link-hover", "ring", "card", "background", "primary-subtle",
           "chart-1", "chart-2", "chart-3", "chart-4"].map((key) => [
            key,
            style.getPropertyValue(`--color-${key}`).trim(),
          ]),
        );
      }, dark);
      for (const background of ["card", "background", "primary-subtle"])
        assert.ok(
          contrast(colors.link, colors[background]) >= 4.5,
          `${colors.link} on ${colors[background]}`,
        );
      assert.ok(contrast(colors.ring, colors.background) >= 3);
      // Informative chart graphics need 3:1 against the surface they are drawn on.
      for (const key of ["chart-1", "chart-2", "chart-3", "chart-4"]) {
        assert.ok(
          contrast(colors[key], colors.card) >= 3,
          `${key} ${colors[key]} on card ${colors.card} (${contrast(colors[key], colors.card).toFixed(2)}:1)`,
        );
      }
    }
  });
} finally {
  if (browser) await browser.close();
  server.kill();
}
nameSuite("ui-regressions", import.meta.url);
writeReport({ passed, failed });
console.log(`UI regressions: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
