/**
 * Sign-in with a Supertext account: OpenID Connect against Supertext's Person Service
 * (IdentityServer, issuer https://www.supertext.com/person), the same way as Supertext Plugin
 * Health (repo Commando-Center-Supertext-Translation, src/lib/oidc.ts) and with the same client.
 *
 * Authorization code flow with PKCE (S256), state and nonce; the ID token is checked against
 * the issuer's JWKS (RS256/384/512, ES256/384; iss, aud, azp, exp, iat, nonce, sub). Only
 * staff get in: a role from TOOLBOX_OIDC_ALLOWED_ROLES (default Administrator), an address
 * or @domain from TOOLBOX_OIDC_ALLOWED_EMAILS, or one on the Access tab's list (see staffAccess).
 *
 * Requests go only to the issuer's origin (https; http only for localhost in tests), no
 * redirects followed, 10 s timeout, 256 KB per answer. Codes, tokens and e-mail addresses are
 * never logged.
 */
import { createHash, createPublicKey, randomBytes, verify as verifySignature, type JsonWebKey } from 'node:crypto';
import type { OidcSettings } from '../config.js';
import { matches } from '../access.js';
import { VERSION } from '../version.js';

export const TIMEOUT_MS = 10_000;
export const MAX_BYTES = 256 * 1024;
export const TRANSACTION_MINUTES = 10;
const CLOCK_SKEW_S = 120;
const CACHE_MS = 3600_000;

export interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
  end_session_endpoint?: string;
}

export type Claims = Record<string, unknown>;

export class OidcError extends Error {
  constructor(
    /** "denied": not staff; "failed": anything else (shown generically). */
    readonly kind: 'denied' | 'failed',
    message: string,
  ) {
    super(message);
  }
}

/** The pending sign-in, kept in a signed cookie for 10 minutes. */
export interface Transaction {
  state: string;
  nonce: string;
  verifier: string;
  exp: number;
  /** Where to go after signing in (a /ui/ path). */
  next: string;
}

export function newTransaction(next: string, now = Date.now()): Transaction {
  const r = () => randomBytes(32).toString('base64url');
  return { state: r(), nonce: r(), verifier: r(), exp: now + TRANSACTION_MINUTES * 60_000, next };
}

export function challenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

function allowedUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password || u.hash) return null;
  if (u.protocol === 'https:') return u;
  if (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return u;
  return null;
}

const trimSlash = (url: string) => url.replace(/\/+$/, '');

const ALGORITHMS: Record<string, { hash: string; kty: string; ec?: boolean }> = {
  RS256: { hash: 'sha256', kty: 'RSA' },
  RS384: { hash: 'sha384', kty: 'RSA' },
  RS512: { hash: 'sha512', kty: 'RSA' },
  ES256: { hash: 'sha256', kty: 'EC', ec: true },
  ES384: { hash: 'sha384', kty: 'EC', ec: true },
};

function decodePart(part: string | undefined): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(Buffer.from(part ?? '', 'base64url').toString('utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new OidcError('failed', 'id_token is not a JWT');
}

/** Checks the ID token's signature and claims; returns its claims. */
export function checkIdToken(
  token: string,
  keys: JsonWebKey[],
  expect: { issuer: string; clientId: string; nonce: string },
  now = Date.now(),
): Claims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new OidcError('failed', 'id_token is not a JWT');
  const header = decodePart(parts[0]);
  const claims = decodePart(parts[1]);
  const alg = ALGORITHMS[String(header.alg)];
  if (!alg) throw new OidcError('failed', `id_token algorithm ${String(header.alg).slice(0, 10)} not accepted`);
  const candidates = keys.filter(
    (k) => k.kty === alg.kty && (k.use === undefined || k.use === 'sig') && (header.kid === undefined || k.kid === header.kid),
  );
  const data = Buffer.from(`${parts[0]}.${parts[1]}`);
  const sig = Buffer.from(parts[2], 'base64url');
  const ok = candidates.some((jwk) => {
    try {
      const key = createPublicKey({ key: jwk, format: 'jwk' });
      return verifySignature(alg.hash, data, alg.ec ? { key, dsaEncoding: 'ieee-p1363' } : key, sig);
    } catch {
      return false;
    }
  });
  if (!ok) throw new OidcError('failed', candidates.length ? 'id_token signature invalid' : 'no key for the id_token');

  const s = Math.floor(now / 1000);
  if (typeof claims.iss !== 'string' || trimSlash(claims.iss) !== expect.issuer) throw new OidcError('failed', 'id_token issuer mismatch');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(expect.clientId)) throw new OidcError('failed', 'id_token audience mismatch');
  if (aud.length > 1 && claims.azp !== expect.clientId) throw new OidcError('failed', 'id_token azp mismatch');
  if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_S < s) throw new OidcError('failed', 'id_token expired');
  if (typeof claims.iat === 'number' && claims.iat - CLOCK_SKEW_S > s) throw new OidcError('failed', 'id_token issued in the future');
  if (claims.nonce !== expect.nonce) throw new OidcError('failed', 'id_token nonce mismatch');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new OidcError('failed', 'id_token has no sub');
  return claims;
}

