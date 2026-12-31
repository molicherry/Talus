// The helper has access only to the local broker capability. The broker owns
// the upstream URL and credentials. Each exchange is sent exactly once.
import http from 'node:http';

export class ClientError extends Error {
  constructor(message, exitCode = 1, status) {
    super(message);
    this.exitCode = exitCode;
    this.status = status;
  }
}

export function redact(value, token) { return value.split(token).join('[redacted]'); }

export async function collect(response, limit, tooLarge = 'The response exceeds the safe output limit.') {
  const chunks = []; let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > limit) { response.destroy(); throw new ClientError(tooLarge); }
    chunks.push(chunk);
  }
  if (!response.complete) throw new ClientError('The broker response ended before completion.');
  return Buffer.concat(chunks, size);
}

async function httpError(response, local, privateResponse) {
  const status = response.statusCode ?? 502;
  let detail, error;
  try {
    detail = redact((await collect(response, 8192)).toString('utf8'), local.token);
    try { error = JSON.parse(detail)?.error; } catch { /* A proxy can return plain text. */ }
  } catch { detail = 'Response details could not be read within the safe limit.'; }
  // Private upload errors must never echo a ticket or an arbitrary server message.
  if (privateResponse) {
    if (status === 400 && error?.code === 'BROKER_UPLOAD_TARGET_CHANGED') {
      return new ClientError('The Talus host or API key changed. Use the original configuration for this upload.', 2, status);
    }
    const reason = error?.reason ?? error?.code;
    detail = typeof reason === 'string' && /^(?:sftp_|ssh_|api_key_|client_|REQUEST_|BROKER_)[A-Za-z_]{1,48}$/.test(reason) ? reason : '';
    const id = response.headers['x-request-id'];
    if (typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
      detail += ' request_id=' + id;
    }
  }
  if (status === 504 && error?.code === 'REQUEST_TIMEOUT') return new ClientError('The broker request timed out.', 124, status);
  return new ClientError('Talus returned HTTP ' + status + (detail ? ': ' + detail : ''), 2, status);
}

export async function exchange({ local, method, path, headers, body, timeoutMs, signal, privateResponse }, read) {
  const combined = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  let outgoing, response;
  try {
    combined.throwIfAborted();
    response = await new Promise((accept, reject) => {
      outgoing = http.request({
        socketPath: local.socketPath, path, method, agent: false, signal: combined,
        headers: {
          ...headers, host: 'localhost', 'content-length': String(body?.length ?? 0),
          'x-talus-broker-token': local.token, 'x-talus-broker-timeout-ms': String(timeoutMs),
        },
      }, accept);
      outgoing.once('error', reject);
      outgoing.end(body);
    });
    const status = response.statusCode ?? 502;
    if (status < 200 || status >= 300) throw await httpError(response, local, privateResponse);
    return await read(response, status);
  } catch (error) {
    if (combined.aborted) {
      if (combined.reason?.name === 'TimeoutError') throw new ClientError('The broker request timed out.', 124);
      throw new ClientError('The broker request was cancelled.', 130);
    }
    if (error instanceof ClientError) throw error;
    throw new ClientError('The local broker exchange failed. Check the Talus integration and connection.');
  } finally {
    response?.destroy(); outgoing?.destroy();
  }
}
