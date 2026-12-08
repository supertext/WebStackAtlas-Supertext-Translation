import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { AccessList, normalizeEntry } from '../src/access.js';
import { Activity } from '../src/activity.js';
import { createApp } from '../src/app.js';
import { checkIdToken, claimNames, displayName, isStaff, OidcError } from '../src/auth/oidc.js';
import { loadConfig } from '../src/config.js';
import { createWebStackAtlas } from '../src/scan/index.js';
import { MemoryScanStore } from '../src/scan/store.js';
import { startOidcStandIn, type OidcStandIn } from './standin/oidc.js';

const PUBLIC = 'https://scan.example';
const SECRET = 'x'.repeat(40);

describe('sign-in settings', () => {
  const base = { OIDC_ISSUER: 'https://www.supertext.com/person', OIDC_CLIENT_ID: 'Supertext.PluginHealth.Admin.UI', SESSION_SECRET: SECRET };
  it('is off without issuer and client id', () => {
    expect(loadConfig({}).oidc).toBeNull();
  });
  it('reads the settings with Plugin Health’s defaults', () => {
    const c = loadConfig({ ...base, OIDC_ALLOWED_EMAILS: 'Ada@Supertext.com, @supertext.ch' });
    expect(c.oidc).toMatchObject({ clientId: 'Supertext.PluginHealth.Admin.UI', scopes: 'openid profile email custom.profile', allowedRoles: ['administrator'], allowedEmails: ['ada@supertext.com', '@supertext.ch'], clientSecret: null });
  });
  it.each([
    [{ OIDC_ISSUER: 'https://x' }, /both/],
    [{ SESSION_SECRET: 'short' }, /32 characters/],
    [{ OIDC_ISSUER: 'http://www.supertext.com/person' }, /https/],
    [{ OIDC_SCOPES: 'profile' }, /openid/],
    [{ OIDC_ALLOWED_ROLES: '' }, /Nobody/],
    [{ NODE_ENV: 'production', OIDC_ISSUER: 'http://127.0.0.1:1/person' }, /https/],
    [{ NODE_ENV: 'production', PUBLIC_URL: 'http://scan.example' }, /PUBLIC_URL/],
  ])('refuses %j', (extra, error) => {
    const env: Record<string, string> = { ...base, ...extra };
    if ('OIDC_ISSUER' in extra && extra.OIDC_ISSUER === 'https://x') delete env.OIDC_CLIENT_ID;
    expect(() => loadConfig(env)).toThrow(error);
  });
});

