import { afterEach, describe, expect, it } from 'vitest';
import { AccessList } from '../src/access.js';
import { Activity } from '../src/activity.js';
import { createApp } from '../src/app.js';
import type { Mailer } from '../src/mail.js';
import { Members } from '../src/members.js';
import { emptyRow } from '../src/scan/detect.js';
import type { SiteFetcher } from '../src/scan/http.js';
import { createWebStackAtlas } from '../src/scan/index.js';
import { MemoryScanStore } from '../src/scan/store.js';
import { startScanStandIn, type ScanStandIn } from './standin/scan.js';
import { API, AUTH, testConfig } from './helpers.js';

const ORIGIN = 'https://www.webstackatlas.example';
const PUBLIC = { 'Content-Type': 'application/json', 'X-Web-Stack-Atlas-Public': '1', Origin: ORIGIN };
const fakeSites: SiteFetcher = async (url) =>
  url === 'https://plain.ch/' ? { html: '<html lang="de"><title>Plain</title><meta name="generator" content="WordPress 6.6"></html>', url, status: 200, headers: { server: 'nginx' }, cookies: [] } : null;

let standIns: ScanStandIn[] = [];
afterEach(async () => {
  for (const s of standIns) await s.close();
  standIns = [];
});

async function rig(env: Record<string, string> = {}, withMail = true) {
  const standIn = await startScanStandIn();
  standIns.push(standIn);
  const config = testConfig({ SCAN_BASE_URL_FOR_TESTS: standIn.url, SCAN_DNS: 'doh', PUBLIC_URL: ORIGIN, ...env });
  const store = new MemoryScanStore();
  const mails: { to?: string; subject: string; text: string }[] = [];
  const mailer: Mailer = { send: async (m) => { mails.push(m); return { ok: true }; } };
  const members = new Members();
  const activity = new Activity({ console: false });
  const app = createApp({ config, scan: createWebStackAtlas({ store, fetchSite: fakeSites, saveEveryMs: 0, retryWaitsMs: [1, 1] }), activity, access: new AccessList(), members, mailer: withMail ? mailer : null });
  const start = (email: string, headers: Record<string, string> = PUBLIC) => Promise.resolve(app.request('/auth/email/start', { method: 'POST', headers, body: JSON.stringify({ email }) }));
  const verify = (code: string, headers: Record<string, string> = PUBLIC) => Promise.resolve(app.request('/auth/email/verify', { method: 'POST', headers, body: JSON.stringify({ code }) }));
  /** Signs up (or in) and returns the page's headers for that member. */
  const signIn = async (email = 'mia@example.org') => {
    expect((await start(email)).status).toBe(200);
    const code = /#t=([A-Za-z0-9_-]{43})/.exec(mails.at(-1)!.text)![1];
    const res = await verify(code);
    expect(res.status).toBe(200);
    const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
    return { cookie, 'X-Web-Stack-Atlas-UI': '1' };
  };
  const ui = (path: string, headers: Record<string, string>, body?: unknown) =>
    Promise.resolve(app.request(API + path, body === undefined ? { headers } : { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify(body) }));
  return { app, store, mails, members, activity, start, verify, signIn, ui };
}

const code = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

/** A stored result with everything members mustn't see. */
async function seed(store: MemoryScanStore) {
  await store.putResult('scan-1', {
    rank: 1, enriched: true,
    row: { ...emptyRow(), domain: 'acme.ch', rank: '1', tools: 'typo3 nginx', cms: 'typo3', server: 'nginx', languages: 'de fr', lang: 'de', title: 'Acme', details: 'typo3: The homepage says it\'s made with "TYPO3 CMS" (generator tag)',
      company: 'Acme AG', uid: 'CHE-123.456.789', size_hint: 'audited', lead_score: '80', lead_reasons: 'plugin for TYPO3', agency: 'Muster Digital', agency_url: 'muster.ch', tags: 'Status: Kunde' },
  });
}

