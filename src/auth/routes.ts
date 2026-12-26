import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AccessList } from '../access.js';
import type { Config } from '../config.js';
import { ToolError } from '../errors.js';
import { OidcClient, OidcError, TRANSACTION_MINUTES, claimNames, displayName, newTransaction, type Transaction } from './oidc.js';
import {
  FLOW_COOKIE,
  ID_TOKEN_COOKIE,
  MAX_ID_TOKEN,
  RateLimiter,
  SESSION_COOKIE,
  createSession,
  readSession,
  seal,
  signingKey,
  unseal,
  type SessionUser,
} from './session.js';

/**
 * Supertext sign-in for the browser pages (/ui/<tool>), at /auth:
 *   GET  /auth/status     public: {mode: "oidc" | "off", user}
 *   GET  /auth/login      public: starts the sign-in (?next=/ui/<tool>)
 *   GET  /auth/callback   public: the Person Service sends people back here
 *   POST /auth/logout     ends the session here and at the Person Service
 *   GET  /auth/signed-out public: where the Person Service sends people after signing out
 * The page's data comes from /ui/<tool>/api/*, which needs the session cookie and the
 * X-Web-Stack-Atlas-UI header (see requireUiSession).
 */

export const UI_HEADER = 'x-web-stack-atlas-ui';

const MESSAGES: Record<string, string> = {
  denied: 'Your Supertext account isn’t allowed to use Web Stack Atlas. Ask an administrator for access.',
  failed: 'Signing in with Supertext didn’t work. Try again.',
  expired: 'The sign-in took too long or was started in another browser. Try again.',
  unavailable: 'Supertext’s login service can’t be reached right now. Try again in a moment.',
  busy: 'Too many sign-in attempts. Wait 15 minutes and try again.',
};

export interface AuthOptions {
  config: Config;
  fetch: typeof fetch;
  /** Where to go after signing in when no valid `next` was given. */
  defaultNext: string;
  /** The Access tab's list: lets more people in (without changing the list). */
  access?: AccessList;
}

