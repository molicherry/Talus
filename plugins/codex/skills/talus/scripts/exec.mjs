// Scope these rules to the SSH endpoint. In particular, a Relay body may also
// contain fields named "timeout", "command" or "exit_code".
export function isExec(method, path) {
  return typeof method === 'string' && method.toUpperCase() === 'POST'
    && typeof path === 'string' && /^\/api\/v1\/servers\/[1-9]\d*\/exec\/?(?:\?|$)/.test(path);
}

export const UNKNOWN_EXEC = 'Remote command outcome unknown. Check the process, logs and target state before retrying.';

// Give the Hub time to settle SSH cleanup and return its own timeout response.
// The caller's explicit transport deadline always wins.
export function requestTimeout(method, path, json, explicit) {
  if (explicit !== undefined) return explicit;
  if (!isExec(method, path)) return 30_000;
  const seconds = Number.isSafeInteger(json?.timeout) && json.timeout > 0 ? json.timeout : 30;
  return Math.max(30_000, Math.min(300_000, (seconds + 5) * 1000));
}

// JSON escaping can expand one byte into six. Two 64 KiB streams still fit
// below the text channel's 1 MiB limit with room for the response envelope.
export function textExecBody(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return json;
  const limit = json.output_stream_limit;
  if (limit != null && (!Number.isSafeInteger(limit) || limit < 0 || (limit > 0 && limit <= 65536))) return json;
  return { ...json, output_stream_limit: 65536 };
}

export function execSummary(status, body) {
  if (status >= 400 && status < 500 && ![408, 499].includes(status)) return { outcome: 'rejected' };
  if (status === 200) {
    let result;
    try { result = JSON.parse(body)?.data; } catch { /* A proxy may return HTML with a 200. */ }
    if (Number.isSafeInteger(result?.exit_code)) {
      return {
        outcome: result.exit_code === 0 ? 'succeeded' : 'failed',
        exit_code: result.exit_code,
        output_truncated: result.output_truncated === true || result.stdout_truncated === true || result.stderr_truncated === true,
        stdout_truncated: result.stdout_truncated === true,
        stderr_truncated: result.stderr_truncated === true,
      };
    }
  }
  return { outcome: 'unknown', guidance: UNKNOWN_EXEC };
}