describe('signing up and in by e-mail', () => {
  it('mails a one-time link whose code sits after "#", and the code starts a member session once', async () => {
    const r = await rig();
    expect((await r.start('Mia@Example.org')).status).toBe(200);
    expect(r.mails).toHaveLength(1);
    expect(r.mails[0].to).toBe('mia@example.org');
    expect(r.mails[0].text).toMatch(new RegExp(`${ORIGIN}/auth/email#t=[A-Za-z0-9_-]{43}`));
    const c = /#t=([A-Za-z0-9_-]{43})/.exec(r.mails[0].text)![1];
    const ok = await r.verify(c);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { location: string }).location).toBe(`${ORIGIN}/ui/web-stack-atlas`);
    const cookie = (ok.headers.get('set-cookie') ?? '').split(';')[0];
    const status = (await (await r.app.request('/auth/status', { headers: { cookie } })).json()) as { user: { member: boolean; superAdmin: boolean; email: string } };
    expect(status.user).toMatchObject({ member: true, superAdmin: false, email: 'mia@example.org' });
    // Used once only.
    expect(await code(await r.verify(c))).toBe('link_invalid');
    expect(r.members.size).toBe(1);
    // No address in the activity log.
    const log = JSON.stringify(await r.activity.recent({ limit: 20 }));
    expect(log).toContain('Someone signed up by e-mail (1 members)');
    expect(log).not.toContain('mia@');
  });

  it('only from the own pages, with a valid address, a few times an hour, and only with e-mail set up', async () => {
    const r = await rig();
    expect((await r.start('mia@example.org', { 'Content-Type': 'application/json', Origin: ORIGIN })).status).toBe(403);
    expect((await r.start('mia@example.org', { ...PUBLIC, Origin: 'https://evil.example' })).status).toBe(403);
    expect(await code(await r.start('not-an-address'))).toBe('bad_email');
    for (let i = 0; i < 3; i++) expect((await r.start('max@example.org')).status).toBe(200);
    expect(await code(await r.start('max@example.org'))).toBe('rate_limited');
    expect(await code(await r.verify('x'.repeat(43)))).toBe('link_invalid');
    const noMail = await rig({}, false);
    expect(await code(await noMail.start('mia@example.org'))).toBe('mail_unavailable');
    const page = await r.app.request('/auth/email');
    expect(page.headers.get('referrer-policy')).toBe('same-origin');
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(await page.text()).not.toMatch(/<script>/);
  });

  it('expires links after 15 minutes', async () => {
    const m = new Members();
    const c = await m.newLink('mia@example.org', Date.parse('2026-12-26T10:00:00Z'));
    expect(await m.useLink(c, Date.parse('2026-12-26T10:16:00Z'))).toBeNull();
  });

  it('ends a blocked member\'s session and sends them no more links', async () => {
    const r = await rig();
    const mia = await r.signIn();
    expect((await r.ui('/results', mia)).status).toBe(200);
    expect((await r.ui('/access/members/block', AUTH, { entry: 'mia@example.org' })).status).toBe(200);
    expect((await r.ui('/results', mia)).status).toBe(401);
    const before = r.mails.length;
    expect((await r.start('mia@example.org')).status).toBe(200);
    expect(r.mails.length).toBe(before);
    const list = (await (await r.ui('/access/members', AUTH)).json()) as { members: { email: string; blockedAt: string | null }[] };
    expect(list.members[0]).toMatchObject({ email: 'mia@example.org' });
    expect(list.members[0].blockedAt).not.toBeNull();
    expect((await r.ui('/access/members', mia)).status).toBe(401);
  });
});

describe('what members see and do', () => {
  it('shows systems, evidence, languages and title; never company, agency, lead score or tags', async () => {
    const r = await rig();
    await seed(r.store);
    const mia = await r.signIn();
    const page = (await (await r.ui('/results', mia)).json()) as { rows: Record<string, string>[] };
    expect(page.rows[0]).toMatchObject({ domain: 'acme.ch', tools: 'typo3 nginx', languages: 'de fr', title: 'Acme' });
    expect(page.rows[0].details).toContain('TYPO3');
    for (const k of ['company', 'uid', 'size_hint', 'lead_score', 'lead_reasons', 'agency', 'agency_url', 'tags']) expect(page.rows[0][k]).toBe('');
    // Staff still see everything.
    const staff = (await (await r.ui('/results', AUTH)).json()) as { rows: Record<string, string>[] };
    expect(staff.rows[0].company).toBe('Acme AG');
    // Lead-score filters and company sorts are ignored for members.
    expect(((await (await r.ui('/results?min_score=90', mia)).json()) as { rows: unknown[] }).rows).toHaveLength(1);
    expect((await r.ui('/results?sort=lead', mia)).status).toBe(200);
  });

  it('keeps members to the results and Domains views: no downloads, reports, agencies, activity, keys, access or runs', async () => {
    const r = await rig();
    const mia = await r.signIn();
    for (const path of ['/results.csv', '/domains.csv', '/report', '/agencies', '/activity', '/keys', '/access', '/settings']) {
      const res = await r.ui(path, mia);
      expect(res.status, path).toBe(403);
      expect(await code(res), path).toBe('not_for_members');
    }
    expect(await code(await r.ui('/jobs', mia, { list: 'tranco' }))).toBe('superadmin_only');
    expect(await code(await r.ui('/keys', mia, { name: 'x', days: 30 }))).toBe('superadmin_only');
    for (const path of ['/tools', '/summary', '/lists', '/jobs', '/languages', '/countries', '/countries/report', '/domains']) expect((await r.ui(path, mia)).status, path).toBe(200);
    const report = (await (await r.ui('/countries/report', mia)).json()) as { total: { leads60: unknown } };
    expect(report.total.leads60).toBeNull();
    // The API never takes a session.
    expect((await r.app.request('/api/v1/technologies', { headers: mia })).status).toBe(401);
  });

  it('lets members scan single websites, a few an hour, without company data', async () => {
    const r = await rig({ MEMBER_SCANS_PER_HOUR: '1' });
    const mia = await r.signIn();
    const res = await r.ui('/scan-site', mia, { domain: 'https://www.plain.ch/' });
    expect(res.status).toBe(200);
    const site = (await res.json()) as Record<string, unknown> & { systems: { id: string }[] };
    expect(site.systems.map((s) => s.id)).toEqual(['wordpress', 'nginx']);
    expect(site).not.toHaveProperty('company');
    expect(site).not.toHaveProperty('lead');
    expect(await code(await r.ui('/scan-site', mia, { domain: 'plain.ch' }))).toBe('rate_limited');
  });

  it('limits the rows a member reads per day', async () => {
    const r = await rig({ MEMBER_ROWS_PER_DAY: '1' });
    await seed(r.store);
    const mia = await r.signIn();
    expect((await r.ui('/results', mia)).status).toBe(200);
    expect(await code(await r.ui('/results', mia))).toBe('daily_limit');
    expect((await r.ui('/results', AUTH)).status).toBe(200);
  });
});
