// No model turn or real Talus deployment. Optionally exercise Codex itself by
// setting TALUS_CODEX_CLI to the absolute path to the official CLI.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { access, chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const exec = promisify(execFile);
const secret = () => 'fixture-' + randomBytes(24).toString('hex');
const modern = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };

function rpc(t, command, args, options) {
  const child = spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
  const closed = once(child, 'close');
  const replies = new Map();
  const reader = createInterface({ input: child.stdout });
  let next = 0, output = '';
  child.stderr.on('data', data => { output += data; });
  reader.on('line', line => {
    output += line;
    const reply = JSON.parse(line);
    replies.get(reply.id)?.(reply);
  });
  const send = data => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
  const request = (method, params = {}, id = ++next) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout waiting for ' + method)), 30000);
    replies.set(id, reply => {
      clearTimeout(timer);
      replies.delete(id);
      resolve(reply);
    });
    send({ method, params, id });
  });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  return { request, send, child, closed, output: () => output };
}

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'talus-codex-'));
  const configDir = join(home, '.config/talus');
  const config = join(configDir, 'codex.json');
  const key = join(home, 'key.pem'), cert = join(home, 'cert.pem');
  const env = { HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex'),
    PATH: process.env.PATH, NODE_EXTRA_CA_CERTS: cert, ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) };
  await mkdir(env.CODEX_HOME);
  await mkdir(configDir, { recursive: true });
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=Talus Codex fixture', '-addext', 'subjectAltName=IP:127.0.0.1',
    '-addext', 'basicConstraints=critical,CA:TRUE', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const calls = [];
  const directory = new Map();
  const binary = Buffer.from([0, 1, 128, 254, 255]);
  const server = createServer({ key: await readFile(key), cert: await readFile(cert) }, async (req, res) => {
    const body = [];
    for await (const chunk of req) body.push(chunk);
    const key = req.headers['x-api-key'];
    calls.push({ key, method: req.method, path: req.url, body: Buffer.concat(body).toString() });
    if (directory.has(req.url)) {
      const [status, data] = await directory.get(req.url)();
      res.writeHead(status, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data }));
    }
    if (req.url.endsWith('/stall')) {
      res.write('started');
      return;
    }
    if (req.url.endsWith('/redirect')) { res.writeHead(302, { location: '/followed' }); return res.end(); }
    if (req.url.endsWith('/file')) { res.setHeader('content-type', 'application/octet-stream'); return res.end(binary); }
    if (req.url.endsWith('/leak')) return res.end(key);
    if (req.url.endsWith('/large')) return res.end('s'.repeat(1024 * 1024 + 1));
    res.writeHead(req.url.endsWith('/denied') ? 403 : 200, { 'content-type': 'application/json',
      'x-api-key': key, 'x-echo': key, 'set-cookie': 'private-fixture=1' });
    res.end(JSON.stringify({ data: [] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(home, { recursive: true, force: true });
  });
  const url = 'https://127.0.0.1:' + server.address().port + '/proxy';
  const save = apiKey => writeFile(config, JSON.stringify({ url, apiKey }), { mode: 0o600 });
  return { calls, config, directory, env, home, binary, save };
}

