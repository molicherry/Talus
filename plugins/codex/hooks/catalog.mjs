// Codex starts a new process for each trusted hook. Keep bounded freshness
// markers in PLUGIN_DATA, never resource names, prompts or configuration.
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { readHostConfig } from '../skills/talus/scripts/broker.mjs';
import { CATALOG_TTL_MS, loadCatalog } from '../skills/talus/scripts/catalog.mjs';

const configFile = join(homedir(), '.config', 'talus', 'codex.json');
const data = process.env.PLUGIN_DATA;
const directory = data && isAbsolute(data) ? join(data, 'talus-directory-v1') : null;
const MAX_SESSIONS = 32;
const forget = 'The previous Talus directory is no longer current. Discard its names and IDs. Use talus_request to look up permitted resources when needed.';

async function readEvent() {
  let size = 0;
  const parts = [];
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 1024 * 1024) return {};
    parts.push(chunk);
  }
  // Extract routing fields only. Never use the prompt, transcript or cwd.
  const { hook_event_name: event, session_id: session } = JSON.parse(Buffer.concat(parts).toString());
  return { event, session };
}

async function readMarker(path) {
  if (!path) return;
  let file;
  try {
    if (!(await lstat(directory)).isDirectory()) return;
    file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 1024) return;
    const { revision, content, until } = JSON.parse(await file.readFile('utf8'));
    const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
    if (digest(revision) && (content === null || digest(content)) && Number.isSafeInteger(until)) {
      return { revision, content, until };
    }
  } catch { /* First run or a damaged marker. */ }
  finally { await file?.close(); }
}

// Independent processes can start sessions concurrently. Replace only this
// session's marker, never write back a snapshot of other sessions' state.
async function saveMarker(path, marker) {
  if (!path) return;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (!(await lstat(directory)).isDirectory()) return;
  const temp = path + '.' + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(marker), { flag: 'wx', mode: 0o600 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
  const names = (await readdir(directory)).filter(name => /^[a-f0-9]{64}\.json$/.test(name));
  if (names.length <= MAX_SESSIONS) return;
  const files = await Promise.all(names.map(async name => {
    const file = join(directory, name);
    const info = await lstat(file).catch(() => null);
    return info?.isFile() ? { file, modified: info.mtimeMs } : null;
  }));
  const oldest = files.filter(Boolean).sort((a, b) => b.modified - a.modified).slice(MAX_SESSIONS);
  await Promise.all(oldest.map(({ file }) => rm(file, { force: true })));
}

function output(hookEventName, additionalContext) {
  if (additionalContext) process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName, additionalContext },
  }) + '\n');
}

async function run() {
  const { event, session } = await readEvent();
  const start = event === 'SessionStart';
  if (!start && event !== 'UserPromptSubmit') return;
  if (typeof session !== 'string' || !session || session.length > 256) return;
  if (!start && !directory) return;

  const id = createHash('sha256').update(session).digest('hex');
  const path = directory && join(directory, id + '.json');
  const previous = await readMarker(path);
  async function withdraw() {
    if (previous?.content) output(event, forget);
    if (previous) await rm(path, { force: true });
  }
  const getConfig = () => readHostConfig(configFile).catch(() => null);
  const config = await getConfig();
  if (!config) return withdraw();

  // A URL change or key rotation invalidates the marker even inside the TTL.
  // Only locally computed text can enter the model, never file contents.
  const tag = value => createHmac('sha256', config.apiKey).update(JSON.stringify([id, config.url, value])).digest('hex');
  const revision = tag(null);
  const now = Date.now();
  if (!start && previous?.revision === revision && previous.until > now && previous.until <= now + CATALOG_TTL_MS) return;

  const { text, ttl } = await loadCatalog(config);
  const latest = await getConfig();
  if (!latest || latest.url !== config.url || latest.apiKey !== config.apiKey) return withdraw();
  const content = text ? tag(text) : null;
  if (text && (start || content !== previous?.content)) output(event, text);
  else if (!text && previous?.content) output(event, forget);
  await saveMarker(path, { revision, content, until: now + ttl });
}

// No error details in hook output. Missing setup, a disabled store or an
// unavailable Talus instance must leave normal Codex sessions usable.
await run().catch(() => {});
