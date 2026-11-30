// Minimal stand-in for src/lib/api-client.ts: the real module reads
// import.meta.env at module scope and pulls in the auth store, neither of which
// loads under Node. Field names and shapes match ApiClientError.
export class ApiClientError extends Error {
  constructor(status = 500, body = {}) {
    super("stub api error");
    this.status = status;
    this.reason = body.error?.reason;
    this.params = body.error?.params;
    this.details = body.error?.details;
    this.body = body;
  }
}
