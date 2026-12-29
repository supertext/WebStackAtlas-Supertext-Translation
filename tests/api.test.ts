import { afterEach, describe, expect, it } from 'vitest';
import { AccessList } from '../src/access.js';
import { Activity } from '../src/activity.js';
import { createApp } from '../src/app.js';
import { ApiKeys, hashKey } from '../src/keys.js';
import type { SiteFetcher } from '../src/scan/http.js';
import { createWebStackAtlas } from '../src/scan/index.js';
import { MemoryScanStore } from '../src/scan/store.js';
import { startScanStandIn, type ScanStandIn } from './standin/scan.js';
import { API, AUTH, testConfig, uiHeaders } from './helpers.js';

const page = (html: string, url: string, headers: Record<string, string> = {}) => ({ html, url, status: 200, headers, cookies: [] });
const SITES: Record<string, ReturnType<typeof page>> = {
  'https://wp.ch/': page('<html lang="de"><title>WP</title><meta name="generator" content="WordPress 6.6"><div data-reactroot=""></div></html>', 'https://wp.ch/', { server: 'nginx/1.31.8' }),
  'https://plain.ch/': page('<html data-wf-site="abc" lang="en"><title>Flow</title><meta content="Webflow" name="generator"></html>', 'https://plain.ch/', { server: 'cloudflare' }),
};
const fakeSites: SiteFetcher = async (url) => SITES[url] ?? null;

let standIns: ScanStandIn[] = [];
afterEach(async () => {
  for (const s of standIns) await s.close();
  standIns = [];
});