test('Codex plugin is portable and keeps Talus credentials in the MCP host', async t => {
  const { calls, config, directory, env, home, binary, save } = await fixture(t);
  const marketplace = JSON.parse(await readFile(join(root, '.agents/plugins/marketplace.json')));
  const entry = marketplace.plugins.find(plugin => plugin.name === 'talus');
  assert.equal(entry.source.source, 'local');
  const plugin = join(home, 'installed copy');
  await cp(join(root, entry.source.path), plugin, { recursive: true });
  const manifest = JSON.parse(await readFile(join(plugin, '.codex-plugin/plugin.json')));
  assert.equal(manifest.name, entry.name);
  await access(join(plugin, manifest.interface.logo));
  const { mcpServers: { talus } } = JSON.parse(await readFile(join(plugin, manifest.mcpServers)));
  assert.equal(talus.type, 'stdio');
  assert.equal(talus.command, 'node');
  assert.equal(talus.cwd, './');
  const skill = await readFile(join(plugin, 'skills/talus/SKILL.md'), 'utf8');
  assert.match(skill, /talus_request/);
  assert.match(skill, /talus_transfer_setup/);
  assert.doesNotMatch(skill, /talus:portable-setup|DSH_TALUS/);
  const start = () => rpc(t, process.execPath, talus.args,
    { cwd: join(plugin, talus.cwd), env: { ...env, TALUS_API_KEY: 'ignored-environment-key', TALUS_URL: 'https://ignored.invalid' } });
  const host = start();
  const { request } = host;
  const tool = async (args, name = 'talus_request') => {
    const { result, error } = await request('tools/call', { name, arguments: args, _meta: modern });
    assert.equal(error, undefined);
    return result;
  };
  const data = result => {
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const first = secret(), second = secret();
  const path = '/api/v1/servers';

  await t.test('discovers tools on current and older Codex protocols', async () => {
    const discover = (await request('server/discover', { _meta: modern })).result;
    assert.equal(discover.resultType, 'complete');
    assert.equal(discover._meta['io.modelcontextprotocol/serverInfo'].version, manifest.version);
    assert.ok(discover.ttlMs >= 0);
    const legacy = (await request('initialize', { protocolVersion: '2025-11-25' })).result;
    assert.equal(legacy.protocolVersion, '2025-11-25');
    assert.deepEqual(legacy.capabilities, { tools: {} });
    const list = (await request('tools/list', { _meta: modern })).result;
    assert.deepEqual(list.tools.map(tool => tool.name), ['talus_request', 'talus_transfer_setup']);
    assert.equal((await request('missing')).error.code, -32601);
    assert.equal((await request('tools/call', { name: 'missing' })).error.code, -32602);
    assert.equal((await request('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': 'future' } })).error.code, -32022);
  });

  await t.test('checks private configuration, live rotation, filtered headers and HTTP status', async () => {
    assert.equal((await tool({ path })).isError, true);
    await save(first);
    if (process.platform !== 'win32') {
      await chmod(config, 0o644);
      assert.equal((await tool({ path })).isError, true);
      await chmod(config, 0o600);
    }
    assert.equal(calls.length, 0);
    const result = data(await tool({ path, method: 'POST', json: { name: 'test' } }));
    assert.equal(result.status, 200);
    assert.deepEqual(JSON.parse(result.body), { data: [] });
    assert.equal(result.headers['set-cookie'], undefined);
    assert.equal(result.headers['x-echo'], undefined);
    assert.equal(calls[0].path, '/proxy/api/v1/servers');
    assert.equal(calls[0].body, '{"name":"test"}');
    assert.equal(calls[0].key, first);
    await save(second);
    assert.equal(data(await tool({ path: '/api/v1/denied' })).status, 403);
    assert.equal(calls.at(-1).key, second);
  });

  await t.test('Codex reports remote failure and truncation separately from transport status', async () => {
    const path = '/api/v1/servers/7/exec';
    const command = { path, method: 'POST', json: { command: 'fixture', timeout: 90 } };
    directory.set('/proxy' + path, () => [200, { exit_code: 1, stderr_truncated: true }]);
    const failed = data(await tool(command));
    assert.equal(failed.status, 200);
    assert.equal(failed.exec.outcome, 'failed');
    assert.equal(failed.exec.exit_code, 1);
    assert.equal(failed.exec.stderr_truncated, true);
    assert.equal(JSON.parse(calls.at(-1).body).output_stream_limit, 65536);
    directory.set('/proxy' + path, () => [504, null]);
    const before = calls.length;
    const lost = data(await tool(command));
    assert.equal(lost.exec.outcome, 'unknown');
    assert.match(lost.exec.guidance, /before retrying/);
    assert.equal(calls.length, before + 1);
  });

  await t.test('rejects external targets, authentication overrides, redirects and non-text responses', async () => {
    const before = calls.length;
    for (const args of [{ path: 'https://example.test/api/v1/servers' }, { path: '/api/v1/../other' },
      { path, headers: { 'x-api-key': 'untrusted' } }, { path, apiKey: 'untrusted' }, { path, headers: [] },
      { path, timeout_ms: 0 }, { path, method: 'INVALID' }, { path, method: 'POST', json: 'x'.repeat(1024 * 1024) }]) {
      assert.equal((await tool(args)).isError, true);
    }
    assert.equal(calls.length, before);
    for (const action of ['redirect', 'leak', 'large', 'file']) {
      assert.equal((await tool({ path: '/api/v1/' + action })).isError, true);
    }
    assert.equal(calls.length, before + 4);
  });

  await t.test('cancels a stalled request and remains responsive', async () => {
    assert.equal((await tool({ path: '/api/v1/stall', timeout_ms: 50 })).isError, true);
    host.send({ id: 'cancel-me', method: 'tools/call', params: { name: 'talus_request', arguments: { path: '/api/v1/stall' } } });
    host.send({ method: 'notifications/cancelled', params: { requestId: 'cancel-me' } });
    assert.deepEqual((await request('ping')).result, {});
    assert.equal(data(await tool({ path })).status, 200);
  });

  if (process.platform !== 'win32') await t.test('normal host shutdown cleans up private files without a setup warning', async () => {
    const session = start();
    const { result } = await session.request('tools/call', { name: 'talus_transfer_setup' });
    const paths = data(result);
    await access(paths.TALUS_BROKER);
    session.child.kill('SIGTERM');
    assert.equal((await session.closed)[0], 0);
    await assert.rejects(access(paths.TALUS_BROKER), { code: 'ENOENT' });
    assert.doesNotMatch(session.output(), /Talus host stopped/);
  });

  await t.test('issues helper paths for binary transfers and removes the descriptor on EOF', async () => {
    const lookup = () => tool({}, 'talus_transfer_setup').then(data);
    const [paths, again] = await Promise.all([lookup(), lookup()]);
    assert.deepEqual(paths, again);
    assert.deepEqual(Object.keys(paths).sort(), ['TALUS_BROKER', 'TALUS_REQUEST']);
    const output = join(home, 'download');
    await exec(process.execPath, [paths.TALUS_REQUEST, '--broker', paths.TALUS_BROKER,
      '--path', '/api/v1/file', '--output', output], { env });
    assert.deepEqual(await readFile(output), binary);
    assert.equal(calls.at(-1).key, second);
    host.child.stdin.end();
    assert.equal((await host.closed)[0], 0);
    await assert.rejects(access(paths.TALUS_BROKER), { code: 'ENOENT' });
    for (const value of [first, second, 'ignored-environment-key', 'private-fixture=1']) {
      assert.ok(!host.output().includes(value), 'protected material appeared in MCP output');
    }
  });
});

