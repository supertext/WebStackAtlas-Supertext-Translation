import pg from 'pg';

/**
 * Who may sign in to the browser pages besides the Person Service roles: e-mail addresses and
 * @domains kept in the service's own database (table scan_access), managed on the Access tab
 * of the page. TOOLBOX_OIDC_ALLOWED_EMAILS still works next to it
 * (set on Railway, not changeable here).
 *
 * The list is also kept in memory (one replica), so the check at every page request needs no
 * query. Addresses aren't secrets, but they are personal: they never go to the console or the
 * activity log.
 */

export interface AccessEntry {
  /** "ada@supertext.com" or "@supertext.com", lower case. */
  entry: string;
  addedBy: string | null;
  addedAt: string;
}

const MAX_ENTRIES = 500;
// The usual address characters only: "*@supertext.com" is refused (a wildcard is written "@supertext.com").
const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const DOMAIN = /^@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** The entry as stored (lower case, trimmed), or null if it's neither an address nor an @domain. */
export function normalizeEntry(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (!v || v.length > 200) return null;
  return EMAIL.test(v) || DOMAIN.test(v) ? v : null;
}

/** An address matches itself and its @domain. */
export function matches(entries: Iterable<string>, email: string | undefined | null): boolean {
  const e = (email ?? '').trim().toLowerCase();
  if (!e || !e.includes('@')) return false;
  const domain = e.slice(e.lastIndexOf('@'));
  for (const x of entries) if (x === e || x === domain) return true;
  return false;
}

export class AccessList {
  private readonly entries = new Map<string, AccessEntry>();
  private pool: pg.Pool | null = null;

  /** Keeps the list in this database (the service's own). */
  async usePostgres(databaseUrl: string) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    pool.on('error', () => undefined);
    await pool.query(`CREATE TABLE IF NOT EXISTS scan_access (
      entry TEXT PRIMARY KEY,
      added_by TEXT,
      added_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const { rows } = await pool.query<{ entry: string; added_by: string | null; added_at: Date }>('SELECT entry, added_by, added_at FROM scan_access');
    this.entries.clear();
    for (const r of rows) this.entries.set(r.entry, { entry: r.entry, addedBy: r.added_by, addedAt: r.added_at.toISOString() });
    this.pool = pool;
  }

  /** Sorted: domains first, then addresses. */
  list(): AccessEntry[] {
    return [...this.entries.values()].sort((a, b) => Number(!a.entry.startsWith('@')) - Number(!b.entry.startsWith('@')) || a.entry.localeCompare(b.entry));
  }

  allows(email: string | undefined | null): boolean {
    return matches(this.entries.keys(), email);
  }

  /** Adds an entry; false if it was already there. Throws on a bad entry or a full list. */
  async add(value: unknown, addedBy: string | null): Promise<{ entry: AccessEntry; added: boolean }> {
    const entry = normalizeEntry(value);
    if (!entry) throw new AccessError('bad_entry', 'Enter an e-mail address (ada@supertext.com) or a domain starting with @ (@supertext.com).');
    const existing = this.entries.get(entry);
    if (existing) return { entry: existing, added: false };
    if (this.entries.size >= MAX_ENTRIES) throw new AccessError('too_many', `The list holds at most ${MAX_ENTRIES} entries.`);
    const item: AccessEntry = { entry, addedBy: addedBy?.slice(0, 200) ?? null, addedAt: new Date().toISOString() };
    if (this.pool) {
      await this.pool.query('INSERT INTO scan_access (entry, added_by, added_at) VALUES ($1, $2, $3) ON CONFLICT (entry) DO NOTHING', [item.entry, item.addedBy, item.addedAt]);
    }
    this.entries.set(entry, item);
    return { entry: item, added: true };
  }

  /** Removes an entry; false if it wasn't there. */
  async remove(value: unknown): Promise<boolean> {
    const entry = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!this.entries.has(entry)) return false;
    if (this.pool) await this.pool.query('DELETE FROM scan_access WHERE entry = $1', [entry]);
    this.entries.delete(entry);
    return true;
  }

  async close() {
    await this.pool?.end();
  }
}

export class AccessError extends Error {
  constructor(
    readonly code: 'bad_entry' | 'too_many',
    message: string,
  ) {
    super(message);
  }
}