export function authRoutes(options: AuthOptions): { routes: Hono; requireUiSession: MiddlewareHandler } {
  const { config } = options;
  const oidc = config.oidc;
  const client = oidc ? new OidcClient(oidc, options.fetch) : null;
  const base = config.publicUrl;
  const secure = base.startsWith('https://');
  const redirectUri = `${base}/auth/callback`;
  const signedOut = `${base}/auth/signed-out`;
  const attempts = new RateLimiter(30, 15 * 60_000);

  const cookie = (path: string, maxAge: number) => ({ httpOnly: true, secure, sameSite: 'Lax' as const, path, maxAge });
  const listed = (email: string) => options.access?.allows(email) ?? false;
  /** The signed-in person; someone let in by the list only while their entry is still there. */
  const user = (c: Context): SessionUser | null => {
    const u = oidc ? readSession(oidc.sessionSecret, getCookie(c, SESSION_COOKIE)) : null;
    if (u?.access === 'listed' && !listed(u.email ?? '')) return null;
    return u;
  };
  /** Only our own pages: /ui/<something>, no protocol-relative or encoded tricks. */
  const safeNext = (next: string | undefined) => (next && /^\/ui\/[a-z0-9-]+(?:\/[a-z0-9-]*)?$/.test(next) ? next : options.defaultNext);
  const back = (next: string, error: string) => `${base}${next}?signin=${error}`;

  const routes = new Hono();
  routes.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
  });

  routes.get('/status', (c) => {
    const u = user(c);
    return c.json({ mode: oidc ? 'oidc' : 'off', user: u ? { name: u.name ?? null, email: u.email ?? null, admin: !!u.superAdmin, superAdmin: !!u.superAdmin } : null, messages: MESSAGES });
  });

  routes.get('/login', async (c) => {
    const next = safeNext(c.req.query('next'));
    if (!oidc || !client) return c.redirect(`${base}${next}`, 303);
    const tx = newTransaction(next);
    try {
      const doc = await client.discover();
      setCookie(c, FLOW_COOKIE, seal(signingKey(oidc.sessionSecret, 'flow'), tx), cookie('/auth', TRANSACTION_MINUTES * 60));
      return c.redirect(client.authorizeUrl(doc, tx, redirectUri), 303);
    } catch (e) {
      console.warn(`Sign-in: the Person Service couldn't be reached (${e instanceof Error ? e.message : 'error'}).`);
      return c.redirect(back(next, 'unavailable'), 303);
    }
  });

  routes.get('/callback', async (c) => {
    if (!oidc || !client) return c.redirect(`${base}${options.defaultNext}`, 303);
    const raw = unseal(signingKey(oidc.sessionSecret, 'flow'), getCookie(c, FLOW_COOKIE)) as Partial<Transaction> | null;
    deleteCookie(c, FLOW_COOKIE, { path: '/auth', secure });
    const tx =
      raw && typeof raw.state === 'string' && typeof raw.nonce === 'string' && typeof raw.verifier === 'string' && typeof raw.exp === 'number'
        ? ({ ...raw, next: safeNext(raw.next) } as Transaction)
        : null;
    const next = tx?.next ?? options.defaultNext;
    const ip = (c.req.header('x-forwarded-for') ?? '').split(',')[0].trim() || 'direct';
    if (!attempts.take(ip)) return c.redirect(back(next, 'busy'), 303);
    if (!tx) return c.redirect(back(next, 'expired'), 303);
    try {
      const { claims, idToken, access, superAdmin } = await client.finish(tx, { code: c.req.query('code') ?? null, state: c.req.query('state') ?? null, error: c.req.query('error') ?? null }, redirectUri, listed);
      // Which fields the Person Service sends (names only, no values): helps when names or roles look wrong.
      console.log(`Sign-in: ${access}${superAdmin ? ', SuperAdmin' : ''}; claims ${claimNames(claims)}`);
      const session = createSession(oidc.sessionSecret, {
        sub: String(claims.sub),
        name: displayName(claims),
        email: typeof claims.email === 'string' ? claims.email : undefined,
        access,
        superAdmin,
      });
      setCookie(c, SESSION_COOKIE, session.value, cookie('/', session.maxAge));
      if (idToken.length <= MAX_ID_TOKEN) setCookie(c, ID_TOKEN_COOKIE, idToken, cookie('/auth', session.maxAge));
      return c.redirect(`${base}${next}`, 303);
    } catch (e) {
      const kind = e instanceof OidcError ? e.kind : 'failed';
      console.warn(`Sign-in ${kind === 'denied' ? 'refused' : 'failed'}: ${e instanceof Error ? e.message : 'error'}`);
      return c.redirect(back(next, kind), 303);
    }
  });

  routes.post('/logout', async (c) => {
    // A form on our own page: the browser sends Origin. Anything else is refused (no cross-site sign-out).
    const origin = c.req.header('origin');
    if (origin && origin !== new URL(base).origin) throw new ToolError(403, 'forbidden', 'Sign out from the Web Stack Atlas page.');
    const idToken = getCookie(c, ID_TOKEN_COOKIE);
    const signedIn = user(c);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure });
    deleteCookie(c, ID_TOKEN_COOKIE, { path: '/auth', secure });
    let target = signedOut;
    if (signedIn && client) {
      try {
        target = (await client.endSessionUrl(signedOut, idToken)) ?? signedOut;
      } catch {
        // The session here is gone either way.
      }
    }
    // The page signs out with fetch (its CSP form-action wouldn't allow a form to follow the
    // redirect to the Person Service) and navigates to the address itself.
    if (c.req.header(UI_HEADER) === '1') return c.json({ location: target });
    return c.redirect(target, 303);
  });

  routes.get('/signed-out', (c) => {
    c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    return c.html(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Signed out</title>
<body style="font:15px/1.5 'Helvetica Neue',Helvetica,Arial,sans-serif;max-width:420px;margin:72px auto;padding:0 16px;color:#1B2026;background:#F4F5F3">
<h1 style="font-size:24px">You’re signed out of Web Stack Atlas.</h1>
<p><a href="${options.defaultNext}" style="color:#1B2026">Sign in again</a></p></body></html>`);
  });

  /** For /ui/<tool>/api/*: a valid session, our own page (custom header) and, if sent, our own origin. */
  const requireUiSession: MiddlewareHandler = async (c, next) => {
    if (!oidc) throw new ToolError(404, 'not_found', 'Supertext sign-in isn’t set up.');
    const origin = c.req.header('origin');
    if (c.req.header(UI_HEADER) !== '1' || (origin && origin !== new URL(base).origin)) {
      throw new ToolError(403, 'forbidden', 'Only the Web Stack Atlas page can use this.');
    }
    const u = user(c);
    if (!u) throw new ToolError(401, 'signed_out', 'Sign in with your Supertext account.');
    // Looking is for everyone signed in; changing anything (runs, lists, the Access list) only for SuperAdmins.
    // The one exception: everyone creates and revokes their own API keys (app.ts checks whose key it is).
    const ownKeys = /\/api\/keys(?:\/revoke)?$/.test(new URL(c.req.url).pathname);
    if (!['GET', 'HEAD'].includes(c.req.method) && !u.superAdmin && !ownKeys) {
      throw new ToolError(403, 'superadmin_only', 'Only SuperAdmins can start scans or change lists and access.');
    }
    c.set('uiUser' as never, u as never);
    await next();
  };

  return { routes, requireUiSession };
}
