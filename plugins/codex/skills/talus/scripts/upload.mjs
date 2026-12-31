// A resumable upload uses only the existing files:write endpoints. The Hub
// owns offsets and publication. Never replay a write based on a local counter.
import { createHash } from 'node:crypto';
import { lstat, open, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ClientError, collect, exchange } from './ipc.mjs';

const CHUNK_BYTES = 512 * 1024;
const STATE_BYTES = 64 * 1024;
const UPLOAD_TARGET = 'x-talus-broker-upload-target';

function validTarget(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function uploadTarget(options, path, headers) {
  const match = /^\/api\/v1\/servers\/([1-9]\d*)\/sftp\/(upload|uploads|uploads\/status)(?:\?(.*))?$/.exec(path);
  const cancel = options.method === 'DELETE';
  const inspect = match?.[2] === 'uploads/status';
  const query = new URLSearchParams(match?.[3]);
  const overwrite = query.get('overwrite') ?? 'false';
  const remote = query.get('path');
  const valid = cancel || inspect
    ? (cancel ? match?.[2] === 'uploads' : options.method === 'POST') && !query.size && options.dataFile === undefined
    : options.method === 'POST' && match?.[2] === 'upload' && options.dataFile && remote &&
      query.getAll('path').length === 1 && query.getAll('overwrite').length <= 1 &&
      [...query.keys()].every(key => key === 'path' || key === 'overwrite') &&
      ['true', 'false'].includes(overwrite);
  if (!valid || !options.uploadState || options.output || options.headersOutput || options.checkExit ||
      options.json !== undefined || options.jsonFile !== undefined ||
      Object.keys(headers).some(key => key !== 'content-type' || headers[key] !== 'application/octet-stream')) {
    throw new ClientError('Use --upload-state FILE with an SFTP upload, status check or discard. See --help.');
  }
  return { server: match[1], remote, overwrite: overwrite === 'true', cancel, inspect };
}

function validToken(token) {
  return typeof token === 'string' && /^[\x21-\x7e]{1,16384}$/.test(token);
}

async function readState(filename, regularFile) {
  try {
    const bytes = await regularFile(filename, { privateFile: true, maxBytes: STATE_BYTES });
    const state = JSON.parse(bytes.toString('utf8'));
    if (state?.version === 1 && validTarget(state.target) && validToken(state.token) && typeof state.path === 'string' &&
        typeof state.remote === 'string' && typeof state.overwrite === 'boolean' &&
        Number.isSafeInteger(state.size) && state.size >= 0 && typeof state.sha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(state.sha256)) return state;
  } catch (error) {
    if (error.code === 'ENOENT') return;
    if (error instanceof ClientError) throw error;
  }
  throw new ClientError('Invalid private upload state. Leave the file intact and verify its origin.');
}

function verify(data, source, path) {
  if (!data || typeof data.path !== 'string' || !data.path || (path !== undefined && data.path !== path) ||
      data.size !== source.size || data.sha256 !== source.sha256 ||
      !Number.isSafeInteger(data.offset) || data.offset < 0 || data.offset > source.size ||
      (data.completed !== undefined && typeof data.completed !== 'boolean') ||
      (data.completed && data.offset !== source.size)) {
    throw new ClientError('Invalid or mismatched upload status. No further bytes were sent.');
  }
  return data;
}

function uncertain(error) {
  return error instanceof ClientError && error.exitCode !== 130 &&
    (error.status === undefined || [408, 409, 429, 499, 500, 502, 503, 504].includes(error.status));
}

export async function upload(options, path, headers, local, signal, regularFile) {
  const { server, remote, overwrite, cancel, inspect } = uploadTarget(options, path, headers);
  const root = '/api/v1/servers/' + server + '/sftp/uploads';
  const filename = resolve(options.uploadState);
  let state = await readState(filename, regularFile);
  if (state && state.server !== server) throw new ClientError('The upload state belongs to a different server.');
  let target = state?.target;

  async function call(suffix, method, body, headers) {
    const request = { local, signal, privateResponse: true, method, path: root + suffix, body,
      headers: { ...headers, [UPLOAD_TARGET]: suffix === '/start' ? 'start' : target },
      timeoutMs: options.timeoutMs ?? 120_000 };
    return exchange(request, async response => {
      if (suffix === '/start') {
        target = response.headers[UPLOAD_TARGET];
        if (!validTarget(target)) throw new ClientError('A current Talus broker is required for resumable uploads.');
      }
      const bytes = await collect(response, STATE_BYTES);
      try { return JSON.parse(bytes.toString('utf8')).data; }
      catch { throw new ClientError('The Hub returned an invalid upload response.'); }
    });
  }
  const post = (suffix, data) => call(suffix, 'POST', Buffer.from(JSON.stringify(data)), { 'content-type': 'application/json' });
  const finish = async data => {
    // Never remove another transfer's checkpoint.
    if ((await readState(filename, regularFile))?.token !== state.token) {
      throw new ClientError('The Hub confirmed the operation but the local upload state changed. Check the destination.');
    }
    await rm(filename);
    process.stdout.write(JSON.stringify({ data }) + '\n');
  };
  if (inspect || cancel) {
    if (!state) throw new ClientError('There is no local upload state for this operation.');
    if (inspect) {
      const { offset, size, completed = false } = verify(await post('/status', { token: state.token }), state, state.path);
      process.stdout.write(JSON.stringify({ data: { offset, size, completed } }) + '\n');
      return;
    }
    const result = await call('', 'DELETE', undefined, { 'x-upload-token': state.token });
    if (result?.success !== true) throw new ClientError('Upload discard was not confirmed.');
    return finish({ success: true });
  }

  // Snapshot once, using the same 64 MiB and regular-file checks as raw uploads.
  const bytes = await regularFile(options.dataFile);
  const source = { path: remote, overwrite, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  if (state && (state.remote !== remote || state.overwrite !== overwrite ||
      state.size !== source.size || state.sha256 !== source.sha256)) {
    throw new ClientError('The source, destination or overwrite choice changed. The original upload state is preserved.');
  }
  const status = async () => verify(await post('/status', { token: state.token }), source, state.path);
  let confirmed;
  if (state) {
    confirmed = await status();
  } else {
    // Reserve a new path before contacting the Hub. An existing state or any
    // unrelated file must never be replaced, including by a concurrent start.
    const handle = await open(filename, 'wx', 0o600);
    try {
      confirmed = verify(await post('/start', source), source);
      if (!validToken(confirmed.token) || confirmed.offset !== 0 || confirmed.completed) {
        throw new ClientError('The Hub did not confirm a new upload.');
      }
      const checkpoint = { version: 1, target, server, remote, overwrite, size: source.size, sha256: source.sha256,
        path: confirmed.path, token: confirmed.token };
      const serialized = JSON.stringify(checkpoint) + '\n';
      if (Buffer.byteLength(serialized) > STATE_BYTES) throw new ClientError('Upload state exceeds the private file limit.');
      await handle.writeFile(serialized);
      await handle.sync();
      state = checkpoint;
    } finally {
      const created = await handle.stat();
      await handle.close();
      if (!state) {
        const current = await lstat(filename).catch(() => null);
        if (current?.ino === created.ino && current.dev === created.dev && current.size === 0) await rm(filename);
      }
    }
  }

  let recoveries = 0;
  while (!confirmed.completed && confirmed.offset < source.size) {
    const offset = confirmed.offset;
    const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
    const suffix = '/chunk?offset=' + offset + '&size=' + chunk.length;
    try {
      confirmed = verify(await call(suffix, 'PUT', chunk, {
        'content-type': 'application/octet-stream', 'x-upload-token': state.token,
      }), source, state.path);
      if (confirmed.completed || confirmed.offset !== offset + chunk.length) throw new ClientError('Unconfirmed upload offset.');
      recoveries = 0;
    } catch (error) {
      // A peer that accepts only a few bytes per failed request must not keep
      // this invocation running indefinitely. The ticket remains resumable.
      if (!uncertain(error) || ++recoveries > 3) throw error;
      confirmed = await status();
      if (confirmed.offset <= offset || confirmed.offset > offset + chunk.length) throw error;
    }
    process.stderr.write('talus: upload confirmed ' + confirmed.offset + '/' + source.size + ' bytes\n');
  }
  if (!confirmed.completed) {
    try {
      const result = await post('/complete', { token: state.token });
      if (result?.success !== true) throw new ClientError('Upload completion was not confirmed.');
    } catch (error) {
      if (!uncertain(error) || !(await status()).completed) throw error;
    }
  }
  return finish({ success: true, size: source.size, sha256: source.sha256 });
}
