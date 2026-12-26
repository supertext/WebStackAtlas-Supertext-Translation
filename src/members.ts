import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

/**
 * Members: anyone who signed up with an e-mail address (no Supertext account). They sign in with a
 * one-time link sent by e-mail and see the systems found on each site, never company data, agencies,
 * lead scores, downloads or the API (see app.ts and scan/index.ts).
 *
 * - A sign-in link carries a random code (32 bytes) after "#" in the address, so it never reaches the
 *   server's request line or logs; the page posts it (POST /auth/email/verify). Only its SHA-256 is
 *   stored (table member_links), it lasts 15 minutes and works once.
 * - The first successful sign-in creates the member (table members). SuperAdmins can block a member on
 *   the Access tab; a blocked member's sessions end at their next click and no link is sent any more.
 *
 * Members are kept in memory too (one replica), so the check at every request needs no query.
 * Addresses are personal: they never go to the console or the activity log.
 */

export interface Member {
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  blockedAt: string | null;
}

export const LINK_MINUTES = 15;
const MAX_LINKS = 5000;
// The usual address characters only, at most 200 characters.
const EMAIL = /^[a-z0-9._%+'-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export const memberEmail = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return v.length <= 200 && EMAIL.test(v) ? v : null;
};

const hash = (code: string) => createHash('sha256').update(code).digest('hex');

export class Members {
  private readonly members = new Map<string, Member>();
  private readonly links = new Map<string, { email: string; expiresAt: number }>();
  private pool: pg.Pool | null = null;

  /** Keeps members and pending links in this database (the service's own). */
  async usePostgres(databaseUrl: string) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    pool.on('error', () => undefined);
    await pool.query(`CREATE TABLE IF NOT EXISTS members (
      email TEXT PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_sign_in_at TIMESTAMPTZ,
      blocked_at TIMESTAMPTZ
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS member_links (
      hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    )`);
    await pool.query('DELETE FROM member_links WHERE expires_at < now()');
    const { rows } = await pool.query<{ email: string; created_at: Date; last_sign_in_at: Date | null; blocked_at: Date | null }>('SELECT * FROM members');
    this.members.clear();
    for (const r of rows) {
      this.members.set(r.email, { email: r.email, createdAt: r.created_at.toISOString(), lastSignInAt: r.last_sign_in_at?.toISOString() ?? null, blockedAt: r.blocked_at?.toISOString() ?? null });
    }
    const links = await pool.query<{ hash: string; email: string; expires_at: Date }>('SELECT * FROM member_links');
    for (const l of links.rows) this.links.set(l.hash, { email: l.email, expiresAt: l.expires_at.getTime() });
    this.pool = pool;
  }

  /** May this address use the page as a member (signed up and not blocked)? */
  allows(email: string | null | undefined): boolean {
    const m = email ? this.members.get(email.toLowerCase()) : undefined;
    return !!m && !m.blockedAt;
  }

  isBlocked(email: string): boolean {
    return !!this.members.get(email)?.blockedAt;
  }

  /** Newest first. */
  list(): Member[] {
    return [...this.members.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  get size() {
    return this.members.size;
  }

  /** A new sign-in code for this address (the caller mails the link). */
  async newLink(email: string, now = Date.now()): Promise<string> {
    for (const [h, l] of this.links) if (l.expiresAt <= now) this.links.delete(h);
    if (this.links.size >= MAX_LINKS) throw new Error('too many pending sign-in links');
    const code = randomBytes(32).toString('base64url');
    const entry = { email, expiresAt: now + LINK_MINUTES * 60_000 };
    if (this.pool) await this.pool.query('INSERT INTO member_links (hash, email, expires_at) VALUES ($1, $2, $3)', [hash(code), email, new Date(entry.expiresAt)]);
    this.links.set(hash(code), entry);
    return code;
  }

  /**
   * Uses a sign-in code: the member's address and whether they just signed up, or null when the code
   * is unknown, used or expired, or the member is blocked.
   */
  async useLink(code: unknown, now = Date.now()): Promise<{ email: string; created: boolean } | null> {
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) return null;
    const h = hash(code);
    const link = this.links.get(h);
    if (!link) return null;
    this.links.delete(h);
    if (this.pool) await this.pool.query('DELETE FROM member_links WHERE hash = $1', [h]);
    if (link.expiresAt <= now || this.isBlocked(link.email)) return null;
    const at = new Date(now).toISOString();
    const existing = this.members.get(link.email);
    const member: Member = existing ? { ...existing, lastSignInAt: at } : { email: link.email, createdAt: at, lastSignInAt: at, blockedAt: null };
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO members (email, created_at, last_sign_in_at) VALUES ($1, $2, $2)
         ON CONFLICT (email) DO UPDATE SET last_sign_in_at = EXCLUDED.last_sign_in_at`,
        [link.email, at],
      );
    }
    this.members.set(link.email, member);
    return { email: link.email, created: !existing };
  }

  /** Blocks or unblocks a member; false if there is no such member. */
  async setBlocked(email: unknown, blocked: boolean, now = Date.now()): Promise<boolean> {
    const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const m = this.members.get(e);
    if (!m) return false;
    const blockedAt = blocked ? new Date(now).toISOString() : null;
    if (this.pool) await this.pool.query('UPDATE members SET blocked_at = $2 WHERE email = $1', [e, blockedAt]);
    this.members.set(e, { ...m, blockedAt });
    return true;
  }

  async close() {
    await this.pool?.end();
  }
}