test('Codex hooks refresh scoped names without persisting prompts or resource data', async t => {
  const { calls, config, directory, env, home, save } = await fixture(t);
  const pluginData = join(home, 'plugin data');
  const cache = join(pluginData, 'talus-directory-v1');
  const hosts = '/proxy/api/v1/servers/summary', apps = '/proxy/api/v1/services';
  const first = secret(), second = secret();
  const prompt = 'private test prompt';
  const forbidden = [first, second, prompt, 'private-fixture-session', '10.0.0.4', 'hidden-guide', '127.0.0.1'];
  const hook = async (event, session = 'private-fixture-session', data = pluginData) => {
    const proc = exec(process.execPath, [join(root, 'plugins/codex/hooks/catalog.mjs')],
      { cwd: home, env: { ...env, PLUGIN_DATA: data }, timeout: 6000 });
    proc.child.stdin.end(JSON.stringify({ hook_event_name: event, session_id: session, prompt }));
    const { stdout, stderr } = await proc;
    assert.equal(stderr, '');
    for (const item of forbidden) assert.ok(!stdout.includes(item), 'sensitive hook output');
    if (!stdout) return '';
    const { hookSpecificOutput: result } = JSON.parse(stdout);
    assert.equal(result.hookEventName, event);
    return result.additionalContext;
  };
  const start = () => hook('SessionStart'), submit = () => hook('UserPromptSubmit');
  directory.set(hosts, () => [200, [{ id: 8, name: '东京主机', host: '10.0.0.4' }]]);
  directory.set(apps, () => [200, [{ id: 13, name: 'metrics', display_name: '监控中心', server_id: 8, usage_guide_excerpt: 'hidden-guide' }]]);
  assert.equal(await start(), '');
  await save(first);
  assert.equal(await hook('Stop'), '');
  assert.equal(await hook('SessionStart', ''), '');
  assert.equal(await hook('UserPromptSubmit', 'session', ''), '');
  assert.equal(calls.length, 0);

  const listing = await start();
  assert.match(listing, /东京主机/);
  assert.match(listing, /监控中心/);
  assert.match(listing, /"server_id":8/);
  assert.deepEqual(calls.map(call => call.path).sort(), [hosts, apps].sort());
  assert.ok(calls.every(call => call.key === first && call.method === 'GET' && !call.body));
  const files = await readdir(cache);
  assert.equal(files.length, 1);
  assert.match(files[0], /^[a-f0-9]{64}\.json$/);
  const marker = join(cache, files[0]);
  const expire = async () => {
    const record = JSON.parse(await readFile(marker, 'utf8'));
    record.until = Date.now() - 1;
    await writeFile(marker, JSON.stringify(record));
  };
  const saved = await readFile(marker, 'utf8');
  for (const item of [...forbidden, '东京主机', '监控中心', 'metrics']) assert.ok(!saved.includes(item));
  if (process.platform !== 'win32') assert.equal((await stat(marker)).mode & 0o777, 0o600);
  assert.equal(await submit(), '');
  assert.equal(calls.length, 2);
  await expire();
  assert.equal(await submit(), '', 'unchanged results should not repeat after expiry');
  assert.equal(calls.length, 4);
  assert.equal(await start(), listing, 'a resumed session receives a fresh snapshot');
  assert.equal(calls.length, 6);

  await save(second);
  directory.set(hosts, () => [403, []]);
  const limited = await submit();
  assert.match(limited, /监控中心/);
  assert.doesNotMatch(limited, /东京主机|server_id/);
  assert.equal(calls.length, 8);
  assert.ok(calls.slice(-2).every(call => call.key === second));
  directory.set(apps, () => [401, []]);
  await expire();
  assert.match(await submit(), /Discard/);
  assert.equal(await submit(), '');
  assert.equal(calls.length, 10);

  // Reconfigure the account while a response is in flight.
  directory.set(apps, async () => { await save(first); return [200, [{ id: 12, name: 'old-result' }]]; });
  assert.equal(await start(), '');
  directory.set(apps, () => [200, [{ id: 14, name: 'new-result' }]]);
  assert.match(await submit(), /new-result/);
  await rm(config);
  assert.match(await submit(), /Discard/);
  assert.equal(await submit(), '');
  assert.equal(calls.length, 14);
  assert.deepEqual(await readdir(cache), []);

  await save(first);
  const sessions = ['work-a', 'work-b', 'work-c'];
  const initial = await Promise.all(sessions.map(session => hook('SessionStart', session)));
  assert.ok(initial.every(value => value.includes('new-result')));
  const count = calls.length;
  const followup = await Promise.all(sessions.map(session => hook('UserPromptSubmit', session)));
  assert.ok(followup.every(value => !value));
  assert.equal(calls.length, count, 'concurrent sessions retain independent freshness markers');
  for (let i = 0; i < 32; i++) await writeFile(join(cache, String(i).padStart(64, '0') + '.json'), '{}');
  await writeFile(join(cache, 'unrelated.txt'), 'keep');
  await start();
  assert.equal((await readdir(cache)).filter(file => file.endsWith('.json')).length, 32);
  assert.equal(await readFile(join(cache, 'unrelated.txt'), 'utf8'), 'keep');
});

