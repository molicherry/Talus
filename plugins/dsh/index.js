import { fileURLToPath } from 'node:url';
import * as skillFilesystem from '@deepseek-ai/dsh-skill-filesystem';
import { defineTool } from '@deepseek-ai/dsh-tools';
import z from '@deepseek-ai/schemastery';
import { credentialReference } from './credentials.mjs';
import { registerDirectory } from './context.mjs';
import { createBroker } from './skills/talus/scripts/broker.mjs';
import { requestText, validateBaseUrl } from './skills/talus/scripts/private-client.mjs';
import { requestTimeout } from './skills/talus/scripts/exec.mjs';

export { credentialReference } from './credentials.mjs';
export const name = 'talus';
export const inject = ['skills', 'shellEnv', 'credentials', 'settings', 'tools', 'systemPrompt'];

// credentials-local also resolves process and dotenv entries after a key is
// cleared. Those are not keys saved for this plugin. Match the browser view.
const fromEnvironment = source => ['env', 'project-env', 'user-env'].includes(source);

export const Config = z.object({
  resourceContext: z.boolean().default(true)
    .description('Include permitted Talus resource names and IDs in model context.').volatile(),
  // Legacy HTTP destinations remain editable; the UI and requests require HTTPS.
  url: z.string().pattern(/^(?!.*\/api\/v1\/*$)(?:https?:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?)?$/i).default('')
    .description('Talus HTTPS base URL, without /api/v1.').volatile(),
  apiKey: z.string().pattern(/^[^\r\n]*$/).role('secret')
    .description('Legacy field; re-enter the key in Plugins → Talus to use the credential service.').volatile(),
});

function credentialAbort(signal) {
  return new Error(signal.reason?.name === 'TimeoutError'
    ? 'The Talus credential lookup timed out. No request was sent.'
    : 'The Talus credential lookup was cancelled. No request was sent.');
}

function untilAborted(operation, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => {
      signal.removeEventListener('abort', cancel);
      reject(credentialAbort(signal));
    };
    Promise.resolve(operation).then(value => {
      signal.removeEventListener('abort', cancel); resolve(value);
    }, error => {
      signal.removeEventListener('abort', cancel); reject(error);
    });
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
}

export async function apply(ctx, config) {
  const lifetime = new AbortController();
  const ns = ctx.fiber.entry?.options.id ?? 'talus';
  let clearing = Promise.resolve();

  // Never copy an old key: native references have no compare-and-set, so copying
  // could overwrite a concurrent UI save. Erase it only after native setup.
  async function clearLegacy(url) {
    // Serialize cleanup attempts so a second address gets its own attempt after
    // a stale first write finishes. Each attempt rechecks the captured address:
    // the credential lookup and a previous cleanup may both have awaited.
    const next = clearing.then(async () => {
      const legacy = config.apiKey?.get();
      if (!legacy || config.url.get().trim() !== url) return;
      const view = ctx.settings.describe().find(row => row.ns === ns);
      if (!view || view.value?.apiKey !== legacy) return;
      const op = view.base?.apiKey
        ? { op: 'set', path: ['apiKey'], value: '' }
        : { op: 'unset', path: ['apiKey'] };
      try { await ctx.settings.mutate(ns, [op], view.revision); }
      catch { /* A stale revision or read-only profile must preserve newer edits. */ }
    });
    clearing = next.catch(() => {});
    return next;
  }

  async function resolveConfig({ signal = lifetime.signal } = {}) {
    if (signal.aborted) throw credentialAbort(signal);
    const rawUrl = config.url.get().trim();
    if (!rawUrl) throw new Error('Configure the Talus HTTPS URL and API key in Plugins → Talus.');
    const url = validateBaseUrl(rawUrl).toString().replace(/\/+$/, '');
    let hit;
    try { hit = await untilAborted(ctx.credentials.resolve(credentialReference(url)), signal); }
    catch {
      if (signal.aborted) throw credentialAbort(signal);
      throw new Error('The Talus credential store could not be read. Check the host credential configuration.');
    }
    if (signal.aborted) throw credentialAbort(signal);
    if (!hit?.value || fromEnvironment(hit.source)) throw new Error('Enter the API key for this Talus address in Plugins → Talus. Legacy configuration and environment keys are no longer used.');
    return { url, apiKey: hit.value };
  }

  const broker = await createBroker({ resolveConfig });
  ctx.effect(() => () => broker.close());
  ctx.shellEnv.register({
    name: 'talus',
    variables: {
      DSH_TALUS_BROKER: { description: 'Talus local broker descriptor path; contains no API key.' },
      DSH_TALUS_HELPER: { description: 'Bundled Talus request helper using host-managed authentication.' },
    },
    resolve: () => ({
      DSH_TALUS_BROKER: broker.descriptorPath,
      DSH_TALUS_HELPER: fileURLToPath(new URL('./skills/talus/scripts/request.mjs', import.meta.url)),
    }),
  });

  const requestTool = defineTool({
    name: 'talus_request',
    // The configured HTTPS destination is independent of DSH's selected shell host.
    host: 'independent',
    description: 'Call a relative Talus /api/v1 path over HTTPS using host-held credentials. For SSH check exec.outcome, exit_code and truncation even on HTTP 200. Inspect remote state before retrying uncertain commands. Use the bundled helper for files, resumable uploads and large results. Talus permissions and confirmation rules apply.',
    parameters: {
      path: { type: 'string', required: true, description: 'Relative /api/v1/... path, optionally including a query string.' },
      method: { type: 'string', enum: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] },
      json: { type: 'json', description: 'Optional JSON body; never put authentication credentials here.' },
      headers: { type: 'object', additionalProperties: true, description: 'Optional string headers, such as Range or X-Upload-Token. Authentication, host, and transport headers are reserved.' },
      timeout_ms: { type: 'integer', description: 'Transport deadline in ms, maximum 300000. Default 30000 with extra time for the Exec timeout and cleanup.' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          status: { type: 'integer', required: true },
          exec: { type: 'object', additionalProperties: true },
          headers: { type: 'object', additionalProperties: true, required: true },
          body: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const timeoutMs = requestTimeout(args.method, args.path, args.json, args.timeout_ms);
      if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000) {
        throw new Error('The request timeout must be between 1 and 300000 milliseconds.');
      }
      const deadline = AbortSignal.timeout(timeoutMs);
      const signal = AbortSignal.any([lifetime.signal, deadline, ...(exec.signal ? [exec.signal] : [])]);
      const connection = await resolveConfig({ signal });
      const response = await requestText({
        baseUrl: connection.url, apiKey: connection.apiKey,
        path: args.path, method: args.method, headers: args.headers, json: args.json,
        timeoutMs, signal,
      });
      if (response.status === 401 || response.status === 403 ||
        (response.status < 300 && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(args.method) &&
         /^\/api\/v1\/(servers|services)(?:\/\d+)?\/?(?:\?|$)/.test(args.path))) invalidateDirectory();
      return response;
    },
  });
  ctx.tools.register(requestTool);
  const invalidateDirectory = registerDirectory(ctx, config, requestTool, resolveConfig);

  ctx.plugin(skillFilesystem, {
    providerName: 'talus', includeDefaultRoots: false,
    bundledSkillDir: fileURLToPath(new URL('./skills/', import.meta.url)), watch: false,
  });
  ctx.effect(() => () => lifetime.abort());
  ctx.effect(() => ctx.settings.configure({ auto: false }, ctx.fiber));

  // Settings can describe this plugin only after activation. Native credential
  // saves and live settings changes also trigger obsolete field cleanup.
  const cleanIfConfigured = async () => {
    try {
      const rawUrl = config.url.get().trim();
      if (!rawUrl || !config.apiKey?.get()) return;
      const view = await ctx.credentials.describe(credentialReference(rawUrl));
      if (view.configured && !fromEnvironment(view.source)) await clearLegacy(rawUrl);
    } catch { /* Invalid legacy URLs remain editable; no request is made. */ }
  };
  ctx.on('internal/status', fiber => { if (fiber === ctx.fiber && fiber.state === 2) void cleanIfConfigured(); });
  ctx.on('credentials/reference-updated', ref => {
    try {
      if (ref === credentialReference(config.url.get().trim())) {
        invalidateDirectory();
        void cleanIfConfigured();
      }
    } catch { /* Unconfigured destinations do not own a credential. */ }
  });
  ctx.on('loader/volatile-update', paths => {
    if (paths.some(([key]) => key === 'url' || key === 'resourceContext')) invalidateDirectory();
    void cleanIfConfigured();
  });
}
