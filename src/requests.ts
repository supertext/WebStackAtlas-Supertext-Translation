import { randomUUID } from 'node:crypto';
import pg from 'pg';

/**
 * Requests for access from the public page: name, e-mail address, company and a short message,
 * kept until a SuperAdmin approves (the address goes on the Access list) or rejects them on the
 * Access tab, and at most 90 days. One request per address (a second one replaces the first).
 *
 * This is personal data: it is shown only to SuperAdmins and mailed only to ACCESS_REQUEST_MAIL_TO,
 * never written to the console or the activity log.
 */

export interface AccessRequest {
  id: string;
  name: string;
  email: string;
  company: string;
  message: string;
  createdAt: string;
}

export const KEEP_DAYS = 90;
const MAX_PENDING = 200;
const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export class RequestError extends Error {
  constructor(
    readonly code: 'bad_request' | 'too_many',
    message: string,
  ) {
    super(message);
  }
}

/** Trimmed, one line, control characters out, at most `max` characters. */
function clean(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** Validates what the page sent; throws RequestError with a message for the visitor. */
export function parseRequest(body: Record<string, unknown>): Omit<AccessRequest, 'id' | 'createdAt'> {
  const name = clean(body.name, 120);
  const email = clean(body.email, 200).toLowerCase();
  const company = clean(body.company, 160);
  const message = typeof body.message === 'string' ? body.message.replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, 1000) : '';
  if (name.length < 2) throw new RequestError('bad_request', 'Please enter your name.');
  if (!EMAIL.test(email)) throw new RequestError('bad_request', 'Please enter a valid e-mail address.');
  return { name, email, company, message };
}

export class AccessRequests {
  private readonly items = new Map<string, AccessRequest>();
  private pool: pg.Pool | null = null;

  async usePostgres(databaseUrl: string) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    pool.on('error', () => undefined);
    await pool.query(`CREATE TABLE IF NOT EXISTS scan_access_requests (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      company TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await pool.query(`DELETE FROM scan_access_requests WHERE created_at < now() - make_interval(days => ${KEEP_DAYS})`);
    const { rows } = await pool.query<{ id: string; name: string; email: string; company: string; message: string; created_at: Date }>('SELECT * FROM scan_access_requests');
    this.items.clear();
    for (const r of rows) this.items.set(r.id, { id: r.id, name: r.name, email: r.email, company: r.company, message: r.message, createdAt: r.created_at.toISOString() });
    this.pool = pool;
  }

  /** Newest first, without the ones past KEEP_DAYS. */
  list(): AccessRequest[] {
    const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
    for (const [id, r] of this.items) if (Date.parse(r.createdAt) < cutoff) this.items.delete(id);
    return [...this.items.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  get(id: string): AccessRequest | undefined {
    return this.items.get(id);
  }

  /** Stores a request (replacing an earlier one from the same address). */
  async add(input: Omit<AccessRequest, 'id' | 'createdAt'>): Promise<AccessRequest> {
    const earlier = [...this.items.values()].find((r) => r.email === input.email);
    if (!earlier && this.list().length >= MAX_PENDING) throw new RequestError('too_many', 'We have too many open requests right now. Please try again in a few days.');
    const item: AccessRequest = { ...input, id: earlier?.id ?? randomUUID(), createdAt: new Date().toISOString() };
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO scan_access_requests (id, name, email, company, message, created_at) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (email) DO UPDATE SET name = $2, company = $4, message = $5, created_at = $6`,
        [item.id, item.name, item.email, item.company, item.message, item.createdAt],
      );
    }
    this.items.set(item.id, item);
    return item;
  }

  async remove(id: string): Promise<boolean> {
    if (!this.items.has(id)) return false;
    if (this.pool) await this.pool.query('DELETE FROM scan_access_requests WHERE id = $1', [id]);
    this.items.delete(id);
    return true;
  }

  async close() {
    await this.pool?.end();
  }
}
