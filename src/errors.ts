import type { ContentfulStatusCode } from 'hono/utils/http-status';

/**
 * Every error the API returns: `{ error: { code, message } }` with an HTTP
 * status. Messages are English (the service is internal) and never contain
 * tokens, keys or request bodies.
 */
export class ToolError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ToolError';
  }

  toJSON() {
    return { error: { code: this.code, message: this.message } };
  }
}

export const badRequest = (message: string, code = 'invalid_request') => new ToolError(400, code, message);