describe('ID token and staff rule', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig' };
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Date.now();
  const token = (claims: Record<string, unknown>, key = privateKey) => {
    const data = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: 'https://i/person', aud: 'c', sub: '1', nonce: 'n', exp: Math.floor(now / 1000) + 60, ...claims })}`;
    return `${data}.${sign('sha256', Buffer.from(data), key).toString('base64url')}`;
  };
  const expect_ = { issuer: 'https://i/person', clientId: 'c', nonce: 'n' };
  it('accepts a good token', () => {
    expect(checkIdToken(token({}), [jwk], expect_, now).sub).toBe('1');
  });
  it.each([
    [{ aud: 'other' }, /audience/],
    [{ nonce: 'x' }, /nonce/],
    [{ iss: 'https://evil/person' }, /issuer/],
    [{ exp: Math.floor(now / 1000) - 3600 }, /expired/],
    [{ aud: ['c', 'd'] }, /azp/],
  ])('refuses %j', (claims, error) => {
    expect(() => checkIdToken(token(claims), [jwk], expect_, now)).toThrow(error);
  });
  it('refuses another key and alg none', () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    expect(() => checkIdToken(token({}, other), [jwk], expect_, now)).toThrow(/signature/);
    const none = `${b64({ alg: 'none' })}.${b64({ iss: 'https://i/person', aud: 'c', sub: '1', nonce: 'n' })}.`;
    expect(() => checkIdToken(none, [jwk], expect_, now)).toThrow(OidcError);
  });
  it('takes a real name, never an address, and logs only the names of the claims', () => {
    expect(displayName({ name: 'remy.blaettler@supertext.com', given_name: 'Remy', family_name: 'Blättler' })).toBe('Remy Blättler');
    expect(displayName({ name: 'remy.blaettler@supertext.com', FirstName: 'Remy', LastName: 'Blättler' })).toBe('Remy Blättler');
    expect(displayName({ name: 'Remy Blättler', email: 'remy@x.ch' })).toBe('Remy Blättler');
    expect(displayName({ name: 'remy@x.ch', preferred_username: 'remy@x.ch', email: 'remy@x.ch' })).toBeUndefined();
    expect(claimNames({ sub: '1', email: 'remy@x.ch', role: ['SuperAdmin'], 'bad key with spaces': 1 })).toBe('email, role, sub');
  });

  it('lets in the Administrator role or allowed, verified addresses', () => {
    const cfg = { allowedRoles: ['administrator'], allowedEmails: ['@supertext.com'] };
    expect(isStaff(cfg, { role: ['Customer', 'Administrator'] })).toBe(true);
    expect(isStaff(cfg, { role: 'Customer', email: 'a@supertext.com' })).toBe(true);
    expect(isStaff(cfg, { role: 'Customer', email: 'a@supertext.com', email_verified: false })).toBe(false);
    expect(isStaff(cfg, { role: 'Customer', email: 'a@supertext.com.evil.io' })).toBe(false);
  });
});

// ---------------------------------------------------------------------------------

let standIns: OidcStandIn[] = [];
afterEach(async () => {
  for (const s of standIns) await s.close();
  standIns = [];
});

async function rig(auto: 'ada' | 'max' = 'ada', env: Record<string, string> = {}, access = new AccessList(), activity = new Activity({ console: false })) {
  const idp = await startOidcStandIn({ auto });
  standIns.push(idp);
  const config = loadConfig({
    PUBLIC_URL: PUBLIC,
    OIDC_ISSUER: idp.issuer,
    OIDC_CLIENT_ID: 'Supertext.PluginHealth.Admin.UI',
    SESSION_SECRET: SECRET,
    ...env,
  });
  const app = createApp({
    config,
    scan: createWebStackAtlas({ store: new MemoryScanStore() }),
    access,
    activity,
  });
  /** A tiny browser: keeps cookies per path prefix, doesn't follow redirects. */
  const jar = new Map<string, { value: string; path: string }>();
  const cookieHeader = (path: string) =>
    [...jar].filter(([, c]) => path.startsWith(c.path)).map(([n, c]) => `${n}=${c.value}`).join('; ');
  const request = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url, PUBLIC);
    const headers = new Headers(init.headers);
    const cookies = cookieHeader(u.pathname);
    if (cookies) headers.set('cookie', cookies);
    const res = await app.request(u.pathname + u.search, { ...init, headers });
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(';');
      const [name, ...rest] = pair.split('=');
      const path = attrs.map((a) => a.trim()).find((a) => a.toLowerCase().startsWith('path='))?.slice(5) ?? '/';
      const maxAge = attrs.map((a) => a.trim()).find((a) => a.toLowerCase().startsWith('max-age='));
      if (rest.join('=') === '' || maxAge === 'Max-Age=0') jar.delete(name.trim());
      else jar.set(name.trim(), { value: rest.join('='), path });
    }
    return res;
  };
  /** Runs the whole sign-in: service → Person Service (stand-in) → service. */
  const signIn = async (next = '/ui/web-stack-atlas') => {
    const start = await request(`/auth/login?next=${encodeURIComponent(next)}`);
    expect(start.status).toBe(303);
    const authorize = start.headers.get('location') ?? '';
    const idpAnswer = await fetch(authorize, { redirect: 'manual' });
    const callback = idpAnswer.headers.get('location') ?? '';
    expect(callback.startsWith(`${PUBLIC}/auth/callback?`)).toBe(true);
    return request(callback);
  };
  return { idp, app, jar, request, signIn, access, activity };
}

const ui = { 'X-Web-Stack-Atlas-UI': '1' };

describe('Supertext sign-in', () => {
  it('signs in an Administrator with PKCE and lets the page use its API', async () => {
    const r = await rig('ada');
    const start = await r.request('/auth/login?next=/ui/web-stack-atlas');
    const authorize = new URL(start.headers.get('location') ?? '');
    expect(authorize.origin + authorize.pathname).toBe(`${r.idp.issuer}/connect/authorize`);
    expect(authorize.searchParams.get('client_id')).toBe('Supertext.PluginHealth.Admin.UI');
    expect(authorize.searchParams.get('redirect_uri')).toBe(`${PUBLIC}/auth/callback`);
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorize.searchParams.get('scope')).toBe('openid profile email custom.profile');
    r.jar.clear();

    const done = await r.signIn();
    expect(done.status).toBe(303);
    expect(done.headers.get('location')).toBe(`${PUBLIC}/ui/web-stack-atlas`);
    const sessionCookie = done.headers.getSetCookie().find((c) => c.startsWith('web_stack_atlas_session='));
    expect(sessionCookie).toMatch(/HttpOnly/i);
    expect(sessionCookie).toMatch(/Secure/i);
    expect(sessionCookie).toMatch(/SameSite=Lax/i);
    // The session holds who signed in, nothing else (no token).
    const payload = JSON.parse(Buffer.from((sessionCookie ?? '').split('=')[1].split('.')[1], 'base64url').toString('utf8'));
    expect(Object.keys(payload).sort()).toEqual(['access', 'email', 'exp', 'name', 'sub', 'via']);
    expect(payload.access).toBe('admin');

    const status = await (await r.request('/auth/status')).json();
    expect(status).toMatchObject({ mode: 'oidc', user: { name: 'Ada Muster', email: 'ada.muster@example.com' } });
    expect((await r.request('/ui/web-stack-atlas/api/settings', { headers: ui })).status).toBe(200);
    // The activity log comes through the page API too (session + header).
    expect((await r.request('/ui/web-stack-atlas/api/activity', { headers: ui })).status).toBe(200);
    expect((await r.request('/ui/web-stack-atlas/api/activity')).status).toBe(403);
    // Without the page's header or from another origin: no.
    expect((await r.request('/ui/web-stack-atlas/api/settings')).status).toBe(403);
    expect((await r.request('/ui/web-stack-atlas/api/settings', { headers: { ...ui, Origin: 'https://evil.example' } })).status).toBe(403);
    // The page's own POSTs carry its origin (referrer policy same-origin, not no-referrer: that sends "Origin: null").
    const page = await r.request('/ui/web-stack-atlas');
    expect(page.headers.get('referrer-policy')).toBe('same-origin');
    // Ada (Administrator) looks; changing anything needs the SuperAdmin role.
    const startScan = () => r.request('/ui/web-stack-atlas/api/jobs', { method: 'POST', headers: { ...ui, Origin: PUBLIC, 'Content-Type': 'application/json' }, body: JSON.stringify({ list: 'tranco', trial: 1 }) });
    const refused = await startScan();
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe('superadmin_only');
    expect((await r.request('/ui/web-stack-atlas/api/lists/tranco/refresh', { method: 'POST', headers: { ...ui, Origin: PUBLIC } })).status).toBe(403);
    expect((await r.request('/ui/web-stack-atlas/api/jobs/x', { method: 'DELETE', headers: { ...ui, Origin: PUBLIC } })).status).toBe(403);
    expect((await (await r.request('/auth/status')).json()).user).toMatchObject({ superAdmin: false, admin: false });
    // Sue (SuperAdmin, without Administrator) gets in and may change things.
    r.jar.clear();
    r.idp.auto = 'sue';
    const sue = await r.signIn();
    expect(sue.headers.get('location')).toBe(`${PUBLIC}/ui/web-stack-atlas`);
    const suePayload = JSON.parse(Buffer.from((sue.headers.getSetCookie().find((c) => c.startsWith('web_stack_atlas_session=')) ?? '').split('=')[1].split('.')[1], 'base64url').toString('utf8'));
    expect(suePayload.superAdmin).toBe(true);
    expect((await (await r.request('/auth/status')).json()).user).toMatchObject({ name: 'Sue Super', superAdmin: true });
    expect((await startScan()).status).toBe(400); // reached the tool: the list doesn't exist yet
    expect((await r.request('/ui/web-stack-atlas/api/jobs', { method: 'POST', headers: { ...ui, Origin: 'null' } })).status).toBe(403);
    // There is no token API.
    expect((await r.request('/v1/web-stack-atlas/settings')).status).toBe(404);
  });

  it('refuses people without the Administrator role', async () => {
    const r = await rig('max');
    const done = await r.signIn();
    expect(done.headers.get('location')).toBe(`${PUBLIC}/ui/web-stack-atlas?signin=denied`);
    expect(r.jar.has('web_stack_atlas_session')).toBe(false);
    expect((await r.request('/ui/web-stack-atlas/api/settings', { headers: ui })).status).toBe(401);
    expect((await r.request('/ui/web-stack-atlas/api/activity', { headers: ui })).status).toBe(401);
  });

  it('lets in an allowed address without the role', async () => {
    const r = await rig('max', { OIDC_ALLOWED_EMAILS: 'max.kunde@example.com' });
    expect((await r.signIn()).headers.get('location')).toBe(`${PUBLIC}/ui/web-stack-atlas`);
  });

  it('lets in people on the Access list, who can’t change it and are signed out when removed', async () => {
    const r = await rig('ada');
    const json = { ...ui, Origin: PUBLIC, 'Content-Type': 'application/json' };
    // Ada (Administrator) can't see or change the list.
    await r.signIn();
    expect((await (await r.request('/auth/status')).json()).user.admin).toBe(false);
    expect((await r.request('/ui/web-stack-atlas/api/access', { headers: ui })).status).toBe(403);
    expect((await r.request('/ui/web-stack-atlas/api/access', { method: 'POST', headers: json, body: JSON.stringify({ entry: '@example.com' }) })).status).toBe(403);
    // Sue (SuperAdmin) manages it.
    r.jar.clear();
    r.idp.auto = 'sue';
    await r.signIn();
    expect((await (await r.request('/auth/status')).json()).user.admin).toBe(true);
    const listed = await r.request('/ui/web-stack-atlas/api/access', { headers: ui });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toMatchObject({ entries: [], settings: { roles: ['administrator'], superAdminRoles: ['superadmin'], emails: [] }, signIn: true });
    expect((await r.request('/ui/web-stack-atlas/api/access', { method: 'POST', headers: json, body: JSON.stringify({ entry: 'not an address' }) })).status).toBe(400);
    const added = await r.request('/ui/web-stack-atlas/api/access', { method: 'POST', headers: json, body: JSON.stringify({ entry: ' Max.Kunde@Example.com ' }) });
    expect(added.status).toBe(200);
    expect((await added.json()).entries).toMatchObject([{ entry: 'max.kunde@example.com', addedBy: 'Sue Super' }]);
    // The activity log says who changed the list, never the address.
    const log = (await r.activity.recent()).entries.map((e) => e.message).join('\n');
    expect(log).toContain('Sue Super added an address to the access list');
    expect(log).not.toContain('max.kunde');
    // Without the page's header the list stays closed.
    expect((await r.request('/ui/web-stack-atlas/api/access')).status).toBe(403);

    // Max (no role) gets in through the list, uses the page, but can't see or change the list.
    r.jar.clear();
    r.idp.auto = 'max';
    expect((await r.signIn()).headers.get('location')).toBe(`${PUBLIC}/ui/web-stack-atlas`);
    expect((await (await r.request('/auth/status')).json()).user.admin).toBe(false);
    expect((await r.request('/ui/web-stack-atlas/api/settings', { headers: ui })).status).toBe(200);
    expect((await r.request('/ui/web-stack-atlas/api/access', { headers: ui })).status).toBe(403);
    expect((await r.request('/ui/web-stack-atlas/api/access', { method: 'POST', headers: json, body: JSON.stringify({ entry: '@example.com' }) })).status).toBe(403);

    // Removing the entry ends Max's session at the next request.
    await r.access.remove('max.kunde@example.com');
    expect((await r.request('/ui/web-stack-atlas/api/settings', { headers: ui })).status).toBe(401);
    expect((await (await r.request('/auth/status')).json()).user).toBeNull();
    // A domain lets everyone there in.
    await r.access.add('@example.com', 'test');
    r.jar.clear();
    expect((await r.signIn()).headers.get('location')).toBe(`${PUBLIC}/ui/web-stack-atlas`);
  });

  it('only takes addresses and @domains on the Access list', () => {
    expect(normalizeEntry('Ada@Supertext.com')).toBe('ada@supertext.com');
    expect(normalizeEntry('@supertext.ch')).toBe('@supertext.ch');
    for (const bad of ['', 'supertext.com', '@', 'a@b', '@x', 'a b@c.ch', '*@supertext.com', 42, null, `${'a'.repeat(200)}@x.ch`]) expect(normalizeEntry(bad)).toBeNull();
  });

  it('refuses a callback without the sign-in cookie or with another state', async () => {
    const r = await rig('ada');
    const start = await r.request('/auth/login');
    const callback = (await fetch(start.headers.get('location') ?? '', { redirect: 'manual' })).headers.get('location') ?? '';
    const tampered = callback.replace(/state=[^&]+/, 'state=forged');
    expect((await r.request(tampered)).headers.get('location')).toContain('signin=failed');
    r.jar.clear();
    expect((await r.request(callback)).headers.get('location')).toContain('signin=expired');
  });

  it('only sends people back to the service’s own pages', async () => {
    const r = await rig('ada');
    for (const next of ['https://evil.example/', '//evil.example', '/ui/../auth', '/health']) {
      r.jar.clear();
      expect((await r.signIn(next)).headers.get('location')).toBe(`${PUBLIC}/ui/web-stack-atlas`);
    }
  });

  it('signs out here and at the Person Service', async () => {
    const r = await rig('ada');
    await r.signIn();
    expect((await r.request('/auth/logout', { method: 'POST', headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    const out = await r.request('/auth/logout', { method: 'POST', headers: { Origin: PUBLIC } });
    const end = new URL(out.headers.get('location') ?? '');
    expect(end.origin + end.pathname).toBe(`${r.idp.issuer}/connect/endsession`);
    expect(end.searchParams.get('post_logout_redirect_uri')).toBe(`${PUBLIC}/auth/signed-out`);
    expect(end.searchParams.get('client_id')).toBe('Supertext.PluginHealth.Admin.UI');
    expect(end.searchParams.get('id_token_hint')).toBeTruthy();
    expect(r.jar.has('web_stack_atlas_session')).toBe(false);
    expect((await r.request('/ui/web-stack-atlas/api/settings', { headers: ui })).status).toBe(401);
    expect((await r.request('/auth/signed-out')).status).toBe(200);

    // The page signs out with fetch and gets the address as JSON (its CSP blocks a form from following the redirect).
    await r.signIn();
    const viaPage = await r.request('/auth/logout', { method: 'POST', headers: { ...ui, Origin: PUBLIC } });
    expect(new URL(((await viaPage.json()) as { location: string }).location).pathname).toBe('/person/connect/endsession');
    expect(r.jar.has('web_stack_atlas_session')).toBe(false);
  });

  it('without sign-in settings the page API is off', async () => {
    const app = createApp({ config: loadConfig({}), scan: createWebStackAtlas({ store: new MemoryScanStore() }) });
    expect(await (await app.request('/auth/status')).json()).toMatchObject({ user: null });
    expect((await app.request('/ui/web-stack-atlas/api/settings', { headers: ui })).status).toBe(404);
    expect((await app.request('/auth/login')).headers.get('location')).toBe('http://localhost:8080/ui/web-stack-atlas');
  });
});