if (process.env.TALUS_CODEX_CLI) {
  test('Codex loads the repository marketplace, skill and authenticated tool in an isolated profile', async t => {
    const { calls, env, home, save } = await fixture(t);
    const cli = process.env.TALUS_CODEX_CLI;
    const key = secret();
    await save(key);
    // No account, model turn or external model provider. Codex can prewarm a
    // connection on thread/start, so point the test provider at local loopback.
    await writeFile(join(env.CODEX_HOME, 'config.toml'), `model_provider = "fixture"
[model_providers.fixture]
name = "Local test"
base_url = "http://127.0.0.1:1"
wire_api = "responses"
`);
    const options = { cwd: home, env, timeout: 45000 };
    const run = async (...args) => JSON.parse((await exec(cli, ['plugin', ...args, '--json'], options)).stdout);
    await run('marketplace', 'add', root);
    const installed = await run('add', 'talus@talus-plugins');
    assert.equal(installed.pluginId, 'talus@talus-plugins');
    const listed = await run('list', '--marketplace', 'talus-plugins');
    assert.ok(listed.installed.some(item => item.enabled && item.pluginId === installed.pluginId));

    const app = rpc(t, cli, ['app-server', '--listen', 'stdio://'], { cwd: home, env });
    const send = async (method, params) => {
      const { result, error } = await app.request(method, params);
      assert.equal(error, undefined, method + ': ' + error?.message);
      return result;
    };
    await send('initialize', { clientInfo: { name: 'talus_verify', version: '0.1.0' }, capabilities: { experimentalApi: true } });
    app.send({ method: 'initialized' });
    const listedHooks = await send('hooks/list', { cwds: [home] });
    const hooks = listedHooks.data[0].hooks.filter(hook => hook.pluginId === installed.pluginId);
    assert.deepEqual(hooks.map(hook => hook.eventName).sort(), ['sessionStart', 'userPromptSubmit']);
    assert.ok(hooks.every(hook => hook.trustStatus === 'untrusted' && hook.command.includes('catalog.mjs')));
    const { data } = await send('skills/list', { cwds: [home], forceReload: true });
    const skill = data[0].skills.find(item => item.pluginId === installed.pluginId);
    assert.ok(skill?.enabled);
    assert.equal(skill.name, 'talus:talus');
    assert.equal(skill.path, join(installed.installedPath, 'skills/talus/SKILL.md'));
    const { thread } = await send('thread/start', { cwd: home, ephemeral: true });
    const servers = await send('mcpServerStatus/list', { threadId: thread.id });
    const server = servers.data.find(item => item.pluginId === installed.pluginId);
    assert.ok(server?.tools.talus_request && server.tools.talus_transfer_setup, server?.toolsError);
    const result = await send('mcpServer/tool/call', { server: server.name, threadId: thread.id,
      tool: 'talus_request', arguments: { path: '/api/v1/servers' } });
    assert.ok(!result.isError, result.content[0].text);
    assert.equal(JSON.parse(result.content[0].text).status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].key, key);
    assert.ok(!app.output().includes(key));
    app.child.stdin.end();
    await app.closed;
    await run('remove', installed.pluginId);
  });
}
