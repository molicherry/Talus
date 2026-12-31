// A local, tools-only MCP server. Codex copies the plugin without installing npm packages.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from './.codex-plugin/plugin.json' with { type: 'json' };
import { createBroker, readHostConfig, runBrokerCLI } from './skills/talus/scripts/broker.mjs';
import { requestText, TalusRequestError } from './skills/talus/scripts/private-client.mjs';

const configPath = join(homedir(), '.config', 'talus', 'codex.json');
const helper = fileURLToPath(new URL('./skills/talus/scripts/request.mjs', import.meta.url));
const serverInfo = { name: manifest.name, version: manifest.version };
const capabilities = { tools: {} };
const modernVersion = '2026-07-28';
const legacyVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const tools = [
  {
    name: 'talus_request',
    description: 'Call the configured Talus HTTPS API. Read the talus skill for scopes and confirmation rules. Returns status, filtered headers and a text body. Check exec.outcome, exit_code and truncation even on HTTP 200. Inspect remote state before retrying uncertain commands. Use talus_transfer_setup for files and large results.',
    inputSchema: {
      type: 'object', required: ['path'], additionalProperties: false,
      properties: {
        path: { type: 'string', pattern: '^/api/v1/', description: 'Relative Talus API path, optionally with query parameters.' },
        method: { type: 'string', enum: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], default: 'GET' },
        json: { description: 'Optional JSON request body. Never supply authentication credentials.' },
        headers: { type: 'object', additionalProperties: { type: 'string' }, description: 'Business headers only.' },
        timeout_ms: { type: 'integer', minimum: 1, maximum: 300000, description: 'Transport deadline in ms. Default 30000 with extra time for the Exec timeout and cleanup.' },
      },
    },
  },
  {
    name: 'talus_transfer_setup',
    description: 'Start the local file-transfer broker if needed. Returns TALUS_REQUEST and TALUS_BROKER paths for the bundled Node helper. Use --upload-state for resumable SFTP uploads. Keep the descriptor and upload state private. Use only on the same machine.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const failure = text => ({ isError: true, content: [{ type: 'text', text }] });
const success = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });
const active = new Map();
let broker;

async function callTool(tool, args, signal) {
  const properties = tool.inputSchema.properties;
  if (!isObject(args) || Object.keys(args).some(key => !Object.hasOwn(properties, key))) {
    return failure('Supply only the documented tool arguments.');
  }
  if (tool.name === 'talus_request') {
    if (typeof args.path !== 'string' || !args.path.startsWith('/api/v1/')) return failure('Use a relative /api/v1/ path.');
    if (args.method !== undefined && !properties.method.enum.includes(args.method)) return failure('Unsupported HTTP method.');
    if (args.headers !== undefined && !isObject(args.headers)) return failure('Supply a map of business headers.');
    if (args.timeout_ms !== undefined && (!Number.isSafeInteger(args.timeout_ms) || args.timeout_ms < 1 || args.timeout_ms > 300000)) {
      return failure('Use an integer timeout between 1 and 300000 milliseconds.');
    }
  }

  // Authentication and the destination always come from the same private file.
  // Keep the request surface independent of local paths, flags and environment keys.
  const config = await readHostConfig(configPath).catch(() => null);
  if (!config) return failure('Configure the Talus HTTPS URL and key in a trusted host terminal using the plugin README. Never paste the key in chat.');
  signal.throwIfAborted();
  if (tool.name === 'talus_transfer_setup') {
    broker ??= createBroker({ resolveConfig: () => readHostConfig(configPath) })
      .catch(error => { broker = undefined; throw error; });
    const { descriptorPath } = await broker;
    return success({ TALUS_REQUEST: helper, TALUS_BROKER: descriptorPath });
  }
  return success(await requestText({
    baseUrl: config.url, apiKey: config.apiKey, method: args.method, path: args.path,
    json: args.json, headers: args.headers, timeoutMs: args.timeout_ms, signal,
  }));
}