function asList(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
  return [];
}

/**
 * Who may sign in: "admin" with an allowed role or an address/@domain from
 * TOOLBOX_OIDC_ALLOWED_EMAILS (both set on Railway; admins manage the Access tab), "listed" with an
 * address/@domain from the Access tab's list (`listed`), else null. Addresses must not be unverified.
 */
export function staffAccess(cfg: Pick<OidcSettings, 'allowedRoles' | 'allowedEmails'> & Partial<Pick<OidcSettings, 'superAdminRoles'>>, claims: Claims, listed: (email: string) => boolean = () => false): 'admin' | 'listed' | null {
  const roles = asList(claims.role).map((r) => r.toLowerCase());
  if (roles.some((r) => cfg.allowedRoles.includes(r) || (cfg.superAdminRoles ?? []).includes(r))) return 'admin';
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (!email || claims.email_verified === false) return null;
  if (matches(cfg.allowedEmails, email)) return 'admin';
  return listed(email) ? 'listed' : null;
}

/** A SuperAdmin: a role from TOOLBOX_OIDC_SUPERADMIN_ROLES (default SuperAdmin), sent like Administrator. */
export function isSuperAdmin(cfg: Partial<Pick<OidcSettings, 'superAdminRoles'>>, claims: Claims): boolean {
  const roles = asList(claims.role).map((r) => r.toLowerCase());
  return roles.some((r) => (cfg.superAdminRoles ?? []).includes(r));
}

/** Staff by the settings alone (roles and TOOLBOX_OIDC_ALLOWED_EMAILS). */
export function isStaff(cfg: Pick<OidcSettings, 'allowedRoles' | 'allowedEmails'>, claims: Claims): boolean {
  return staffAccess(cfg, claims) !== null;
}

/** Name to show in the header. */
export function displayName(claims: Claims): string | undefined {
  // A login is often an e-mail address in "name" or "preferred_username": that's not a name.
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = typeof claims[k] === 'string' ? (claims[k] as string).trim() : '';
      if (v && !v.includes('@')) return v.slice(0, 200);
    }
    return undefined;
  };
  const first = pick('given_name', 'first_name', 'firstname', 'FirstName');
  const last = pick('family_name', 'last_name', 'lastname', 'LastName');
  const full = [first, last].filter(Boolean).join(' ');
  return pick('display_name') ?? (first && last ? full : undefined) ?? pick('name') ?? (full || undefined) ?? pick('preferred_username');
}

/** The names of the claims (never their values), for the log: which fields the Person Service sends. */
export function claimNames(claims: Claims): string {
  return Object.keys(claims).filter((k) => /^[A-Za-z0-9_:.\/-]{1,80}$/.test(k)).sort().join(', ');
}

export class OidcClient {
  private discovery: { at: number; doc: Discovery } | null = null;
  private keys: { at: number; uri: string; keys: JsonWebKey[] } | null = null;

  constructor(
    readonly cfg: OidcSettings,
    private readonly fetchFn: typeof fetch,
  ) {}

