import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signed cookies for the Supertext sign-in (same format as Supertext Plugin Health):
 * "v2.<payload>.<hmac>", payload = base64url JSON, HMAC-SHA256 with a key derived from
 * TOOLBOX_SESSION_SECRET and the cookie's purpose. They hold no token: the session has the
 * Person Service subject, name and e-mail, the flow cookie the state, nonce and PKCE verifier.
 * Changing TOOLBOX_SESSION_SECRET signs everyone out.
 */

export const SESSION_COOKIE = 'web_stack_atlas_session';
/** The pending sign-in (10 minutes, sent only to /auth). */
export const FLOW_COOKIE = 'web_stack_atlas_oidc';
/** The ID token, kept only as id_token_hint for signing out at the Person Service (sent only to /auth). */
export const ID_TOKEN_COOKIE = 'web_stack_atlas_idt';
/** Browsers drop cookies over 4 KB; a bigger ID token is simply not kept. */
export const MAX_ID_TOKEN = 3500;
export const SESSION_HOURS = 12;

export interface SessionUser {
  sub: string;
  name?: string;
  email?: string;
  /**
   * "listed": let in by the Access tab's list (checked again at every request, so removing the
   * entry ends the session); "admin": by role or TOOLBOX_OIDC_ALLOWED_EMAILS, may change the list.
   * Sessions from before the list existed have none and count as admin. "member": signed up with an
   * e-mail address and a sign-in link (members.ts): sees systems only, never company data or downloads.
   */
  access?: 'admin' | 'listed' | 'member';
  /**
   * May change things on the pages: start and manage runs, update and upload lists, the Access
   * list. From the SuperAdmin role at sign-in; sessions from before have none (sign in again).
   */
  superAdmin?: boolean;
}

interface Payload extends SessionUser {
  via: 'oidc';
  exp: number;
}

export function signingKey(secret: string, purpose: 'session' | 'flow'): Buffer {
  return createHash('sha256').update(`web-stack-atlas-${purpose}:${secret}`).digest();
}

function same(a: string, b: string): boolean {
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

export function seal(key: Buffer, value: unknown): string {
  const body = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `v2.${body}.${createHmac('sha256', key).update(`v2.${body}`).digest('base64url')}`;
}

export function unseal(key: Buffer, sealed: string | undefined): unknown {
  if (!sealed || sealed.length > 8192) return null;
  const [v, body, mac] = sealed.split('.');
  if (v !== 'v2' || !body || !mac) return null;
  if (!same(mac, createHmac('sha256', key).update(`v2.${body}`).digest('base64url'))) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export function createSession(secret: string, user: SessionUser, now = Date.now()): { value: string; maxAge: number } {
  const exp = now + SESSION_HOURS * 3600_000;
  const payload: Payload = { via: 'oidc', sub: user.sub.slice(0, 200), exp };
  if (user.name) payload.name = user.name.slice(0, 200);
  if (user.email) payload.email = user.email.slice(0, 200);
  if (user.access) payload.access = user.access;
  if (user.superAdmin) payload.superAdmin = true;
  return { value: seal(signingKey(secret, 'session'), payload), maxAge: SESSION_HOURS * 3600 };
}

export function readSession(secret: string, value: string | undefined, now = Date.now()): SessionUser | null {
  const p = unseal(signingKey(secret, 'session'), value) as Payload | null;
  if (!p || p.via !== 'oidc' || typeof p.sub !== 'string' || !p.sub || typeof p.exp !== 'number' || p.exp < now) return null;
  const user: SessionUser = { sub: p.sub };
  if (typeof p.name === 'string') user.name = p.name;
  if (typeof p.email === 'string') user.email = p.email;
  user.access = p.access === 'listed' || p.access === 'member' ? p.access : 'admin';
  if (user.access === 'member') {
    user.superAdmin = false;
    return user;
  }
  user.superAdmin = p.superAdmin === true;
  return user;
}

/** Simple in-memory limiter (one replica): `max` attempts per `windowMs` per key. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}
  take(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 10_000) this.hits.clear();
    return true;
  }
}
