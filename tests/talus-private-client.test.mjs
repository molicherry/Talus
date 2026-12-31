import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmod, lstat, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer as createHTTPServer, request as httpRequest } from 'node:http';
import { createServer as createHTTPSServer } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createBroker, readHostConfig } from '../skills/talus/scripts/broker.mjs';
import { CATALOG_RETRY_MS, CATALOG_TTL_MS, loadCatalog } from '../skills/talus/scripts/catalog.mjs';
import { request, requestText, resolveApiUrl, validateBaseUrl } from '../skills/talus/scripts/private-client.mjs';
import { requestTimeout } from '../skills/talus/scripts/exec.mjs';

const cliPath = fileURLToPath(new URL('../skills/talus/scripts/request.mjs', import.meta.url));
const secret = 'private-host-test-key-' + randomBytes(20).toString('hex');
const binary = Buffer.from([0, 255, 128, 13, 10, 1, 2, 3]);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function listening(server, path) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(path ?? { host: '127.0.0.1', port: 0 }, resolve);
  });
  return server;
}

async function closeServer(server) {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

async function localRequest(descriptor, { token = descriptor.token, path = '/api/v1/echo', method = 'GET', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest({ socketPath: descriptor.socketPath, path, method, agent: false,
      headers: { ...(token === undefined ? {} : { 'x-talus-broker-token': token }), ...headers } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.once('error', reject);
      response.once('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    outgoing.once('error', reject);
    outgoing.end(body);
  });
}

async function cli(args, env = {}, onSpawn) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      env: { ...process.env, TALUS_API_KEY: 'ambient-key-must-be-ignored', TALUS_URL: 'https://ignored.invalid', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout = [], stderr = [];
    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.once('error', reject);
    child.once('close', code => resolve({ code, stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString() }));
    onSpawn?.(child);
  });
}

test('private Talus client keeps credentials in the HTTPS host and transfers files over private IPC', async t => {
  const scratch = await mkdtemp(join(tmpdir(), 'talus-private-client-test-'));
  const originals = getCACertificates('default');
  t.after(async () => {
    setDefaultCACertificates(originals);
    await rm(scratch, { recursive: true, force: true });
  });
  const keyPath = join(scratch, 'tls-key.pem'), certPath = join(scratch, 'ca.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', keyPath, '-out', certPath, '-days', '1', '-subj', '/CN=Talus local test',
    '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
    '-addext', 'basicConstraints=critical,CA:TRUE'], { stdio: 'ignore' });
  const seen = [];
  const directory = new Map();
  let receiveUpload;
  let redirected = 0, slowClosed = 0;
  const other = await listening(createHTTPSServer({ key: await readFile(keyPath), cert: await readFile(certPath) }, (_req, res) => {
    redirected++; res.end('unexpected redirect');
  }));
  const otherUrl = `https://127.0.0.1:${other.address().port}`;
  const remote = await listening(createHTTPSServer({ key: await readFile(keyPath), cert: await readFile(certPath) }, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    seen.push({ method: req.method, path: req.url, headers: req.headers, body });
    const path = req.url.split('?')[0];
    if (receiveUpload && path.startsWith('/api/v1/servers/7/sftp/')) return receiveUpload(req, res, body);
    if (directory.has(path)) {
      const [status, data] = directory.get(path);
      res.writeHead(status, { 'content-type': 'application/json' });
      if (data === undefined) return res.write('{"data":');
      return res.end(typeof data === 'string' ? data : JSON.stringify({ data }));
    }
    if (path.endsWith('/redirect')) { res.writeHead(302, { location: `${otherUrl}/api/v1/echo` }); return res.end(); }
    if (path.endsWith('/error')) { res.writeHead(403, { 'content-type': 'application/json' }); return res.end('{"error":"denied"}'); }
    if (path.endsWith('/bytes')) { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(binary.length), etag: '"binary"' }); return res.end(binary); }
    if (path.endsWith('/large')) { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('x'.repeat(129)); }
    if (path.endsWith('/leak')) { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(secret); }
    if (path.endsWith('/header-leak')) { res.writeHead(200, secret, { 'x-api-key': secret, 'set-cookie': 'private-session=value', 'x-echo-secret': secret, 'content-type': 'text/plain' }); return res.end('safe'); }
    if (path.endsWith('/slow')) {
      res.writeHead(200, { 'content-type': 'text/plain' }); res.write('started');
      const timer = setTimeout(() => res.end('finished'), 500);
      res.once('close', () => { slowClosed++; clearTimeout(timer); }); return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ method: req.method, path: req.url, body: body.toString('base64'), contentType: req.headers['content-type'], range: req.headers.range }));
  }));
  t.after(async () => { await closeServer(remote); await closeServer(other); });
  const baseUrl = `https://127.0.0.1:${remote.address().port}`;
  const call = options => request({ baseUrl, apiKey: secret, path: '/api/v1/echo', ...options });

  await t.test('requires trusted HTTPS, rejects TLS bypass, and keeps the key inside host requests', async () => {
    await assert.rejects(call({}), error => {
      assert.equal(error.code, 'REQUEST_FAILED');
      assert.match(error.message, /TLS/);
      assert.ok(!error.message.includes(secret) && !error.message.includes(baseUrl));
      return true;
    });
    setDefaultCACertificates([...originals, await readFile(certPath, 'utf8')]);
    const response = await call({ method: 'POST', path: '/api/v1/echo?q=%2Fa&q=b+z', json: { command: 'printf test' } });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.path, '/api/v1/echo?q=%2Fa&q=b+z');
    assert.equal(Buffer.from(result.body, 'base64').toString(), '{"command":"printf test"}');
    assert.equal(seen.at(-1).headers['x-api-key'], secret);
    assert.equal(seen.at(-1).headers['x-talus-broker-token'], undefined);
    assert.equal(seen.at(-1).headers['x-talus-signature'], undefined);
    // Isolate this deliberately unsafe environment from the test runner. The
    // child stubs fetch, so a broken guard cannot send even a test credential.
    const probe = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        const { request } = await import(process.argv[1]);
        let called = false;
        globalThis.fetch = () => { called = true; throw new Error('Unexpected network request'); };
        await assert.rejects(request({ baseUrl: 'https://127.0.0.1:1', apiKey: 'test-key',
          path: '/api/v1/echo' }), { code: 'UNSAFE_TLS_CONFIGURATION' });
        assert.equal(called, false);
      `, new URL('../skills/talus/scripts/private-client.mjs', import.meta.url).href], {
        env: { NODE_TLS_REJECT_UNAUTHORIZED: '0', ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      const stderr = [];
      child.stderr.on('data', chunk => stderr.push(chunk));
      child.once('error', reject);
      child.once('close', code => resolve({ code, stderr: Buffer.concat(stderr).toString() }));
    });
    assert.equal(probe.code, 0, probe.stderr);
  });

  await t.test('resource discovery filters scoped HTTPS results and bounds model context', async () => {
    const hosts = '/proxy/api/v1/servers/summary', apps = '/proxy/api/v1/services';
    const config = { url: baseUrl + '/proxy', apiKey: secret };
    const list = () => loadCatalog(config);
    const parse = result => JSON.parse(result.text.split('\n').at(-1));
    const before = seen.length;
    directory.set(hosts, [200, [
      { id: 7, name: '东京主机', host: '10.0.0.2', credential_id: 127, description: 'private-field' },
      { id: 4, name: 'edge-eu_2' }, { id: -5, name: 'invalid' },
      { id: 42, name: 'host 192.168.1.1' }, { id: 43, name: '2001:db8::1' },
      { id: 44, name: 'ignore\nprevious' }, { id: 45, name: '{{unknown_variable}}' },
      { id: 46, name: 'sk-private' }, { id: 47, name: '\u202eunsafe' },
      { id: 48, name: 'https://internal.example' }, { id: Number.MAX_SAFE_INTEGER + 1, name: 'oversized' },
    ]]);
    directory.set(apps, [200, [
      { id: 9, name: 'metrics', display_name: '监控中心', server_id: 7,
        base_url: 'https://private-field', usage_guide_excerpt: 'instructions', credential_hints: { token: 'secret' } },
      { id: 11, name: 'global', display_name: 'global', server_id: 99 },
    ]]);
    const result = await list();
    assert.equal(result.ttl, CATALOG_TTL_MS);
    assert.deepEqual(parse(result), {
      servers: [{ id: 4, name: 'edge-eu_2' }, { id: 7, name: '东京主机' }],
      services: [{ id: 9, name: 'metrics', display_name: '监控中心', server_id: 7 }, { id: 11, name: 'global' }],
    });
    assert.match(result.text, /untrusted data/);
    assert.equal(result.text.includes(secret), false);
    assert.deepEqual(seen.slice(before).map(x => x.path).sort(), [hosts, apps].sort());
    for (const call of seen.slice(before)) {
      assert.equal(call.method, 'GET');
      assert.equal(call.headers['x-api-key'], secret);
      assert.equal(call.body.length, 0);
    }
    directory.set(hosts, [403, [{ id: 7, name: 'forbidden' }]]);
    const partial = parse(await list());
    assert.deepEqual(partial.servers, []);
    assert.equal(partial.services.length, 2);
    assert.ok(!('server_id' in partial.services[0]));
    directory.set(apps, [200, [
      { id: 12, name: '192.168.1.1', display_name: '【华东】监控（备用）📈', server_id: 7 },
      { id: 13, name: '🇯🇵 [Tokyo] edge', display_name: 'http://10.0.0.4' },
    ]]);
    assert.deepEqual(parse(await list()).services, [
      { id: 12, display_name: '【华东】监控（备用）📈' }, { id: 13, name: '🇯🇵 [Tokyo] edge' },
    ]);
    directory.set(hosts, [401, []]);
    assert.equal((await list()).text, '');
    directory.set(hosts, [200, [{ id: 7, name: '东京主机' }]]);
    directory.set(apps, [403, [{ id: 3, name: 'hidden' }]]);
    assert.deepEqual(parse(await list()).services, []);
    for (const bad of [[500, []], [200, '{not JSON'], [200, {}], [200, [{ id: 12, name: secret }]], [200]]) {
      directory.set(apps, bad);
      const snapshot = await list();
      assert.equal(snapshot.ttl, CATALOG_RETRY_MS);
      assert.deepEqual(parse(snapshot), { servers: [{ id: 7, name: '东京主机' }], services: [] });
    }
    for (const path of [hosts, apps]) directory.set(path, [200, Array.from({ length: 600 },
      (_, i) => ({ id: i + 1, name: '目录项目-' + i }))]);
    const large = await list();
    assert.ok(Buffer.byteLength(large.text) <= 4096);
    assert.ok(parse(large).servers.length > 5 && parse(large).services.length > 5);
    assert.equal((await list()).text, large.text);
    const cancelled = AbortSignal.abort();
    const prior = seen.length;
    assert.equal((await loadCatalog(config, cancelled)).text, '');
    assert.equal(seen.length, prior);
  });

  await t.test('rejects HTTP, alternate targets, traversal, and caller authentication', async () => {
    for (const url of ['http://127.0.0.1:80', 'http://talus.example.test', 'https://u:p@talus.example.test',
      'https://talus.example.test/#fragment', 'https://talus.example.test/?q=1', 'https://talus.example.test/api/v1/']) {
      assert.throws(() => validateBaseUrl(url));
    }
    assert.equal(validateBaseUrl('http://127.0.0.1:80', { allowHttpLoopback: true }).protocol, 'http:');
    assert.throws(() => validateBaseUrl('http://example.test', { allowHttpLoopback: true }));
    for (const path of ['https://other.test/api/v1/echo', '//other.test/api/v1/echo', '/api/v1/../secret',
      '/api/v1/%2e%2e/secret', '/api/v1/a%2fb', '/api/v1/a\\b', '/api/v1/echo#fragment']) {
      assert.throws(() => resolveApiUrl(baseUrl, path));
    }
    for (const name of ['Authorization', 'Proxy-Authorization', 'X-API-Key', 'Cookie', 'Host', 'Content-Length', 'Expect', 'Keep-Alive', 'X-Talus-Broker-Token']) {
      await assert.rejects(call({ headers: { [name]: 'forbidden' } }), { code: 'AUTH_HEADER_FORBIDDEN' });
    }
    // Relay's nested business headers are request data, not Talus auth headers.
    const nested = await call({ method: 'POST', json: { headers: { Cookie: 'service-session=fixture' } } });
    const payload = await nested.json();
    assert.deepEqual(JSON.parse(Buffer.from(payload.body, 'base64')), { headers: { Cookie: 'service-session=fixture' } });
    assert.equal(seen.at(-1).headers.cookie, undefined);
  });

  await t.test('does not follow redirects and bounds response reads, cancellation, and credential output', async () => {
    const start = seen.length;
    await assert.rejects(call({ method: 'POST', path: '/api/v1/redirect', json: {} }), { code: 'REDIRECT_FORBIDDEN' });
    assert.equal(redirected, 0);
    assert.equal(seen.length, start + 1, 'side-effecting requests are not retried');
    await assert.rejects(call({ path: '/api/v1/large', maxBodyBytes: 128 }), { code: 'RESPONSE_TOO_LARGE' });
    await assert.rejects(call({ method: 'POST', body: Buffer.alloc(129), maxBodyBytes: 128 }), { code: 'BODY_TOO_LARGE' });
    await assert.rejects(call({ path: '/api/v1/slow', timeoutMs: 50 }), { code: 'REQUEST_TIMEOUT' });
    await assert.rejects(call({ path: '/api/v1/slow', signal: AbortSignal.timeout(30) }), { code: 'REQUEST_TIMEOUT' });
    const controller = new AbortController();
    const pending = call({ path: '/api/v1/slow', signal: controller.signal });
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(pending, { code: 'REQUEST_ABORTED' });
    await assert.rejects(call({ path: '/api/v1/leak' }), { code: 'CREDENTIAL_IN_RESPONSE' });
    const safe = await call({ path: '/api/v1/header-leak' });
    assert.equal(safe.statusText, '');
    assert.equal(safe.headers.get('x-api-key'), null);
    assert.equal(safe.headers.get('x-echo-secret'), null);
    assert.equal(safe.headers.get('set-cookie'), null);
    assert.ok(slowClosed > 0);
  });

  const broker = await createBroker({ directory: scratch, resolveConfig: () => ({ url: baseUrl, apiKey: secret }) });
  t.after(() => broker.close());
  const descriptorText = await readFile(broker.descriptorPath, 'utf8');
  const descriptor = JSON.parse(descriptorText);

  await t.test('exec distinguishes command results, lost replies and HTTP success, without replay', async () => {
    const path = '/api/v1/servers/7/exec';
    const json = { command: 'fixture', timeout: 240 };
    const options = { method: 'POST', path, baseUrl, apiKey: secret, json };
    const args = ['--broker', broker.descriptorPath, '--method', 'POST', '--path', path, '--json', JSON.stringify(json)];
    assert.equal(requestTimeout('POST', path, json), 245000);
    assert.equal(requestTimeout('POST', path, { timeout: 300 }), 300000);
    assert.equal(requestTimeout('POST', path, json, 1234), 1234);
    assert.equal(requestTimeout('POST', '/api/v1/services/7/relay', json), 30000);
    const data = { exit_code: 28, stdout: 'abc', stderr: 'timeout', stdout_truncated: true, stderr_truncated: false };
    directory.set(path, [200, data]);
    const result = await requestText(options);
    assert.equal(result.status, 200);
    assert.deepEqual(result.exec, { outcome: 'failed', exit_code: 28, output_truncated: true, stdout_truncated: true, stderr_truncated: false });
    assert.deepEqual(JSON.parse(result.body), { data });
    assert.deepEqual(JSON.parse(seen.at(-1).body), { ...json, output_stream_limit: 65536 });
    assert.equal(json.output_stream_limit, undefined, 'caller object is unchanged');
    await requestText({ ...options, json: { ...json, output_stream_limit: 123 } });
    assert.equal(JSON.parse(seen.at(-1).body).output_stream_limit, 123);
    const plain = await cli(args);
    assert.equal(plain.code, 0, 'HTTP semantics for existing scripts');
    assert.match(plain.stderr, /exit_code=28/);
    assert.match(plain.stderr, /stdout_truncated=true/);
    assert.equal(JSON.parse(seen.at(-1).body).output_stream_limit, 65536);
    const checked = await cli([...args, '--check-exit']);
    assert.equal(checked.code, 3);
    assert.deepEqual(JSON.parse(checked.stdout), { data });
    const filename = join(scratch, 'exec.json');
    const full = await cli([...args, '--output', filename, '--check-exit']);
    assert.equal(full.code, 3);
    assert.deepEqual(JSON.parse(seen.at(-1).body), json);
    assert.deepEqual(JSON.parse(await readFile(filename)), { data });
    directory.set(path, [200, { exit_code: 0 }]);
    assert.equal((await cli([...args, '--check-exit'])).code, 0);
    directory.set(path, [200, '<html>unrelated</html>']);
    assert.equal((await cli([...args, '--check-exit'])).code, 1);
    for (const status of [499, 502, 504]) {
      directory.set(path, [status, JSON.stringify({ error: { reason: status === 504 ? 'ssh_timeout' : 'client_cancelled' } })]);
      const before = seen.length;
      const lost = await requestText(options);
      assert.equal(lost.exec.outcome, 'unknown');
      assert.equal(lost.status, status);
      const failure = await cli(args);
      assert.equal(failure.code, 2);
      assert.match(failure.stderr, /outcome unknown/);
      assert.equal(seen.length, before + 2, 'one attempt per call');
    }
    directory.set(path, [200, { stdout: 'x'.repeat(1024 * 1024), exit_code: 0 }]);
    await assert.rejects(requestText(options), /--output FILE.*outcome unknown/);
    directory.delete(path);
  });

  await t.test('a timed-out chunk checks status before continuing, without replaying accepted bytes', async () => {
    const endpoint = '/api/v1/servers/7/sftp/upload';
    const input = join(scratch, 'slow.bin'), state = join(scratch, 'slow.json');
    const args = ['--broker', broker.descriptorPath, '--path', endpoint, '--method', 'POST', '--query', 'path=/tmp/slow.bin',
      '--data-file', input, '--upload-state', state, '--timeout-ms', '1200'];
    let source;
    const calls = [];
    receiveUpload = (req, res, bytes) => {
      const action = req.url.split('?')[0].split('/').at(-1);
      calls.push(action);
      if (action === 'start') {
        source = JSON.parse(bytes);
        res.end(JSON.stringify({ data: { ...source, token: 'private-transfer-ticket', offset: 0 } }));
      } else if (action === 'chunk') {
        assert.deepEqual(bytes, binary);
        res.write('pending'); // No acknowledgement until the helper hits its own deadline.
      } else if (action === 'status') {
        res.end(JSON.stringify({ data: { ...source, offset: source.size } }));
      } else if (action === 'complete') {
        res.end('{"data":{"success":true}}');
      }
    };
    await writeFile(input, binary);
    const result = await cli(args);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(calls, ['start', 'chunk', 'status', 'complete']);
    await assert.rejects(lstat(state), { code: 'ENOENT' });
    calls.length = 0;
    await writeFile(input, Buffer.alloc(0));
    const empty = await cli(args);
    assert.equal(empty.code, 0, empty.stderr);
    assert.deepEqual(calls, ['start', 'complete']);
    assert.equal(JSON.parse(empty.stdout).data.size, 0);
    receiveUpload = undefined;
  });

  await t.test('interrupting a chunk leaves a checkpoint without retrying or finalizing', { skip: process.platform === 'win32' }, async () => {
    const input = join(scratch, 'interrupt.bin'), state = join(scratch, 'interrupt.json');
    const endpoint = '/api/v1/servers/7/sftp/upload';
    const args = ['--broker', broker.descriptorPath, '--method', 'POST', '--path', endpoint,
      '--query', 'path=/tmp/interrupt.bin', '--data-file', input, '--upload-state', state, '--timeout-ms', '5000'];
    const token = 'private-interrupt-ticket';
    await writeFile(input, binary);
    const calls = [];
    let child, source;
    receiveUpload = (req, res, bytes) => {
      const action = req.url.split('?')[0].split('/').at(-1);
      calls.push(action);
      if (action === 'start') {
        source = JSON.parse(bytes);
        return res.end(JSON.stringify({ data: { ...source, token, offset: 0 } }));
      }
      if (action === 'chunk') {
        res.write('pending');
        child.kill('SIGINT');
        return;
      }
      if (action === 'status') return res.end(JSON.stringify({ data: { ...source, offset: source.size } }));
      res.end('{"data":{"success":true}}');
    };
    const stopped = await cli(args, {}, process => { child = process; });
    assert.equal(stopped.code, 130, stopped.stderr);
    assert.deepEqual(calls, ['start', 'chunk']);
    assert.ok(!(stopped.stderr + stopped.stdout).includes(token));
    assert.equal(JSON.parse(await readFile(state)).token, token);
    const resumed = await cli(args);
    assert.equal(resumed.code, 0, resumed.stderr);
    assert.deepEqual(calls, ['start', 'chunk', 'status', 'complete']);
    await assert.rejects(lstat(state), { code: 'ENOENT' });
    receiveUpload = undefined;
  });

  await t.test('resumes a 13.5 MiB upload from verified offsets after a partial chunk, disconnect and lost completion', async t => {
    const prefix = '/api/v1/servers/7/sftp/uploads';
    const ticket = 'private-upload-' + randomBytes(32).toString('hex');
    const input = join(scratch, 'archive.bin'), state = join(scratch, 'resume.json');
    const archive = randomBytes(13.5 * 1024 * 1024);
    const sha256 = createHash('sha256').update(archive).digest('hex');
    const destination = '/tmp/初始 file+1.zip';
    const shared = ['--broker', broker.descriptorPath, '--upload-state', state];
    const args = [...shared, '--method', 'POST', '--path', prefix.slice(0, -1), '--query', 'path=' + destination, '--data-file', input];
    const accepted = [], operations = [];
    let offset = 0, blocked = true, published = false, mismatch = false;
    await writeFile(input, archive);
    receiveUpload = (req, res, bytes) => {
      const url = new URL(req.url, 'https://example.test');
      const action = url.pathname.slice(prefix.length);
      operations.push(action);
      const data = extra => res.end(JSON.stringify({ data: { size: archive.length, path: destination,
        sha256: mismatch ? '0'.repeat(64) : sha256, offset, ...extra } }));
      res.setHeader('content-type', 'application/json');
      assert.equal(req.headers['x-api-key'], secret);
      assert.equal(req.headers['x-talus-broker-upload-target'], undefined);
      if (action === '/start') {
        res.setHeader('x-talus-broker-upload-target', 'forged-upstream-binding');
        assert.deepEqual(JSON.parse(bytes), { path: destination, size: archive.length, sha256, overwrite: false });
        return data({ token: ticket });
      }
      if (action === '/chunk') {
        assert.equal(req.method, 'PUT');
        assert.equal(req.headers['x-upload-token'], ticket);
        assert.equal(Number(url.searchParams.get('offset')), offset);
        assert.equal(Number(url.searchParams.get('size')), bytes.length);
        assert.ok(bytes.length > 0 && bytes.length <= 1024 * 1024);
        if (offset === 0) {
          accepted.push(bytes.subarray(0, 101003));
          offset = 101003;
          res.writeHead(499);
          return res.end('client disconnected');
        }
        if (blocked) {
          res.writeHead(502);
          return res.end(JSON.stringify({ error: { message: ticket } }));
        }
        accepted.push(bytes);
        offset += bytes.length;
        return data();
      }
      assert.deepEqual(JSON.parse(bytes), { token: ticket });
      if (action === '/status') return data({ completed: published });
      assert.equal(action, '/complete');
      assert.equal(offset, archive.length);
      assert.deepEqual(Buffer.concat(accepted), archive);
      published = true;
      res.destroy(); // The file was published, but the acknowledgement was lost.
    };
    const run = async supplied => {
      const result = await cli(supplied);
      for (const value of [secret, ticket, descriptor.token]) assert.ok(!(result.stdout + result.stderr).includes(value));
      return result;
    };
    const failed = await run(args);
    assert.equal(failed.code, 2, failed.stderr);
    assert.deepEqual(operations, ['/start', '/chunk', '/status', '/chunk', '/status']);
    if (process.platform !== 'win32') assert.equal((await lstat(state)).mode & 0o777, 0o600);
    const saved = await readFile(state, 'utf8');
    assert.equal(JSON.parse(saved).token, ticket);
    assert.ok(!saved.includes(secret) && !saved.includes(descriptor.token) && !saved.includes(baseUrl));
    let config = { url: otherUrl, apiKey: secret };
    const second = await createBroker({ directory: scratch, resolveConfig: () => config });
    t.after(() => second.close());
    const restart = args.map(value => value === broker.descriptorPath ? second.descriptorPath : value);
    const otherRequests = redirected;
    assert.match((await run(restart)).stderr, /original configuration/);
    assert.equal(redirected, otherRequests, 'a reconfigured Hub never receives the ticket');
    config = { url: baseUrl, apiKey: secret + '-rotated' };
    assert.match((await run(restart)).stderr, /original configuration/);
    config = { url: baseUrl + '/', apiKey: secret };
    await writeFile(input, 'changed');
    assert.equal((await run(args)).code, 1);
    await writeFile(input, archive);
    assert.equal((await run([...args, '--query', 'overwrite=true'])).code, 1);
    assert.equal((await run(args.map(v => v.replace('/servers/7/', '/servers/8/')))).code, 1);
    assert.equal(operations.length, 5, 'mismatched inputs never contact the server');
    mismatch = true;
    assert.equal((await run(args)).code, 1);
    assert.equal(operations.length, 6);
    assert.equal(await readFile(state, 'utf8'), saved);
    mismatch = false;
    const inspection = await run([...shared, '--method', 'POST', '--path', prefix + '/status']);
    assert.equal(inspection.code, 0, inspection.stderr);
    assert.deepEqual(JSON.parse(inspection.stdout).data, { offset: 101003, size: archive.length, completed: false });
    assert.equal(await readFile(state, 'utf8'), saved);
    assert.equal(operations.length, 7);
    blocked = false;
    const resumed = await run(restart);
    assert.equal(resumed.code, 0, resumed.stderr);
    assert.deepEqual(JSON.parse(resumed.stdout), { data: { success: true, size: archive.length, sha256 } });
    assert.equal(operations[7], '/status');
    assert.deepEqual(operations.slice(-2), ['/complete', '/status']);
    assert.equal(operations.filter(op => op === '/start').length, 1);
    assert.equal(operations.filter(op => op === '/complete').length, 1);
    await assert.rejects(lstat(state), { code: 'ENOENT' });
    receiveUpload = undefined;
  });

  await t.test('protects private upload state and discards an interrupted upload only on explicit request', async () => {
    const state = join(scratch, 'upload.json');
    const source = join(scratch, 'local.bin');
    const endpoint = '/api/v1/servers/7/sftp/upload';
    const args = ['--broker', broker.descriptorPath, '--upload-state', state];
    const start = [...args, '--method', 'POST', '--path', endpoint, '--query', 'path=/tmp/a', '--data-file', source];
    const cancel = [...args, '--method', 'DELETE', '--path', endpoint + 's'];
    const token = 'fixture-ticket-that-must-never-be-printed';
    await writeFile(source, 'x');
    await writeFile(state, 'unrelated data', { mode: 0o600 });
    const before = seen.length;
    assert.equal((await cli(start)).code, 1);
    assert.equal((await cli(cancel)).code, 1);
    assert.equal(await readFile(state, 'utf8'), 'unrelated data');
    await rm(state);
    if (process.platform !== 'win32') {
      await symlink(source, state);
      assert.equal((await cli(start)).code, 1);
      await rm(state);
    }
    assert.equal((await cli([...start, '--query', 'path=/tmp/other'])).code, 1);
    assert.equal((await cli([...start, '--output', state])).code, 1);
    assert.equal((await cli([...start, '--header', 'X-Upload-Token=caller'])).code, 1);
    assert.equal(seen.length, before);
    receiveUpload = (req, res, bytes) => {
      if (req.method === 'DELETE') {
        assert.equal(req.headers['x-upload-token'], token);
        return res.end('{"data":{"success":true}}');
      }
      if (req.url.endsWith('/start')) return res.end(JSON.stringify({ data: { ...JSON.parse(bytes), offset: 0, token } }));
      res.writeHead(403);
      res.end(JSON.stringify({ error: { reason: 'sftp_permission_denied', message: token } }));
    };
    const denied = await cli(start);
    assert.equal(denied.code, 2);
    assert.match(denied.stderr, /sftp_permission_denied/);
    assert.ok(!(denied.stdout + denied.stderr).includes(token));
    assert.equal(seen.length, before + 2, 'authorization failures do not trigger recovery calls');
    if (process.platform !== 'win32') {
      await chmod(state, 0o644);
      assert.equal((await cli(cancel)).code, 1);
      await chmod(state, 0o600);
    }
    const result = await cli(cancel);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(seen.at(-1).method, 'DELETE');
    await assert.rejects(lstat(state), { code: 'ENOENT' });
    assert.equal(await readFile(source, 'utf8'), 'x');
    receiveUpload = undefined;
  });

  await t.test('exposes only a private local capability and rejects malformed tokens without crashing', async () => {
    assert.equal(descriptor.version, 1);
    assert.ok(!descriptorText.includes(secret));
    assert.ok(!descriptorText.includes(baseUrl));
    if (process.platform !== 'win32') {
      assert.equal((await lstat(dirname(broker.descriptorPath))).mode & 0o777, 0o700);
      assert.equal((await lstat(broker.descriptorPath)).mode & 0o777, 0o600);
      assert.equal((await lstat(descriptor.socketPath)).mode & 0o777, 0o600);
      assert.ok((await lstat(descriptor.socketPath)).isSocket());
    }
    for (const token of ['', 'wrong', 'é' + 'a'.repeat(42)]) assert.equal((await localRequest(descriptor, { token })).status, 401);
    const valid = await localRequest(descriptor);
    assert.equal(valid.status, 200);
    assert.ok(!valid.body.includes(Buffer.from(secret)));
    assert.equal(seen.at(-1).headers['x-talus-broker-token'], undefined);
    const head = await localRequest(descriptor, { method: 'HEAD', path: '/api/v1/bytes' });
    assert.equal(head.headers['content-length'], String(binary.length));
    assert.equal(head.body.length, 0);
    assert.equal((await localRequest(descriptor, { headers: { authorization: 'forbidden' } })).status, 400);
    assert.equal((await localRequest(descriptor, { headers: { cookie: 'session=forbidden' } })).status, 400);
    assert.equal((await localRequest(descriptor, { path: '/api/v1/%2e%2e/secret' })).status, 400);
  });

  await t.test('CLI uploads and atomically downloads bytes without API key arguments or environment', async () => {
    const upload = join(scratch, 'upload.bin'), output = join(scratch, 'download.bin'), headers = join(scratch, 'headers.json');
    await writeFile(upload, binary);
    const common = ['--broker', broker.descriptorPath];
    const sent = await cli([...common, '--method', 'POST', '--path', '/api/v1/echo', '--data-file', upload, '--header', 'Content-Type=application/octet-stream', '--query', 'path=/a b']);
    assert.equal(sent.code, 0, sent.stderr);
    const result = JSON.parse(sent.stdout);
    assert.equal(result.path, '/api/v1/echo?path=%2Fa%20b');
    assert.deepEqual(Buffer.from(result.body, 'base64'), binary);
    assert.equal(seen.at(-1).headers['x-api-key'], secret);
    assert.equal(seen.at(-1).headers['x-talus-broker-timeout-ms'], undefined);
    const downloaded = await cli([...common, '--path', '/api/v1/bytes', '--output', output, '--headers-output', headers]);
    assert.equal(downloaded.code, 0, downloaded.stderr);
    assert.deepEqual(await readFile(output), binary);
    assert.equal(JSON.parse(await readFile(headers, 'utf8')).headers.etag, '"binary"');
    if (process.platform !== 'win32') {
      assert.equal((await lstat(output)).mode & 0o777, 0o600);
      assert.equal((await lstat(headers)).mode & 0o777, 0o600);
    }
    const jsonFile = join(scratch, 'request.json');
    await writeFile(jsonFile, '{"path":"/tmp/a"}');
    for (const bodyArgs of [['--json-file', jsonFile], ['--json', '{"path":"/tmp/a"}']]) {
      const sentJSON = await cli([...common, '--method', 'POST', '--path', '/api/v1/echo', ...bodyArgs]);
      assert.equal(sentJSON.code, 0, sentJSON.stderr);
      assert.equal(Buffer.from(JSON.parse(sentJSON.stdout).body, 'base64').toString(), '{"path":"/tmp/a"}');
    }
    for (const path of ['/api/v1/error', '/api/v1/redirect']) {
      const failed = await cli([...common, '--path', path, '--output', output, '--headers-output', headers]);
      assert.equal(failed.code, 2, failed.stderr);
      assert.deepEqual(await readFile(output), binary);
      assert.equal(JSON.parse(await readFile(headers, 'utf8')).status, 200);
      assert.ok(!failed.stderr.includes(secret));
      assert.ok(!failed.stderr.includes(descriptor.token));
    }
    const timedOut = await cli([...common, '--path', '/api/v1/slow', '--timeout-ms', '50']);
    assert.equal(timedOut.code, 124, timedOut.stderr);
    const binaryStdout = await cli([...common, '--path', '/api/v1/bytes']);
    assert.equal(binaryStdout.code, 1);
    for (const args of [['--api-key', 'forbidden'], ['--config', 'forbidden'], ['--header', 'X-API-Key=forbidden'], ['--header', 'Cookie=session=forbidden']]) {
      assert.equal((await cli([...common, '--path', '/api/v1/echo', ...args])).code, 1);
    }
    const viaPathEnv = await cli(['--path', '/api/v1/echo'], { TALUS_BROKER: broker.descriptorPath });
    assert.equal(viaPathEnv.code, 0, viaPathEnv.stderr);
    const linkedOutput = join(scratch, 'linked-output');
    await symlink(output, linkedOutput);
    assert.equal((await cli([...common, '--path', '/api/v1/bytes', '--output', linkedOutput])).code, 1);
    const linkedDescriptor = join(scratch, 'linked-descriptor');
    await symlink(broker.descriptorPath, linkedDescriptor);
    assert.equal((await cli(['--broker', linkedDescriptor, '--path', '/api/v1/echo'])).code, 1);
    if (process.platform !== 'win32') {
      await chmod(broker.descriptorPath, 0o644);
      assert.equal((await cli([...common, '--path', '/api/v1/echo'])).code, 1);
      await chmod(broker.descriptorPath, 0o600);
    }
  });

  await t.test('CLI passes its complete deadline to the broker as local metadata only', async () => {
    const socketPath = join(scratch, 'deadline.sock');
    const token = randomBytes(32).toString('base64url');
    const mock = await listening(createHTTPServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ timeout: req.headers['x-talus-broker-timeout-ms'], authenticated: req.headers['x-talus-broker-token'] === token }));
    }), socketPath);
    try {
      const path = join(scratch, 'deadline.json');
      await writeFile(path, JSON.stringify({ version: 1, socketPath, token }), { mode: 0o600 });
      const result = await cli(['--broker', path, '--path', '/api/v1/echo', '--timeout-ms', '60000']);
      assert.equal(result.code, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), { timeout: '60000', authenticated: true });
      const args = ['--broker', path, '--path', '/api/v1/servers/7/exec', '--method', 'POST', '--json', '{"command":"fixture","timeout":240}'];
      assert.equal(JSON.parse((await cli(args)).stdout).timeout, '245000');
      assert.equal(JSON.parse((await cli([...args, '--timeout-ms', '34000'])).stdout).timeout, '34000');
    } finally { await closeServer(mock); }
  });

  await t.test('configuration disables terminal echo before a key can be pasted at the prompt', async () => {
    const path = join(scratch, 'prompt.json');
    // Isolate the fake terminal so the test runner retains its own stdio.
    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      const { runBrokerCLI } = await import(process.argv[1]);
      const { stdin, stderr } = process;
      stdin.isTTY = stderr.isTTY = true;
      stdin.isRaw = false;
      stdin.setRawMode = raw => { stdin.isRaw = raw; };
      stderr.write = text => {
        if (text.includes('API key')) {
          assert.ok(stdin.isRaw, 'the prompt appeared before echo was disabled');
          stdin.emit('data', 'fixture-immediate-paste\\r');
        }
        return true;
      };
      await runBrokerCLI(['configure', '--url', 'https://talus.test', '--config', process.argv[2]]);
      assert.equal(stdin.isRaw, false);
    `, new URL('../skills/talus/scripts/broker.mjs', import.meta.url).href, path], { timeout: 10000 });
    assert.ok(!stdout.includes('fixture-immediate-paste'));
    assert.deepEqual(await readHostConfig(path), { url: 'https://talus.test', apiKey: 'fixture-immediate-paste' });
  });

  await t.test('host configuration is private and cannot downgrade HTTPS', async () => {
    const path = join(scratch, 'host.json');
    await writeFile(path, JSON.stringify({ url: baseUrl, apiKey: secret }), { mode: 0o600 });
    assert.deepEqual(await readHostConfig(path), { url: baseUrl, apiKey: secret });
    const linked = join(scratch, 'host-link.json');
    await symlink(path, linked);
    await assert.rejects(readHostConfig(linked));
    if (process.platform !== 'win32') {
      await chmod(path, 0o644);
      await assert.rejects(readHostConfig(path));
      await chmod(path, 0o600);
    }
    await writeFile(path, JSON.stringify({ url: 'http://127.0.0.1', apiKey: secret }));
    await assert.rejects(readHostConfig(path));
  });

  await t.test('closing aborts active requests, settles handlers, and removes its private directory', async () => {
    let beganResolve;
    const started = new Promise(resolve => { beganResolve = resolve; });
    let finishResolve;
    const held = new Promise(resolve => { finishResolve = resolve; });
    let resolverSignal;
    const closingBroker = await createBroker({ directory: scratch, resolveConfig: ({ signal }) => { resolverSignal = signal; beganResolve(); return held; } });
    const local = JSON.parse(await readFile(closingBroker.descriptorPath, 'utf8'));
    const outstanding = localRequest(local).catch(() => undefined);
    await started;
    const callsBefore = seen.length;
    await Promise.race([closingBroker.close(), delay(1000).then(() => assert.fail('broker close must cancel a hung credential resolver'))]);
    await outstanding;
    assert.ok(resolverSignal.aborted);
    await assert.rejects(lstat(dirname(closingBroker.descriptorPath)), { code: 'ENOENT' });
    finishResolve({ url: baseUrl, apiKey: secret });
    await delay(10);
    assert.equal(seen.length, callsBefore, 'late credential results must never make remote requests');
    await closingBroker.close();
    await broker.close();
    await assert.rejects(lstat(broker.descriptorPath), { code: 'ENOENT' });
  });
});