  private async getJson(url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
    const res = await this.fetchFn(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: 'application/json', 'User-Agent': `Supertext-Website-System-Scan/${VERSION}`, ...(init.headers ?? {}) },
    });
    const text = await readCapped(res);
    if (!res.ok) throw new OidcError('failed', `HTTP ${res.status} from ${new URL(url).pathname}`);
    try {
      const json: unknown = JSON.parse(text);
      if (json && typeof json === 'object' && !Array.isArray(json)) return json as Record<string, unknown>;
    } catch {
      // fall through
    }
    throw new OidcError('failed', `no JSON from ${new URL(url).pathname}`);
  }

  /** An endpoint from the discovery document: must be on the issuer's origin. */
  private endpoint(value: unknown, name: string): string {
    const u = typeof value === 'string' ? allowedUrl(value) : null;
    if (!u || u.origin !== new URL(this.cfg.issuer).origin) throw new OidcError('failed', `discovery: ${name} not on the issuer's origin`);
    return u.toString();
  }

  async discover(now = Date.now()): Promise<Discovery> {
    if (this.discovery && now - this.discovery.at < CACHE_MS) return this.discovery.doc;
    if (!allowedUrl(this.cfg.issuer)) throw new OidcError('failed', 'issuer must be https');
    const raw = await this.getJson(`${this.cfg.issuer}/.well-known/openid-configuration`);
    if (typeof raw.issuer !== 'string' || trimSlash(raw.issuer) !== this.cfg.issuer) throw new OidcError('failed', 'discovery: issuer mismatch');
    const doc: Discovery = {
      issuer: raw.issuer,
      authorization_endpoint: this.endpoint(raw.authorization_endpoint, 'authorization_endpoint'),
      token_endpoint: this.endpoint(raw.token_endpoint, 'token_endpoint'),
      jwks_uri: this.endpoint(raw.jwks_uri, 'jwks_uri'),
      userinfo_endpoint: raw.userinfo_endpoint === undefined ? undefined : this.endpoint(raw.userinfo_endpoint, 'userinfo_endpoint'),
      end_session_endpoint: raw.end_session_endpoint === undefined ? undefined : this.endpoint(raw.end_session_endpoint, 'end_session_endpoint'),
    };
    this.discovery = { at: now, doc };
    return doc;
  }

  private async jwks(doc: Discovery, now: number, refresh: boolean): Promise<JsonWebKey[]> {
    if (!refresh && this.keys && this.keys.uri === doc.jwks_uri && now - this.keys.at < CACHE_MS) return this.keys.keys;
    const raw = await this.getJson(doc.jwks_uri);
    const keys = Array.isArray(raw.keys) ? (raw.keys as JsonWebKey[]) : [];
    this.keys = { at: now, uri: doc.jwks_uri, keys };
    return keys;
  }

  authorizeUrl(doc: Discovery, tx: Transaction, redirectUri: string): string {
    const u = new URL(doc.authorization_endpoint);
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('client_id', this.cfg.clientId);
    u.searchParams.set('redirect_uri', redirectUri);
    u.searchParams.set('scope', this.cfg.scopes);
    u.searchParams.set('state', tx.state);
    u.searchParams.set('nonce', tx.nonce);
    u.searchParams.set('code_challenge', challenge(tx.verifier));
    u.searchParams.set('code_challenge_method', 'S256');
    return u.toString();
  }

  /** Exchanges the code, checks the ID token, adds the userinfo claims and checks the staff rule. */
  async finish(
    tx: Transaction,
    params: { code: string | null; state: string | null; error: string | null },
    redirectUri: string,
    listed?: (email: string) => boolean,
    now = Date.now(),
  ): Promise<{ claims: Claims; idToken: string; access: 'admin' | 'listed'; superAdmin: boolean }> {
    if (params.error) throw new OidcError(params.error === 'access_denied' ? 'denied' : 'failed', `issuer answered ${params.error.slice(0, 60)}`);
    if (!params.state || params.state !== tx.state) throw new OidcError('failed', 'state mismatch');
    if (tx.exp < now) throw new OidcError('failed', 'sign-in took too long');
    if (!params.code) throw new OidcError('failed', 'no code');

    const doc = await this.discover(now);
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.code,
      redirect_uri: redirectUri,
      client_id: this.cfg.clientId,
      code_verifier: tx.verifier,
    });
    if (this.cfg.clientSecret) form.set('client_secret', this.cfg.clientSecret);
    const tokens = await this.getJson(doc.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (typeof tokens.id_token !== 'string') throw new OidcError('failed', 'no id_token');
    const expect = { issuer: this.cfg.issuer, clientId: this.cfg.clientId, nonce: tx.nonce };
    let claims: Claims;
    try {
      claims = checkIdToken(tokens.id_token, await this.jwks(doc, now, false), expect, now);
    } catch (e) {
      // The issuer may have rotated its keys: fetch them once more.
      if (!(e instanceof OidcError) || !/key|signature/.test(e.message)) throw e;
      claims = checkIdToken(tokens.id_token, await this.jwks(doc, now, true), expect, now);
    }

    if (doc.userinfo_endpoint && typeof tokens.access_token === 'string') {
      try {
        const info = await this.getJson(doc.userinfo_endpoint, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
        if (info.sub === claims.sub) claims = { ...info, ...claims, role: [...new Set([...asList(claims.role), ...asList(info.role)])] };
      } catch {
        // The ID token's claims are enough when userinfo doesn't answer.
      }
    }

    const access = staffAccess(this.cfg, claims, listed);
    if (!access) throw new OidcError('denied', 'not allowed by the staff rule');
    return { claims, idToken: tokens.id_token, access, superAdmin: isSuperAdmin(this.cfg, claims) };
  }

  /** Where the issuer should send people after signing out, or null. */
  async endSessionUrl(postLogout: string, idToken?: string): Promise<string | null> {
    const doc = await this.discover();
    if (!doc.end_session_endpoint) return null;
    const u = new URL(doc.end_session_endpoint);
    u.searchParams.set('client_id', this.cfg.clientId);
    u.searchParams.set('post_logout_redirect_uri', postLogout);
    if (idToken) u.searchParams.set('id_token_hint', idToken);
    return u.toString();
  }
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new OidcError('failed', 'answer too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
