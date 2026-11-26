import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for Supertext's Person Service (OIDC), as in Supertext Plugin Health
 * (scripts/oidc-stand-in.mjs). Never in production: it signs in anyone.
 *
 * People: "ada" (Ada Muster, role Administrator: gets in, looks), "sue" (Sue Super, role
 * SuperAdmin: gets in, may change things) and "max" (Max Kunde, role Customer, refused).
 * GET /person/connect/authorize shows a page with them; with `auto` set,
 * it signs that person in at once (for tests and the smoke test). Authorization code flow
 * with PKCE (S256), RS256 ID tokens, userinfo with the role, end session.
 */

export const PEOPLE = {
  ada: { sub: '1001', name: 'Ada Muster', given_name: 'Ada', family_name: 'Muster', email: 'ada.muster@example.com', role: ['Administrator'] },
  max: { sub: '2002', name: 'Max Kunde', given_name: 'Max', family_name: 'Kunde', email: 'max.kunde@example.com', role: ['Customer'] },
  sue: { sub: '3003', name: 'Sue Super', given_name: 'Sue', family_name: 'Super', email: 'sue.super@example.com', role: ['SuperAdmin'] },
};
type Person = (typeof PEOPLE)['ada'];

export interface OidcStandIn {
  /** The issuer: <origin>/person */
  issuer: string;
  /** Who /connect/authorize signs in without a page (null: show the page). */
  auto: keyof typeof PEOPLE | null;
  /** Requests received (method and path only). */
  log: string[];
  close(): Promise<void>;
}

export async function startOidcStandIn(options: { port?: number; auto?: keyof typeof PEOPLE | null } = {}): Promise<OidcStandIn> {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'stand-in', use: 'sig', alg: 'RS256' };
  const codes = new Map<string, { person: Person; clientId: string; redirectUri: string; nonce: string; challenge: string }>();
  const tokens = new Map<string, Person>();
  const log: string[] = [];
  let issuer = '';

  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const idToken = (clientId: string, person: Person, nonce: string) => {
    const now = Math.floor(Date.now() / 1000);
    const data = `${b64({ alg: 'RS256', kid: 'stand-in', typ: 'JWT' })}.${b64({ iss: issuer, aud: clientId, sub: person.sub, nonce, iat: now, exp: now + 300, name: person.name, email: person.email })}`;
    return `${data}.${sign('sha256', Buffer.from(data), privateKey).toString('base64url')}`;
  };
  const send = (res: ServerResponse, status: number, body: unknown, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(type === 'application/json' ? JSON.stringify(body) : String(body));
  };
  const readBody = async (req: IncomingMessage) => {
    let s = '';
    for await (const c of req) s += c;
    return new URLSearchParams(s);
  };
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

  const approve = (res: ServerResponse, q: URLSearchParams, person: Person | undefined) => {
    const redirect = q.get('redirect_uri');
    if (!person || !redirect || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) return send(res, 400, { error: 'invalid_request' });
    const code = randomBytes(16).toString('base64url');
    codes.set(code, { person, clientId: q.get('client_id') ?? '', redirectUri: redirect, nonce: q.get('nonce') ?? '', challenge: q.get('code_challenge') ?? '' });
    const back = new URL(redirect);
    back.searchParams.set('code', code);
    back.searchParams.set('state', q.get('state') ?? '');
    res.writeHead(302, { Location: back.toString() });
    res.end();
  };

  const state: OidcStandIn = {
    issuer: '',
    auto: options.auto ?? null,
    log,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', issuer);
    log.push(`${req.method} ${url.pathname}`);
    const path = url.pathname.replace(/^\/person/, '');
    if (path === '/.well-known/openid-configuration') {
      return send(res, 200, {
        issuer,
        authorization_endpoint: `${issuer}/connect/authorize`,
        token_endpoint: `${issuer}/connect/token`,
        userinfo_endpoint: `${issuer}/connect/userinfo`,
        end_session_endpoint: `${issuer}/connect/endsession`,
        jwks_uri: `${issuer}/.well-known/openid-configuration/jwks`,
        code_challenge_methods_supported: ['S256'],
      });
    }
    if (path === '/.well-known/openid-configuration/jwks') return send(res, 200, { keys: [jwk] });
    if (path === '/connect/authorize' && req.method === 'GET') {
      if (state.auto) return approve(res, url.searchParams, PEOPLE[state.auto]);
      const hidden = [...url.searchParams].map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
      return send(res, 200, `<!doctype html><meta charset="utf-8"><title>Supertext login (stand-in)</title><form method="post">${hidden}
<button name="person" value="ada">Ada Muster (Administrator)</button> <button name="person" value="sue">Sue Super (SuperAdmin)</button> <button name="person" value="max">Max Kunde (Customer)</button></form>`, 'text/html; charset=utf-8');
    }
    if (path === '/connect/authorize' && req.method === 'POST') {
      const f = await readBody(req);
      return approve(res, f, PEOPLE[f.get('person') as keyof typeof PEOPLE]);
    }
    if (path === '/connect/token' && req.method === 'POST') {
      const f = await readBody(req);
      const c = codes.get(f.get('code') ?? '');
      codes.delete(f.get('code') ?? '');
      const verifier = f.get('code_verifier') ?? '';
      if (!c || c.clientId !== f.get('client_id') || c.redirectUri !== f.get('redirect_uri') || createHash('sha256').update(verifier).digest('base64url') !== c.challenge) {
        return send(res, 400, { error: 'invalid_grant' });
      }
      const access = randomBytes(16).toString('base64url');
      tokens.set(access, c.person);
      return send(res, 200, { id_token: idToken(c.clientId, c.person, c.nonce), access_token: access, token_type: 'Bearer', expires_in: 300 });
    }
    if (path === '/connect/userinfo') {
      const person = tokens.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
      return person ? send(res, 200, person) : send(res, 401, { error: 'invalid_token' });
    }
    if (path === '/connect/endsession') {
      const back = url.searchParams.get('post_logout_redirect_uri');
      res.writeHead(back ? 302 : 200, back ? { Location: back } : { 'Content-Type': 'text/plain' });
      return res.end(back ? '' : 'Signed out.');
    }
    send(res, 404, { error: 'not_found' });
  });
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, '127.0.0.1', () => resolve()));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}/person`;
  state.issuer = issuer;
  return state;
}
