import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { Activity } from '../src/activity.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { ensureDatabase } from '../src/store/database.js';
import { agencyInPage, findAgency, registrable } from '../src/scan/agency.js';
import { emptyRow, type Row } from '../src/scan/detect.js';
import { Evidence, matchCname, matchPage, signalsFor, type Page } from '../src/scan/fingerprints.js';
import { createWebStackAtlas } from '../src/scan/index.js';
import { applyLead, leadScore } from '../src/scan/lead.js';
import { SNAPSHOT, type PluginStatus } from '../src/scan/plugins.js';
import { MemoryScanStore, PostgresScanStore, type ScanStore } from '../src/scan/store.js';
import { API, AUTH, testConfig } from './helpers.js';

const page = (html: string): Page => ({ html, url: 'https://www.kunde.ch/', status: 200, headers: {}, cookies: [] });
const status = (id: string): PluginStatus => SNAPSHOT.get(id) ?? 'request';
const row = (fields: Partial<Row>): Row => ({ ...emptyRow(), ...fields });
const agency = (html: string, where: 'home' | 'imprint' = 'home') => agencyInPage(html, 'kunde.ch', 'https://kunde.ch/', where);

describe('competing translation tools', () => {
  it('finds them in the homepage and in language subdomains', () => {
    const ev = new Evidence();
    matchPage(page('<script src="https://cdn.weglot.com/weglot.min.js"></script><script>Weglot.initialize({api_key:"wg_1"})</script>'), ev);
    matchPage(page('<link href="/wp-content/plugins/translatepress-multilingual/assets/css/trp.css"><div class="trp-language-switcher">'), ev);
    matchPage(page('<script src="https://cdn.gtranslate.net/widgets/latest/float.js"></script>'), ev);
    matchPage(page('<script src="//translate.google.com/translate_a/element.js?cb=googleTranslateElementInit"></script>'), ev);
    matchPage(page('<script src="//cdn.conveythis.com/javascript/conveythis.js?api_key=x"></script>'), ev);
    matchPage(page('<script src="https://global.localizecdn.com/localize.js"></script>'), ev);
    matchCname('acme.sl.smartling.com', 'fr', ev, 'kunde.ch');
    matchCname('websites.weglot.com', 'en', ev, 'kunde.ch');
    expect(ev.tools).toEqual(expect.arrayContaining(['weglot', 'translatepress', 'gtranslate', 'google-translate-widget', 'conveythis', 'localize', 'smartling']));
    expect(ev.map.get('weglot')).toEqual(expect.arrayContaining(['cname(en→websites.weglot.com)']));
    // "How it works" explains the language subdomains.
    expect(signalsFor('smartling').map((s) => s.where).join(' ')).toContain('language subdomain');
  });
});

describe('agencies', () => {
  it('reads linked credits, the imprint, comments and meta tags', () => {
    expect(agency('<footer>© 2026 Kunde AG | Webdesign by <a href="https://www.muster.ch">Muster Digital</a></footer>')).toMatchObject({ name: 'Muster Digital', url: 'muster.ch' });
    expect(agency('<footer><a href="https://muster.ch/">Website by Muster</a></footer>')).toMatchObject({ name: 'Muster', url: 'muster.ch' });
    expect(agency('<footer>Made with ♥ by <a href="https://muster.ch">Muster</a></footer>')).toMatchObject({ url: 'muster.ch' });
    expect(agency('<footer>Realisiert von <a href="https://muster.ch"><img src="x.png" alt="Muster Agentur"></a></footer>')).toMatchObject({ name: 'Muster Agentur', url: 'muster.ch' });
    expect(agency('<p>Konzept und Realisation: Muster Kommunikation AG, Zürich</p>', 'imprint')).toMatchObject({ name: 'Muster Kommunikation AG', url: '' });
    expect(agency('<!-- Design & Development by Muster AG - muster.ch --><html>')).toMatchObject({ name: 'Muster AG', url: 'muster.ch' });
    expect(agency('<meta name="author" content="Muster Webagentur GmbH">')).toMatchObject({ name: 'Muster Webagentur GmbH' });
  });

  it('skips the platform, hosts, photos, the site itself and ordinary links', () => {
    expect(agency('<footer>Powered by <a href="https://wordpress.org">WordPress</a></footer>')).toBeNull();
    expect(agency('<footer>Hosting by <a href="https://hostpoint.ch">Hostpoint</a> Fotos: <a href="https://foto.ch">Foto Meier</a></footer>')).toBeNull();
    expect(agency('<nav><a href="/website">Unsere Website</a> <a href="https://partner.ch">Partner</a></nav>')).toBeNull();
    expect(agency('<p>Fotos: Studio Meier GmbH</p>', 'imprint')).toBeNull();
    expect(agency('<meta name="author" content="Kunde AG">')).toBeNull();
    expect(agency('<footer>Webdesign: <a href="https://www.kunde.ch">Kunde</a></footer>')).toBeNull();
    expect(agency('<!-- This site is optimized with the Yoast SEO plugin, developed by Team Yoast -->')).toBeNull();
  });

  it('prefers the homepage, then the imprint', () => {
    const found = findAgency('kunde.ch', [
      { html: '<p>Nothing here</p>', url: 'https://kunde.ch/', where: 'home' },
      { html: '<p>Webdesign: Muster Design GmbH</p>', url: 'https://kunde.ch/impressum', where: 'imprint' },
    ]);
    expect(found).toMatchObject({ name: 'Muster Design GmbH', detail: expect.stringContaining('imprint') });
    expect(registrable('www.shop.muster.co.uk')).toBe('muster.co.uk');
  });
});

