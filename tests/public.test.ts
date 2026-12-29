import { afterEach, describe, expect, it } from 'vitest';
import { Activity } from '../src/activity.js';
import { AccessList } from '../src/access.js';
import { createApp } from '../src/app.js';
import { address, sendgridMailer } from '../src/mail.js';
import { AccessRequests, parseRequest } from '../src/requests.js';
import { createWebStackAtlas } from '../src/scan/index.js';
import type { SiteFetcher } from '../src/scan/http.js';
import { HourlyLimit } from '../src/scan/public.js';
import { MemoryScanStore } from '../src/scan/store.js';
import { startScanStandIn, type ScanStandIn } from './standin/scan.js';
import { API, AUTH, testConfig, uiHeaders } from './helpers.js';

const ORIGIN = 'https://www.webstackatlas.example';
const PUBLIC = { 'Content-Type': 'application/json', 'X-Web-Stack-Atlas-Public': '1', Origin: ORIGIN };

const page = (html: string, url: string) => ({ html, url, status: 200, headers: {}, cookies: [] });
const SITES: Record<string, ReturnType<typeof page>> = {
  'https://wp.ch/': page('<html lang="de"><title>WP</title><meta name="generator" content="WordPress 6.6"><link rel="alternate" hreflang="fr" href="/fr/"></html>', 'https://wp.ch/'),
  'https://shop.ch/': page('<html lang="fr"><title>Shop</title><script src="https://cdn.shopify.com/s/files/x.js"></script></html>', 'https://shop.ch/'),
  'https://plain.ch/': page('<html><title>Plain</title><meta name="generator" content="Hugo 0.140.0"></html>', 'https://plain.ch/'),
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
  const config = testConfig({
    SCAN_BASE_URL_FOR_TESTS: standIn.url,
    SCAN_DNS: 'doh',
    PUBLIC_URL: ORIGIN,
    MAIL_SENDGRID_API_KEY: 'SG.test-key',
    MAIL_FROM: 'Web Stack Atlas <scan@webstackatlas.example>',
    ACCESS_REQUEST_MAIL_TO: 'remy@supertext.example',
    ...env,
  });
  const store = new MemoryScanStore();
  const activity = new Activity({ console: false });
  const access = new AccessList();
  const requests = new AccessRequests();
  const app = createApp({ config, scan: createWebStackAtlas({ store, fetchSite: fakeSites, saveEveryMs: 0, retryWaitsMs: [1, 1] }), activity, access, requests });
  const pub = (path: string, body: unknown, headers: Record<string, string> = PUBLIC) =>
    Promise.resolve(app.request('/public/api' + path, { method: 'POST', headers, body: JSON.stringify(body) }));
  const admin = (path: string, body?: unknown, headers: Record<string, string> = AUTH) =>
    Promise.resolve(app.request(API + path, body === undefined ? { headers } : { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  return { standIn, store, activity, access, requests, app, pub, admin };
}

type Rig = Awaited<ReturnType<typeof rig>>;

async function knowTranco(r: Rig) {
  expect((await r.admin('/lists/tranco/refresh', {})).status).toBe(202);
  for (let i = 0; i < 500; i++) {
    if (await r.store.knownDomain('wp.ch')) return;
    await new Promise((res) => setTimeout(res, 20));
  }
  throw new Error('tranco list not loaded');
}

describe('public page', () => {
  it('serves the landing page with the CSP and no inline scripts', async () => {
    const r = await rig();
    const res = await r.app.request('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    const html = await res.text();
    expect(html).toContain('/landing.js');
    expect(html).not.toMatch(/<script>(?!<\/script>)/);
    expect(html).not.toMatch(/ style="/);
    expect((await r.app.request('/landing.js')).status).toBe(200);
    expect((await r.app.request('/landing.css')).status).toBe(200);
  });

  it('answers statistics without signing in, with aggregates only', async () => {
    const r = await rig();
    const res = await r.app.request('/public/api/stats');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const data = (await res.json()) as { depth: number; totals: Record<string, number>; systems: unknown[]; countries: unknown[] };
    expect(data.depth).toBe(2000);
    expect(Object.keys(data.totals).sort()).toEqual(['countries', 'found', 'known', 'multilingual', 'scannedEver', 'sitesFoundEver']);
    expect(Array.isArray(data.countries)).toBe(true);
  });

  it('refuses posts without the page header or from another origin', async () => {
    const r = await rig();
    expect((await r.pub('/scan', { url: 'wp.ch' }, { 'Content-Type': 'application/json', Origin: ORIGIN })).status).toBe(403);
    expect((await r.pub('/scan', { url: 'wp.ch' }, { ...PUBLIC, Origin: 'https://evil.example' })).status).toBe(403);
    const { Origin: _o, ...noOrigin } = PUBLIC;
    expect((await r.pub('/scan', { url: 'wp.ch' }, noOrigin)).status).toBe(403);
    // The page's own API stays closed without a session.
    expect((await r.app.request(API + '/access/requests', { headers: { 'X-Web-Stack-Atlas-UI': '1' } })).status).toBe(401);
  });

  it('scans a website it does not know without storing it', async () => {
    const r = await rig();
    const res = await r.pub('/scan', { url: 'https://www.plain.ch/about' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { domain: string; stored: boolean; found: boolean; systems: { id: string; categoryName: string }[]; title: string };
    expect(body.domain).toBe('plain.ch');
    expect(body.stored).toBe(false);
    expect(body.systems.map((s) => s.id)).toContain('hugo');
    expect(body.systems.find((s) => s.id === 'hugo')?.categoryName).toBe('Site generator or framework');
    expect(await r.store.knownDomain('plain.ch')).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/company|agency|score|uid/i);
  });

  it('uses the stored result for a known domain scanned recently', async () => {
    const r = await rig();
    await knowTranco(r);
    const first = (await (await r.pub('/scan', { url: 'wp.ch' })).json()) as { stored: boolean; systems: { id: string; plugin?: string }[]; languages: string[] };
    expect(first.stored).toBe(false);
    expect(first.systems.map((s) => s.id)).toContain('wordpress');
    expect(first.systems.find((s) => s.id === 'wordpress')?.plugin).toBe('live');
    expect((first.systems.find((s) => s.id === 'wordpress') as { link?: string })?.link).toBe('https://integrations.supertext.com/en/integrations');
    const again = (await (await r.pub('/scan', { url: 'www.wp.ch' })).json()) as { stored: boolean; scannedAt: string; systems: { id: string }[] };
    expect(again.stored).toBe(true);
    expect(again.scannedAt).toBeTruthy();
    expect(again.systems.map((s) => s.id)).toContain('wordpress');
    // Scan again: a fresh scan instead of the stored result.
    const fresh = (await (await r.pub('/scan', { url: 'wp.ch', fresh: true })).json()) as { stored: boolean; systems: { id: string }[] };
    expect(fresh.stored).toBe(false);
    expect(fresh.systems.map((s) => s.id)).toContain('wordpress');
  });

  it('shows one of the sites we found a system on as an example', async () => {
    const r = await rig();
    expect(await (await r.app.request('/public/api/example')).json()).toEqual({ example: null });
    await knowTranco(r);
    await r.pub('/scan', { url: 'wp.ch' });
    const r2 = await rig();
    // A fresh pool (the first rig's was read while nothing was found).
    await knowTranco(r2);
    await r2.pub('/scan', { url: 'wp.ch' });
    const data = (await (await r2.app.request('/public/api/example')).json()) as { example: { domain: string; stored: boolean; systems: { id: string }[] } };
    expect(data.example.domain).toBe('wp.ch');
    expect(data.example.stored).toBe(true);
    expect(data.example.systems.map((s) => s.id)).toContain('wordpress');
    expect(JSON.stringify(data)).not.toMatch(/company|agency|score|uid/i);
  });

  it('refuses what is not a public website address', async () => {
    const r = await rig();
    for (const url of ['', 'localhost', 'http://10.0.0.1/', 'printer.local', 'db.internal', 'example.123', 'a'.repeat(400)]) {
      const res = await r.pub('/scan', { url });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('bad_domain');
    }
  });

  it('limits new scans per address, not stored answers', async () => {
    const r = await rig({ PUBLIC_SCANS_PER_HOUR: '1' });
    expect((await r.pub('/scan', { url: 'plain.ch' })).status).toBe(200);
    const res = await r.pub('/scan', { url: 'shop.ch' });
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('rate_limited');
  });

  it('takes an access request, mails it and lists it for SuperAdmins', async () => {
    const r = await rig();
    const res = await r.pub('/access-request', { name: 'Grace Hopper', email: 'Grace@Example.com', company: 'Navy', message: 'Agencies in Ticino, please.' });
    expect(res.status).toBe(200);
    expect(r.standIn.mails).toHaveLength(1);
    const mail = r.standIn.mails[0];
    expect(mail.authorization).toBe('Bearer SG.test-key');
    expect(mail.body).toMatchObject({
      personalizations: [{ to: [{ email: 'remy@supertext.example' }] }],
      from: { email: 'scan@webstackatlas.example', name: 'Web Stack Atlas' },
      reply_to: { email: 'grace@example.com' },
    });
    expect(String((mail.body.content as { value: string }[])[0].value)).toContain(`${ORIGIN}/ui/web-stack-atlas#access`);
    // No personal data in the activity log.
    const log = JSON.stringify(await r.activity.recent({}));
    expect(log).not.toContain('Grace');
    expect(log).not.toContain('example.com');

    // Not for people who only look.
    expect((await r.admin('/access/requests', undefined, uiHeaders({ superAdmin: false }))).status).toBe(403);
    const listed = (await (await r.admin('/access/requests')).json()) as { requests: { id: string; email: string }[]; mail: boolean };
    expect(listed.mail).toBe(true);
    expect(listed.requests.map((q) => q.email)).toEqual(['grace@example.com']);

    const approved = (await (await r.admin('/access/requests/approve', { id: listed.requests[0].id })).json()) as { requests: unknown[]; entries: { entry: string }[] };
    expect(approved.requests).toEqual([]);
    expect(approved.entries.map((e) => e.entry)).toContain('grace@example.com');
    expect((await r.admin('/access/requests/approve', { id: listed.requests[0].id })).status).toBe(404);
  });

  it('rejects requests, ignores the honeypot and validates the form', async () => {
    const r = await rig({ MAIL_SENDGRID_API_KEY: '' });
    expect((await r.pub('/access-request', { name: 'Bot', email: 'bot@spam.example', website: 'http://spam' })).status).toBe(200);
    expect(r.requests.list()).toEqual([]);
    const bad = await r.pub('/access-request', { name: 'G', email: 'not-an-address' });
    expect(bad.status).toBe(400);
    expect((await r.pub('/access-request', { name: 'Grace Hopper', email: 'grace@example.com' })).status).toBe(200);
    expect(r.standIn.mails).toHaveLength(0);
    const listed = (await (await r.admin('/access/requests')).json()) as { requests: { id: string }[]; mail: boolean };
    expect(listed.mail).toBe(false);
    expect((await r.admin('/access/requests/reject', { id: listed.requests[0].id })).status).toBe(200);
    expect(r.requests.list()).toEqual([]);
    expect(r.access.list()).toEqual([]);
  });

  it('limits access requests per address', async () => {
    const r = await rig();
    for (let i = 0; i < 3; i++) expect((await r.pub('/access-request', { name: 'Grace Hopper', email: `g${i}@example.com` })).status).toBe(200);
    expect((await r.pub('/access-request', { name: 'Grace Hopper', email: 'g9@example.com' })).status).toBe(429);
  });
});

describe('mail and requests', () => {
  it('parses sender addresses', () => {
    expect(address('Web Stack Atlas <scan@webstackatlas.com>')).toEqual({ email: 'scan@webstackatlas.com', name: 'Web Stack Atlas' });
    expect(address(' scan@webstackatlas.com ')).toEqual({ email: 'scan@webstackatlas.com' });
  });

  it('is off without its settings and never throws', async () => {
    expect(sendgridMailer(testConfig(), fetch)).toBeNull();
    const failing = sendgridMailer(testConfig({ MAIL_SENDGRID_API_KEY: 'k', MAIL_FROM: 'a@b.example', ACCESS_REQUEST_MAIL_TO: 'c@d.example' }), async () => {
      throw new Error('down');
    });
    expect(await failing!.send({ subject: 's', text: 't' })).toEqual({ ok: false, reason: 'SendGrid could not be reached' });
    const refused = sendgridMailer(testConfig({ MAIL_SENDGRID_API_KEY: 'k', MAIL_FROM: 'a@b.example', ACCESS_REQUEST_MAIL_TO: 'c@d.example' }), async () =>
      new Response(JSON.stringify({ errors: [{ field: 'from', message: 'The from address does not match a verified Sender Identity. a@b.example' }] }), { status: 403 }));
    expect(await refused!.send({ subject: 's', text: 't' })).toEqual({ ok: false, reason: 'HTTP 403: from: The from address does not match a verified Sender Identity. <address>' });
  });

  it('only allows SendGrid hosts', () => {
    expect(() => testConfig({ MAIL_SENDGRID_API_BASE: 'https://evil.example' })).toThrow();
    expect(() => testConfig({ MAIL_SENDGRID_API_BASE: 'https://api.eu.sendgrid.com' })).not.toThrow();
  });

  it('keeps one request per address', async () => {
    const q = new AccessRequests();
    const a = await q.add(parseRequest({ name: 'Grace Hopper', email: 'grace@example.com' }));
    const b = await q.add(parseRequest({ name: 'Grace B. Hopper', email: 'GRACE@example.com', company: 'Navy' }));
    expect(b.id).toBe(a.id);
    expect(q.list()).toHaveLength(1);
    expect(q.list()[0].company).toBe('Navy');
  });

  it('counts in a sliding hour', () => {
    const l = new HourlyLimit(2);
    expect(l.take('x', 0)).toBe(true);
    expect(l.take('x', 1)).toBe(true);
    expect(l.take('x', 2)).toBe(false);
    expect(l.take('y', 2)).toBe(true);
    expect(l.take('x', 3_600_001)).toBe(true);
  });
});