async function rig(env: Record<string, string> = {}) {
  const standIn = await startScanStandIn();
  standIns.push(standIn);
  const config = testConfig({ SCAN_BASE_URL_FOR_TESTS: standIn.url, SCAN_DNS: 'doh', PUBLIC_URL: 'https://www.webstackatlas.example', ...env });
  const store = new MemoryScanStore();
  const activity = new Activity({ console: false });
  const access = new AccessList();
  const keys = new ApiKeys();
  const app = createApp({ config, scan: createWebStackAtlas({ store, fetchSite: fakeSites, saveEveryMs: 0, retryWaitsMs: [1, 1] }), activity, access, keys });
  const ui = (path: string, body?: unknown, headers: Record<string, string> = AUTH) =>
    Promise.resolve(app.request(API + path, body === undefined ? { headers } : { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  const call = (path: string, key: string | null, init: RequestInit = {}) =>
    Promise.resolve(app.request('/api/v1' + path, { ...init, headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...((init.headers as Record<string, string>) ?? {}) } }));
  const newKey = async (headers: Record<string, string> = AUTH, name = 'CRM sync') => {
    const res = await ui('/keys', { name, days: 30 }, headers);
    expect(res.status).toBe(200);
    return ((await res.json()) as { key: string }).key;
  };
  return { standIn, store, activity, access, keys, app, ui, call, newKey };
}

const errorCode = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe('API documentation', () => {
  it('serves the docs page and the OpenAPI file without signing in', async () => {
    const r = await rig();
    expect((await r.app.request('/api')).headers.get('location')).toBe('/api/docs');
    const res = await r.app.request('/api/docs');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    const html = await res.text();
    expect(html).not.toMatch(/<script/);
    expect(html).not.toMatch(/ style="/);
    for (const p of ['GET /domains/{domain}', 'POST /scans', 'GET /technologies', 'POST /runs', 'runs_not_allowed', 'key_in_url']) expect(html).toContain(p);
    const spec = (await (await r.app.request('/api/v1/openapi.json')).json()) as { openapi: string; servers: { url: string }[]; paths: Record<string, unknown> };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.servers[0].url).toBe('https://www.webstackatlas.example/api/v1');
    expect(Object.keys(spec.paths)).toEqual(['/domains/{domain}', '/scans', '/runs', '/runs/{id}', '/runs/{id}/stop', '/technologies']);
  });
});

describe('API keys', () => {
  it('lets everyone signed in create and revoke their own keys; SuperAdmins see and revoke all', async () => {
    const r = await rig();
    const bob = uiHeaders({ sub: 'bob', name: 'Bob', email: 'bob@supertext.com', superAdmin: false });
    const created = await r.ui('/keys', { name: 'Bob’s script', days: 90 }, bob);
    expect(created.status).toBe(200);
    const data = (await created.json()) as { key: string; keys: { id: string; prefix: string; name: string }[]; all?: unknown };
    expect(data.key).toMatch(/^wsa_[A-Za-z0-9_-]{43}$/);
    expect(data.keys).toHaveLength(1);
    expect(data.keys[0].prefix).toBe(data.key.slice(0, 12));
    expect(data.all).toBeUndefined(); // not a SuperAdmin
    expect(JSON.stringify(data.keys)).not.toContain(data.key);
    expect(JSON.stringify(data.keys)).not.toContain(hashKey(data.key));
    // Listing again never shows the key.
    const listed = (await (await r.ui('/keys', undefined, bob)).json()) as Record<string, unknown>;
    expect(listed.key).toBeUndefined();
    // Someone else can't revoke it; a SuperAdmin sees it and can.
    const carol = uiHeaders({ sub: 'carol', name: 'Carol', email: 'carol@supertext.com', superAdmin: false });
    expect((await r.ui('/keys/revoke', { id: data.keys[0].id }, carol)).status).toBe(404);
    const admin = (await (await r.ui('/keys')).json()) as { keys: unknown[]; all: { id: string; owner: { name: string } }[] };
    expect(admin.keys).toHaveLength(0);
    expect(admin.all.map((k) => k.owner.name)).toEqual(['Bob']);
    expect((await r.ui('/keys/revoke', { id: data.keys[0].id })).status).toBe(200);
    expect((await r.call('/technologies', data.key)).status).toBe(401);
    // The activity log names the key and who, never the key itself.
    const log = JSON.stringify(await r.activity.recent({ limit: 50 }));
    expect(log).toContain('created the API key “Bob’s script”');
    expect(log).toContain('revoked Bob’s API key');
    expect(log).not.toContain(data.key);
  });

  it('checks names, durations and the number of keys', async () => {
    const r = await rig();
    expect(await errorCode(await r.ui('/keys', { name: '', days: 30 }))).toBe('bad_key_name');
    expect(await errorCode(await r.ui('/keys', { name: 'x', days: 7 }))).toBe('bad_key_days');
    for (let i = 0; i < 10; i++) await r.newKey(AUTH, `k${i}`);
    expect(await errorCode(await r.ui('/keys', { name: 'one more', days: 30 }))).toBe('too_many_keys');
    // Key routes are the page's: without its header they are refused.
    expect((await r.app.request(API + '/keys', { headers: { cookie: AUTH.cookie } })).status).toBe(403);
  });

  it('expires keys and stores only their hash', async () => {
    const keys = new ApiKeys();
    const owner = { sub: 'ada', name: 'Ada', email: 'ada@supertext.com', access: 'admin' as const };
    const { key, info } = await keys.create({ name: 'short', days: 30 }, owner, Date.parse('2026-12-01T00:00:00Z'));
    expect(keys.find(key, Date.parse('2026-12-30T00:00:00Z'))?.id).toBe(info.id);
    expect(keys.find(key, Date.parse('2026-12-31T00:00:01Z'))).toBeNull();
    expect(keys.find('wsa_' + 'a'.repeat(43))).toBeNull();
    expect(keys.find('not a key')).toBeNull();
    expect(JSON.stringify(keys.list())).not.toContain(key);
  });
});

describe('API /api/v1', () => {
  it('needs a key in the Authorization header, never in the address or a session', async () => {
    const r = await rig();
    const key = await r.newKey();
    const none = await r.call('/technologies', null);
    expect(none.status).toBe(401);
    expect(none.headers.get('www-authenticate')).toContain('Bearer');
    expect(await errorCode(none)).toBe('no_key');
    expect(await errorCode(await r.call('/technologies', 'wsa_' + 'x'.repeat(43)))).toBe('bad_key');
    expect(await errorCode(await r.call(`/technologies?api_key=${key}`, null))).toBe('key_in_url');
    expect(await errorCode(await r.call(`/technologies?token=${key}`, key))).toBe('key_in_url');
    // The page's session isn't a key.
    expect((await r.app.request('/api/v1/technologies', { headers: AUTH })).status).toBe(401);
    const ok = await r.call('/technologies', key);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    const { technologies } = (await ok.json()) as { technologies: { id: string; category: string; contextOnly: boolean }[] };
    const byId = new Map(technologies.map((t) => [t.id, t]));
    expect(byId.get('webflow')).toMatchObject({ category: 'cms', contextOnly: false });
    expect(byId.get('nginx')).toMatchObject({ category: 'server', contextOnly: true });
    expect(byId.get('react')).toMatchObject({ category: 'frontend', contextOnly: true });
  });

  it('scans a domain that is on no list without storing it, and answers 404 for its look-up', async () => {
    const r = await rig();
    const key = await r.newKey();
    expect(await errorCode(await r.call('/domains/plain.ch', key))).toBe('not_scanned');
    expect(await errorCode(await r.call('/domains/not a domain', key))).toBe('bad_domain');
    const res = await r.call('/scans', key, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ domain: 'https://www.plain.ch/en/' }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { domain: string; stored: boolean; found: boolean; systems: { id: string; evidence: string[] }[]; title: string };
    expect(body).toMatchObject({ domain: 'plain.ch', stored: false, found: true, title: 'Flow' });
    expect(body.systems.map((s) => s.id)).toEqual(['webflow', 'cloudflare']);
    expect(body.systems[0].evidence.join(' ')).toContain('Webflow');
    expect(await errorCode(await r.call('/domains/plain.ch', key))).toBe('not_scanned');
    expect(await errorCode(await r.call('/scans', key, { method: 'POST', body: '{"domain": 1}' }))).toBe('bad_domain');
  });

  it('scans a known domain, stores it, and looks it up with evidence, languages and context', async () => {
    const r = await rig();
    expect((await r.ui('/lists/tranco/refresh', {})).status).toBe(202);
    for (let i = 0; i < 500 && !(await r.store.knownDomain('wp.ch')); i++) await new Promise((res) => setTimeout(res, 20));
    const key = await r.newKey();
    const scanned = (await (await r.call('/scans', key, { method: 'POST', body: JSON.stringify({ domain: 'wp.ch' }) })).json()) as { stored: boolean };
    expect(scanned.stored).toBe(true);
    const res = await r.call('/domains/wp.ch', key);
    expect(res.status).toBe(200);
    const site = (await res.json()) as { found: boolean; scannedAt: string; languages: string[]; systems: { id: string; contextOnly: boolean; plugin: string | null; evidence: string[] }[] };
    expect(site.found).toBe(true);
    expect(Date.parse(site.scannedAt)).toBeGreaterThan(0);
    expect(site.languages).toContain('de');
    const ids = site.systems.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(['wordpress', 'react', 'nginx']));
    expect(site.systems.find((s) => s.id === 'nginx')).toMatchObject({ contextOnly: true, plugin: null });
    expect(site.systems.find((s) => s.id === 'nginx')!.evidence[0]).toContain('nginx/1.31.8');
  });

  it('limits scans per key and hour', async () => {
    const r = await rig({ API_SCANS_PER_HOUR: '1' });
    const key = await r.newKey();
    const scan = () => r.call('/scans', key, { method: 'POST', body: JSON.stringify({ domain: 'plain.ch' }) });
    expect((await scan()).status).toBe(200);
    const second = await scan();
    expect(second.status).toBe(429);
    expect(await errorCode(second)).toBe('rate_limited');
    // Another key has its own limit.
    expect((await r.call('/scans', await r.newKey(AUTH, 'other'), { method: 'POST', body: JSON.stringify({ domain: 'plain.ch' }) })).status).toBe(200);
  });

  it('lets a SuperAdmin create a key without the hourly limits', async () => {
    const r = await rig({ API_SCANS_PER_HOUR: '1', API_REQUESTS_PER_HOUR: '3' });
    const bob = uiHeaders({ sub: 'bob', name: 'Bob', email: 'bob@supertext.com', superAdmin: false });
    const refused = await r.ui('/keys', { name: 'Bulk', days: 30, unlimited: true }, bob);
    expect(refused.status).toBe(403);
    expect(await errorCode(refused)).toBe('superadmin_only');
    const created = (await (await r.ui('/keys', { name: 'Bulk', days: 30, unlimited: true })).json()) as { key: string; created: { unlimited: boolean } };
    expect(created.created.unlimited).toBe(true);
    const listed = (await (await r.ui('/keys')).json()) as { keys: { name: string; unlimited: boolean }[] };
    expect(listed.keys.find((k) => k.name === 'Bulk')?.unlimited).toBe(true);
    for (let i = 0; i < 3; i++) expect((await r.call('/scans', created.key, { method: 'POST', body: JSON.stringify({ domain: 'plain.ch' }) })).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await r.call('/technologies', created.key)).status).toBe(200);
    // An ordinary key is still held to them.
    const plain = await r.newKey(AUTH, 'plain');
    for (let i = 0; i < 3; i++) await r.call('/technologies', plain);
    expect(await errorCode(await r.call('/technologies', plain))).toBe('rate_limited');
    expect(JSON.stringify((await r.activity.recent()).entries)).toContain('no hourly limit');
  });

  it('lets a SuperAdmin lift and restore the hourly limit of an existing key', async () => {
    const r = await rig({ API_REQUESTS_PER_HOUR: '2' });
    const bob = uiHeaders({ sub: 'bob', name: 'Bob', email: 'bob@supertext.com', superAdmin: false });
    const made = (await (await r.ui('/keys', { name: 'VibeHunt', days: 90 }, bob)).json()) as { key: string; created: { id: string } };
    for (let i = 0; i < 2; i++) await r.call('/technologies', made.key);
    expect(await errorCode(await r.call('/technologies', made.key))).toBe('rate_limited');
    // Only SuperAdmins, and the body must say which way.
    expect((await r.ui('/keys/limit', { id: made.created.id, unlimited: true }, bob)).status).toBe(403);
    expect(await errorCode(await r.ui('/keys/limit', { id: made.created.id }))).toBe('bad_request');
    expect(await errorCode(await r.ui('/keys/limit', { id: 'nope', unlimited: true }))).toBe('not_found');
    const lifted = (await (await r.ui('/keys/limit', { id: made.created.id, unlimited: true })).json()) as { all: { id: string; unlimited: boolean }[] };
    expect(lifted.all.find((k) => k.id === made.created.id)?.unlimited).toBe(true);
    for (let i = 0; i < 5; i++) expect((await r.call('/technologies', made.key)).status).toBe(200);
    await r.ui('/keys/limit', { id: made.created.id, unlimited: false });
    expect(await errorCode(await r.call('/technologies', made.key))).toBe('rate_limited');
    const log = JSON.stringify((await r.activity.recent()).entries);
    expect(log).toContain('lifted the hourly limit of Bob’s API key “VibeHunt”');
    expect(log).not.toContain(made.key);
  });

  it('stops the keys of someone let in by the access list when their entry is removed', async () => {
    const r = await rig();
    await r.access.add('dora@partner.ch', 'Ada');
    const dora = uiHeaders({ sub: 'dora', name: 'Dora', email: 'dora@partner.ch', access: 'listed', superAdmin: false });
    const key = await r.newKey(dora);
    expect((await r.call('/technologies', key)).status).toBe(200);
    await r.access.remove('dora@partner.ch');
    expect(await errorCode(await r.call('/technologies', key))).toBe('bad_key');
  });
});