describe('lead score', () => {
  it('adds plugin, languages, translation, size and reach, and says why', () => {
    const lead = leadScore(row({ tools: 'drupal weglot', languages: 'de fr it', size_hint: 'audited', tranco_rank: '4200' }), status);
    expect(lead.score).toBe(35 + 22 + 15 + 15 + 5);
    expect(lead.reasons).toEqual(['plugin for Drupal', '3 languages (de fr it)', 'translates with Weglot', 'audited company', 'Tranco top 10,000']);
    // Machine translation counts less; WPML counts as translating.
    expect(leadScore(row({ tools: 'wordpress gtranslate' }), status).reasons).toContain('machine-translates with GTranslate');
    expect(leadScore(row({ tools: 'wordpress wordpress-wpml' }), status).score).toBe(35 + 15);
    // Only a tool with another plugin (Mailchimp), or one planned.
    expect(leadScore(row({ tools: 'mailchimp' }), status).score).toBe(15);
    expect(leadScore(row({ tools: 'contentful' }), status).score).toBe(10);
  });

  it('is 0 for a deleted company and lower for a redirect', () => {
    expect(leadScore(row({ tools: 'drupal', languages: 'de fr', reg_status: 'deleted' }), status)).toEqual({ score: 0, reasons: ['company deleted in the commercial register'] });
    expect(leadScore(row({ tools: 'drupal', languages: 'de fr', offsite: 'other.ch' }), status).score).toBe(35 + 15 - 20);
    const r = row({ tools: 'drupal' });
    expect(applyLead(r, status)).toBe(true);
    expect(applyLead(r, status)).toBe(false);
    expect(r.lead_score).toBe('35');
  });
});

/** Three sites: two by the same agency. */
async function fill(store: ScanStore) {
  const put = (domain: string, rank: number, fields: Partial<Row>) => store.putResult('single', { rank, enriched: true, row: row({ domain, rank: String(rank), ...fields }) });
  await put('a.ch', 1, { tools: 'drupal', languages: 'de fr it', agency: 'Muster AG', agency_url: 'muster.ch' });
  await put('b.ch', 2, { tools: 'wordpress', languages: 'de', agency: 'Muster', agency_url: 'muster.ch' });
  await put('c.ch', 3, { tools: 'shopify weglot', languages: 'de fr', agency: 'Webstudio Beispiel', agency_url: '' });
}

function app(store: ScanStore) {
  const config = testConfig({ PUBLIC_URL: 'https://scan.example' });
  const a = createApp({ config, scan: createWebStackAtlas({ store }), activity: new Activity({ console: false }) });
  const get = async (path: string) => {
    const res = await a.request(path, { headers: AUTH });
    return { status: res.status, body: (await res.json()) as any };
  };
  return get;
}

