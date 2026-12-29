import { createHash, randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';

/**
 * API keys for /api/v1 (see api.ts). Every signed-in person can create keys for themselves on the
 * API tab of the staff page; SuperAdmins see and revoke everyone's.
 *
 * - A key is "wsa_" + 32 random bytes (base64url). It is shown once, when it is created; only its
 *   SHA-256 is stored (table api_keys), with its first characters to recognise it in the list.
 * - It expires (30, 90 or 365 days) and can be revoked (the row is deleted).
 * - A key of someone let in by the Access tab's list stops working when the entry is removed (checked
 *   at every call, like their sessions). Role-based access can't be checked without a sign-in, so
 *   keys expire, and SuperAdmins revoke the keys of people who left.
 *
 * - A SuperAdmin's key can also be allowed to start and stop runs (`canRun`, chosen when the key is
 *   created). The role can't be checked again without a sign-in either: such a key keeps that right
 *   until it expires or is revoked, so give it a short life and revoke it when its owner leaves.
 *
 * The keys are kept in memory too (one replica), so a call needs no query; "last used" is written at
 * most once a minute per key. Keys, hashes and owners' addresses never go to a log.
 */

export interface ApiKeyOwner {
  sub: string;
  name: string | null;
  email: string | null;
  /** How the owner got in: by role ("admin") or by the Access tab's list ("listed"). */
  access: 'admin' | 'listed';
}

export interface ApiKey {
  id: string;
  name: string;
  /** "wsa_AbCd1234": enough to tell keys apart, useless to call with. */
  prefix: string;
  owner: ApiKeyOwner;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  /** May start and stop runs (/api/v1/runs): only a SuperAdmin's key, chosen when it was created. */
  canRun: boolean;
  /** Not held to the hourly limits (calls, scans): only a SuperAdmin's key, chosen when it was created. */
  unlimited: boolean;
}

export const KEY_DAYS = [30, 90, 365] as const;
export const MAX_KEYS_PER_PERSON = 10;
const MAX_KEYS = 1000;
const KEY = /^wsa_[A-Za-z0-9_-]{43}$/;

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export class ApiKeyError extends Error {
  constructor(
    readonly code: 'bad_key_name' | 'bad_key_days' | 'too_many_keys',
    message: string,
  ) {
    super(message);
  }
}

interface Stored extends ApiKey {
  hash: string;
}

interface DbRow {
  id: string;
  name: string;
  prefix: string;
  hash: string;
  owner_sub: string;
  owner_name: string | null;
  owner_email: string | null;
  owner_access: string;
  created_at: Date;
  expires_at: Date;
  last_used_at: Date | null;
  can_run: boolean;
  unlimited: boolean;
}

export class ApiKeys {
  private readonly byHash = new Map<string, Stored>();
  private pool: pg.Pool | null = null;
  private readonly touched = new Map<string, number>();

  /** Keeps the keys in this database (the service's own). */
  async usePostgres(databaseUrl: string) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    pool.on('error', () => undefined);
    await pool.query(`CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      hash TEXT NOT NULL UNIQUE,
      owner_sub TEXT NOT NULL,
      owner_name TEXT,
      owner_email TEXT,
      owner_access TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL,
      last_used_at TIMESTAMPTZ
    )`);
    await pool.query('ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS can_run BOOLEAN NOT NULL DEFAULT false');
    await pool.query('ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS unlimited BOOLEAN NOT NULL DEFAULT false');
    const { rows } = await pool.query<DbRow>('SELECT * FROM api_keys');
    this.byHash.clear();
    for (const r of rows) {
      this.byHash.set(r.hash, {
        id: r.id, name: r.name, prefix: r.prefix, hash: r.hash,
        owner: { sub: r.owner_sub, name: r.owner_name, email: r.owner_email, access: r.owner_access === 'listed' ? 'listed' : 'admin' },
        createdAt: r.created_at.toISOString(), expiresAt: r.expires_at.toISOString(), lastUsedAt: r.last_used_at?.toISOString() ?? null,
        canRun: r.can_run === true,
        unlimited: r.unlimited === true,
      });
    }
    this.pool = pool;
  }

  /** Newest first; one person's (by sub), or everyone's. Never the hash. */
  list(ownerSub?: string): ApiKey[] {
    return [...this.byHash.values()]
      .filter((k) => !ownerSub || k.owner.sub === ownerSub)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(({ hash: _hash, ...k }) => k);
  }

  /** A new key: the key itself (shown once) and what is kept about it. */
  async create(input: { name: unknown; days: unknown; canRun?: boolean; unlimited?: boolean }, owner: ApiKeyOwner, now = Date.now()): Promise<{ key: string; info: ApiKey }> {
    const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim() : '';
    if (!name || name.length > 80) throw new ApiKeyError('bad_key_name', 'Give the key a name of up to 80 characters, e.g. "CRM sync".');
    const days = input.days === undefined || input.days === null || input.days === '' ? 90 : Number(input.days);
    if (!(KEY_DAYS as readonly number[]).includes(days)) throw new ApiKeyError('bad_key_days', `A key lasts ${KEY_DAYS.join(', ')} days.`);
    if (this.list(owner.sub).length >= MAX_KEYS_PER_PERSON) throw new ApiKeyError('too_many_keys', `You can have ${MAX_KEYS_PER_PERSON} keys. Revoke one you no longer use.`);
    if (this.byHash.size >= MAX_KEYS) throw new ApiKeyError('too_many_keys', 'There are too many keys. Ask a SuperAdmin to revoke old ones.');
    const key = `wsa_${randomBytes(32).toString('base64url')}`;
    const stored: Stored = {
      id: randomUUID(),
      name,
      prefix: key.slice(0, 12),
      hash: hashKey(key),
      owner: { sub: owner.sub.slice(0, 200), name: owner.name?.slice(0, 200) ?? null, email: owner.email?.slice(0, 200) ?? null, access: owner.access },
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + days * 86_400_000).toISOString(),
      lastUsedAt: null,
      canRun: input.canRun === true,
      unlimited: input.unlimited === true,
    };
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO api_keys (id, name, prefix, hash, owner_sub, owner_name, owner_email, owner_access, created_at, expires_at, can_run, unlimited)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [stored.id, stored.name, stored.prefix, stored.hash, stored.owner.sub, stored.owner.name, stored.owner.email, stored.owner.access, stored.createdAt, stored.expiresAt, stored.canRun, stored.unlimited],
      );
    }
    this.byHash.set(stored.hash, stored);
    const { hash: _hash, ...info } = stored;
    return { key, info };
  }

  /** The key behind a bearer token, if it exists and hasn't expired. */
  find(token: string, now = Date.now()): ApiKey | null {
    if (!KEY.test(token)) return null;
    const k = this.byHash.get(hashKey(token));
    if (!k || Date.parse(k.expiresAt) <= now) return null;
    const { hash: _hash, ...info } = k;
    return info;
  }

  /** Notes that a key was used (in memory now, in the database at most once a minute). */
  touch(id: string, now = Date.now()) {
    const k = [...this.byHash.values()].find((x) => x.id === id);
    if (!k) return;
    k.lastUsedAt = new Date(now).toISOString();
    if (!this.pool || now - (this.touched.get(id) ?? 0) < 60_000) return;
    this.touched.set(id, now);
    this.pool.query('UPDATE api_keys SET last_used_at = $2 WHERE id = $1', [id, k.lastUsedAt]).catch(() => undefined);
  }

  get(id: string): ApiKey | null {
    const k = [...this.byHash.values()].find((x) => x.id === id);
    if (!k) return null;
    const { hash: _hash, ...info } = k;
    return info;
  }

  /** Revokes (deletes) a key; false if there was none. */
  /** Switches the hourly limits off or on for an existing key (SuperAdmins, app.ts); takes effect with the next call. */
  async setUnlimited(id: string, unlimited: boolean): Promise<ApiKey | null> {
    const k = [...this.byHash.values()].find((x) => x.id === id);
    if (!k) return null;
    if (this.pool) await this.pool.query('UPDATE api_keys SET unlimited = $2 WHERE id = $1', [id, unlimited]);
    k.unlimited = unlimited;
    return k;
  }

  async revoke(id: string): Promise<boolean> {
    const k = [...this.byHash.values()].find((x) => x.id === id);
    if (!k) return false;
    if (this.pool) await this.pool.query('DELETE FROM api_keys WHERE id = $1', [id]);
    this.byHash.delete(k.hash);
    this.touched.delete(id);
    return true;
  }

  async close() {
    await this.pool?.end();
  }
}
