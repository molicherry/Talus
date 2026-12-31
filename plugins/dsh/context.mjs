import { CATALOG_RETRY_MS, loadCatalog } from './skills/talus/scripts/catalog.mjs';

const NAME = 'talus:directory';

// DSH resolves runtime context synchronously, but its assembly waterfall is
// asynchronous. Fill this optional slot before the first model request and
// let refreshContext recheck visibility immediately before admission.
export function registerDirectory(ctx, config, tool, resolveConfig) {
  let sessions = new WeakMap();
  let generation = new AbortController();

  function invalidate() {
    if (generation.signal.aborted) return;
    generation.abort();
    generation = new AbortController();
    sessions = new WeakMap();
  }
  ctx.effect(() => () => generation.abort());

  function visible({ session, agent, scope, signal }) {
    const owner = session ?? agent;
    return owner && typeof owner === 'object' && !signal?.aborted && !generation.signal.aborted
      && config.resourceContext.get() && config.url.get().trim()
      && ctx.tools.getRegistration(tool.name, scope) === tool;
  }

  function snapshot(context) {
    if (!visible(context)) return '';
    const state = sessions.get(context.session ?? context.agent);
    return state?.url === config.url.get().trim() && state.expires > Date.now() ? state.text : '';
  }

  async function populate(state, signal) {
    try {
      const lookup = AbortSignal.any([signal, AbortSignal.timeout(750)]);
      const connection = await resolveConfig({ signal: lookup });
      lookup.throwIfAborted();
      const { text, ttl } = await loadCatalog(connection, signal);
      if (signal.aborted) return;
      state.text = text;
      state.expires = Date.now() + ttl;
    } catch {
      // A missing or unavailable credential provider must not block a session.
      if (!signal.aborted) state.expires = Date.now() + CATALOG_RETRY_MS;
    }
  }

  ctx.systemPrompt.context({
    name: NAME, order: ctx.systemPrompt.getContextOrder('PLUGIN_CLIS') + 1,
    interpolate: false, text: snapshot,
  });

  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const assembly = await next();
    const slot = assembly.contexts.find(entry => entry.name === NAME);
    if (!slot) return assembly;
    if (!visible(context)) {
      slot.text = '';
      return assembly;
    }
    const session = context.session ?? context.agent;
    const url = config.url.get().trim();
    let state = sessions.get(session);
    if (state?.url !== url || (!state.pending && state.expires <= Date.now())) {
      const signal = context.signal ? AbortSignal.any([generation.signal, context.signal]) : generation.signal;
      state = { url, expires: 0, text: '' };
      sessions.set(session, state);
      state.pending = populate(state, signal).finally(() => { state.pending = undefined; });
    }
    await state.pending;
    slot.text = snapshot(context);
    return assembly;
  });

  return invalidate;
}