describe('leads in the API', () => {
  it('scores on storing, sorts and filters by score and agency, lists agencies', async () => {
    const store = new MemoryScanStore();
    const get = app(store);
    // The tool sets the scorer when it's built (first request).
    await get(API + '/summary');
    await fill(store);
    const best = await get(API + '/results?sort=lead');
    expect(best.body.rows.map((r: Row) => r.domain)).toEqual(['c.ch', 'a.ch', 'b.ch']);
    expect(best.body.rows[1]).toMatchObject({ lead_score: '57', lead_reasons: 'plugin for Drupal; 3 languages (de fr it)' });
    expect((await get(API + '/results?min_score=50')).body.total).toBe(2);
    expect((await get(API + '/results?agency=muster.ch')).body.total).toBe(2);
    expect((await get(API + '/results?agency=webstudio%20beispiel')).body.rows[0].domain).toBe('c.ch');
    expect((await get(API + '/results?min_score=101')).status).toBe(400);
    const agencies = (await get(API + '/agencies')).body;
    expect(agencies.total).toBe(2);
    expect(agencies.agencies[0]).toMatchObject({ key: 'muster.ch', url: 'muster.ch', sites: 2, multilingual: 1, topScore: 57, examples: ['a.ch', 'b.ch'] });
    expect(agencies.agencies[0].tools).toEqual({ drupal: 1, wordpress: 1 });
    expect((await get(API + '/agencies?q=beispiel')).body.agencies.map((a: { key: string }) => a.key)).toEqual(['webstudio beispiel']);
    // By system: only agencies with sites on it, counting only those sites.
    const drupal = (await get(API + '/agencies?tool=drupal')).body;
    expect(drupal.total).toBe(1);
    expect(drupal.agencies[0]).toMatchObject({ key: 'muster.ch', sites: 1, examples: ['a.ch'], tools: { drupal: 1 } });
    expect((await get(API + '/agencies?tool=shopify')).body.agencies.map((a: { key: string }) => a.key)).toEqual(['webstudio beispiel']);
    expect((await get(API + '/agencies?tool=nope')).status).toBe(400);
    expect((await get(API + '/agencies?tool=wordpress')).body.agencies[0]).toMatchObject({ key: 'muster.ch', sites: 1, multilingual: 0, examples: ['b.ch'] });
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)('leads on Postgres', () => {
  it('scores, rescores, filters and groups agencies in SQL', async () => {
    const url = process.env.TEST_DATABASE_URL ?? '';
    await ensureDatabase(url);
    const store = new PostgresScanStore(url);
    await store.migrate();
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query('TRUNCATE scan_results');
    try {
      await fill(store);
      store.setScorer((r) => applyLead(r, status));
      // Stored before the scorer was set: rescore fills them in; a second pass changes nothing.
      expect(await store.rescore()).toBe(3);
      expect(await store.rescore()).toBe(0);
      const best = await store.results(null, { offset: 0, limit: 10, sort: { key: 'lead', dir: 'desc' } });
      expect(best.map((r) => r.row.domain)).toEqual(['c.ch', 'a.ch', 'b.ch']);
      expect(await store.resultCount(null, undefined, undefined, { agency: 'muster.ch' })).toBe(2);
      expect(await store.resultCount(null, undefined, undefined, { minScore: 50 })).toBe(2);
      const agencies = await store.agencies({ offset: 0, limit: 10 });
      expect(agencies.total).toBe(2);
      expect(agencies.rows[0]).toMatchObject({ key: 'muster.ch', name: 'Muster', sites: 2, multilingual: 1, topScore: 57, examples: ['a.ch', 'b.ch'], tools: { drupal: 1, wordpress: 1 } });
      expect((await store.agencies({ q: 'beispiel', offset: 0, limit: 10 })).rows.map((a) => a.key)).toEqual(['webstudio beispiel']);
      const drupal = await store.agencies({ tool: 'drupal', offset: 0, limit: 10 });
      expect(drupal.total).toBe(1);
      expect(drupal.rows[0]).toMatchObject({ key: 'muster.ch', sites: 1, examples: ['a.ch'], tools: { drupal: 1 } });
      // A new scan stores its own score.
      await store.putResult('single', { rank: 4, enriched: true, row: row({ domain: 'd.ch', rank: '4', tools: 'typo3', languages: 'de fr' }) });
      expect((await store.latestResult('d.ch'))?.row.lead_score).toBe('50');
    } finally {
      await admin.query('TRUNCATE scan_results');
      await admin.end();
      await store.close();
    }
  });
});