describe('API runs', () => {
  it('lets only a SuperAdmin create a key that may start scans', async () => {
    const r = await rig();
    const bob = uiHeaders({ sub: 'bob', name: 'Bob', email: 'bob@supertext.com', superAdmin: false });
    const refused = await r.ui('/keys', { name: 'Runs', days: 30, canRun: true }, bob);
    expect(refused.status).toBe(403);
    expect(await errorCode(refused)).toBe('superadmin_only');
    const ok = (await (await r.ui('/keys', { name: 'Runs', days: 30, canRun: true })).json()) as { created: { canRun: boolean } };
    expect(ok.created.canRun).toBe(true);
    // A plain key may look up and scan single domains, but not start or see runs.
    const plain = await r.newKey(bob);
    for (const [path, init] of [['/runs', {}], ['/runs', { method: 'POST', body: '{"list":"all"}' }], ['/runs/x', {}], ['/runs/x/stop', { method: 'POST' }]] as const) {
      const res = await r.call(path, plain, init);
      expect(res.status).toBe(403);
      expect(await errorCode(res)).toBe('runs_not_allowed');
    }
  });

  it('starts, shows and stops a run with the staff form’s checks, and logs who did it', async () => {
    const r = await rig();
    expect((await r.ui('/lists/tranco/refresh', {})).status).toBe(202);
    for (let i = 0; i < 500 && !(await r.store.knownDomain('wp.ch')); i++) await new Promise((res) => setTimeout(res, 20));
    const created = (await (await r.ui('/keys', { name: 'Nightly', days: 30, canRun: true })).json()) as { key: string };
    const key = created.key;
    const post = (path: string, body: unknown) => r.call(path, key, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

    expect(await errorCode(await post('/runs', 'nope'))).toBe('invalid_request');
    expect(await errorCode(await post('/runs', { list: 'all', colour: 'red' }))).toBe('invalid_request');
    const badList = await post('/runs', { list: 'nothing-here' });
    expect(badList.status).toBe(400);
    expect(await errorCode(badList)).toBe('no_list');
    expect((await post('/runs', { list: 'all', found: true, nothing: true })).status).toBe(400);

    const started = await post('/runs', { list: 'all', countries: ['ch'], trial: 3, name: 'API test' });
    expect(started.status).toBe(201);
    const run = ((await started.json()) as { run: { id: string; name: string; companyData: boolean; akeneoCertificates: boolean; total: number } }).run;
    expect(run).toMatchObject({ name: 'API test', companyData: false, akeneoCertificates: true });
    expect(run.total).toBeGreaterThan(0);

    const listed = (await (await r.call('/runs', key)).json()) as { runs: { id: string }[] };
    expect(listed.runs.map((x) => x.id)).toContain(run.id);
    const one = await r.call(`/runs/${run.id}`, key);
    expect(one.status).toBe(200);
    expect((await r.call('/runs/no-such-run', key)).status).toBe(404);

    const stopped = await post(`/runs/${run.id}/stop`, {});
    expect([200, 202, 409]).toContain(stopped.status);
    const log = JSON.stringify((await r.activity.recent()).entries);
    expect(log).toContain('started through the API');
    expect(log).toContain('“Nightly”');
    expect(log).not.toContain(key);
  });
});

describe('domain endings', () => {
  it('accepts common generic endings such as .me and .ai', async () => {
    const { normalizeDomain } = await import('../src/scan/detect.js');
    const { SCAN_TLDS } = await import('../src/scan/public.js');
    expect(normalizeDomain('https://vibehunt.me/', SCAN_TLDS)).toBe('vibehunt.me');
    expect(normalizeDomain('www.example.ai/de', SCAN_TLDS)).toBe('example.ai');
    // Any public ending, as the VibeHunt list has them; second-level names under unknown country endings.
    for (const [input, want] of [['https://vibevc.md/', 'vibevc.md'], ['https://www.makeitvegan.food/', 'makeitvegan.food'], ['https://therefor.us/', 'therefor.us'],
      ['https://ganz.pro', 'ganz.pro'], ['https://responsible.pumpfoiling.community/', 'pumpfoiling.community'], ['shop.example.co.za', 'example.co.za'],
      ['www.example.com.au', 'example.com.au'], ['www.example.co.uk', 'example.co.uk'], ['shop.example.ch', 'example.ch'], ['xn--bcher-kva.example.xn--p1ai', 'example.xn--p1ai']] as const) {
      expect(normalizeDomain(input, SCAN_TLDS), input).toBe(want);
    }
    for (const bad of ['https://Nautilearn', 'printer.local', 'db.internal', 'app.localhost', 'x.test', 'example.123', 'a.b', 'nas.lan']) expect(normalizeDomain(bad, SCAN_TLDS), bad).toBeNull();
  });
});