function send(id, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...message }) + '\n');
}
function error(id, code, message, data) {
  send(id, { error: { code, message, data } });
}

async function dispatch(message) {
  if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return error(null, -32600, 'Invalid request');
  }
  const { id, method, params = {} } = message;
  if (id === undefined) {
    if (method === 'notifications/cancelled') active.get(params?.requestId)?.abort();
    return;
  }
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return error(null, -32600, 'Invalid request id');
  if (!isObject(params)) return error(id, -32602, 'Expected named parameters');

  // Current clients probe server/discover. Older Codex versions use initialize.
  const requested = params._meta?.['io.modelcontextprotocol/protocolVersion'];
  if (requested !== undefined && requested !== modernVersion) {
    return error(id, -32022, 'Unsupported protocol version', { supported: [modernVersion], requested });
  }
  const reply = result => send(id, { result: requested ? { resultType: 'complete', ...result } : result });
  switch (method) {
    case 'server/discover':
      return reply({ resultType: 'complete', supportedVersions: [modernVersion], capabilities, ttlMs: 300000, cacheScope: 'public',
        _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } });
    case 'initialize':
      return reply({ protocolVersion: legacyVersions.includes(params.protocolVersion) ? params.protocolVersion : legacyVersions[0],
        serverInfo, capabilities });
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools, ...(requested ? { ttlMs: 300000, cacheScope: 'public' } : {}) });
    case 'tools/call': {
      const tool = tools.find(entry => entry.name === params.name);
      if (!tool) return error(id, -32602, 'Unknown tool');
      if (active.has(id)) return error(id, -32600, 'Request id already in use');
      if (active.size >= 8) return reply(failure('Too many active Talus requests. Wait for another request to finish.'));
      const controller = new AbortController();
      active.set(id, controller);
      try {
        const result = await callTool(tool, params.arguments ?? {}, controller.signal);
        if (!controller.signal.aborted) reply(result);
      } catch (cause) {
        if (!controller.signal.aborted) reply(failure(cause instanceof TalusRequestError
          ? cause.message : 'Talus request failed. Check the local host configuration and connectivity.'));
      } finally {
        active.delete(id);
      }
      return;
    }
    default: return error(id, -32601, 'Method not found');
  }
}

// Bound the newline-delimited input before JSON decoding, including unterminated
// messages. Keep reading while a tool runs so cancellation can interrupt it.
async function serve() {
  const limit = 2 * 1024 * 1024;
  let size = 0, parts = [];
  let stopping = false;
  const stop = () => {
    stopping = true;
    process.stdin.destroy();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.stdout.on('error', stop);
  try {
    for await (const chunk of process.stdin) {
      let start = 0;
      while (start < chunk.length) {
        const end = chunk.indexOf(10, start);
        const part = chunk.subarray(start, end === -1 ? chunk.length : end);
        size += part.length;
        if (size <= limit) parts.push(part);
        if (end === -1) break;
        if (size > limit) error(null, -32600, 'MCP message exceeds 2 MiB. Use talus_transfer_setup for larger requests.');
        else if (size) {
          let message;
          try { message = JSON.parse(Buffer.concat(parts, size).toString('utf8')); }
          catch { error(null, -32700, 'Parse error'); }
          if (message !== undefined) void dispatch(message);
        }
        start = end + 1;
        parts = [];
        size = 0;
      }
    }
  } catch (cause) {
    // Destroying stdin on a normal host shutdown interrupts the async iterator.
    if (!stopping) throw cause;
  } finally {
    for (const controller of active.values()) controller.abort();
    if (broker) await (await broker).close();
  }
}

try {
  if (process.argv.length === 2) await serve();
  else if (process.argv.length === 4 && process.argv[2] === 'configure') {
    await runBrokerCLI(['configure', '--config', configPath, '--url', process.argv[3]]);
  } else throw new Error('Invalid command');
} catch {
  process.stderr.write('Talus host stopped. For setup use a trusted terminal: node server.mjs configure https://talus.example.com\n');
  process.exitCode = 1;
}
