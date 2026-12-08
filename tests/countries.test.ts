import { afterEach, describe, expect, it } from 'vitest';
import { Activity } from '../src/activity.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { COUNTRIES, readCountrySettings, splitHost } from '../src/scan/countries.js';
import { emptyRow, normalizeDomain } from '../src/scan/detect.js';
import { createWebStackAtlas } from '../src/scan/index.js';
import { saveUpload } from '../src/scan/sources.js';
import { MemoryScanStore, PostgresScanStore } from '../src/scan/store.js';
import { ensureDatabase } from '../src/store/database.js';
import pg from 'pg';
import { startScanStandIn, type ScanStandIn } from './standin/scan.js';
import { API, AUTH, testConfig } from './helpers.js';

const standIns: ScanStandIn[] = [];
afterEach(async () => {
  while (standIns.length) await standIns.pop()!.close();
});

async function rig() {
  const standIn = await startScanStandIn({
    tranco: ['1,google.de', '2,www.bbc.co.uk', '3,switch.ch', '4,example.com', '5,shop.orf.at', '6,lemonde.fr', '7,co.uk', '8,kunde.nl'],
    commonCrawl: [[1, 'google.com'], [2, 'spiegel.de'], [3, 'switch.ch'], [4, 'zeit.de'], [5, 'bild.de'], [6, 'derstandard.at'], [7, 'admin.ch'], [8, 'gov.uk']],
    ccHosts: ['de.spiegel.shop', 'de.unknown.shop', 'ch.switch.portal', 'at.derstandard.www', 'at.derstandard.pim'],
  });
  standIns.push(standIn);
  const store = new MemoryScanStore();
  const config = testConfig({ SCAN_BASE_URL_FOR_TESTS: standIn.url, SCAN_DNS: 'doh' });
  const activity = new Activity({ console: false });
  const app = createApp({ config, scan: createWebStackAtlas({ store, saveEveryMs: 0 }), activity });
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, { method, headers: { ...AUTH, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: (await res.json()) as any };
  };
  const refresh = async (kind: string) => {
    expect((await call('POST', `${API}/lists/${kind}/refresh`)).status).toBe(202);
    for (let i = 0; i < 200; i++) {
      const list = (await call('GET', API + '/lists')).body.lists.find((l: { id: string }) => l.id === kind);
      if (list && !list.refresh?.running && list.refreshedAt) return list;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`${kind} didn't finish`);
  };
  const domainsOf = async (query: string) =>
    ((await call('GET', `${API}/domains?limit=100&${query}`)).body.rows as { domain: string }[]).map((d) => d.domain).sort();
  return { store, call, refresh, activity, domainsOf, app };
}

describe('countries', () => {
  it('splits hosts into registrable domains, also under co.uk and com.pl', () => {
    expect(splitHost('shop.example.co.uk', ['uk'])).toEqual({ domain: 'example.co.uk', sub: 'shop' });
    expect(splitHost('www.example.com.pl', ['pl'])).toEqual({ domain: 'example.com.pl', sub: 'www' });
    expect(splitHost('a.b.example.de', ['de'])).toEqual({ domain: 'example.de', sub: 'a.b' });
    expect(splitHost('co.uk', ['uk'])).toBeNull();
    expect(splitHost('example.us', ['de'])).toBeNull();
    // Without a list: every supported country.
    expect(normalizeDomain('https://www.spiegel.de/politik')).toBe('spiegel.de');
    expect(normalizeDomain('shop.example.co.at')).toBe('example.co.at');
    expect(normalizeDomain('example.ch', ['de'])).toBeNull();
    expect(COUNTRIES.every((c) => c.initial)).toBe(true);
    expect(COUNTRIES).toHaveLength(32);
  });

  it('imports the chosen countries, caps Common Crawl per country outside Switzerland, changes with the setting', async () => {
    const r = await rig();
    // The choice and its validation.
    const initial = (await r.call('GET', API + '/countries')).body;
    expect(initial.perCountry).toBe(50_000);
    expect(initial.countries.find((c: { tld: string }) => c.tld === 'de')).toMatchObject({ name: 'Germany', chosen: true, swiss: false, known: 0, found: 0 });
    expect(initial.countries.find((c: { tld: string }) => c.tld === 'nl')).toMatchObject({ chosen: true });
    expect((await r.call('PUT', API + '/countries', { countries: [] })).status).toBe(400);
    expect((await r.call('PUT', API + '/countries', { countries: ['ch', 'xx'] })).status).toBe(400);
    expect((await r.call('PUT', API + '/countries', { countries: ['ch'], perCountry: -1 })).status).toBe(400);

    // Switzerland, Germany, Austria, the UK; two Common Crawl domains per country outside Switzerland.
    const saved = await r.call('PUT', API + '/countries', { countries: ['ch', 'de', 'at', 'uk'], perCountry: 2 });
    expect(saved.status).toBe(200);
    expect(await readCountrySettings(r.store)).toEqual({ countries: ['ch', 'de', 'at', 'uk'], perCountry: 2 });
    expect((await r.activity.recent()).entries.map((e) => e.message).join(' ')).toContain('Countries changed; removed Liechtenstein, Italy, France');

    await r.refresh('tranco');
    expect(await r.domainsOf('source=tranco')).toEqual(['bbc.co.uk', 'google.de', 'orf.at', 'switch.ch']);
    await r.refresh('commoncrawl');
    // spiegel.de and zeit.de are the best two German ones; bild.de is over the cap; gov.uk is a suffix.
    expect(await r.domainsOf('source=commoncrawl')).toEqual(['admin.ch', 'derstandard.at', 'spiegel.de', 'switch.ch', 'zeit.de']);
    // Subdomains: every Swiss one; elsewhere only those of known domains (unknown.de isn't).
    await r.refresh('commoncrawl-hosts');
    const hosts = (await r.call('GET', API + '/lists')).body.known;
    expect(hosts.hosts).toBe(3);

    // The country filter on the Domains view and the counts per country.
    expect(await r.domainsOf('country=de')).toEqual(['google.de', 'spiegel.de', 'zeit.de']);
    expect((await r.call('GET', API + '/domains?country=de,xx')).status).toBe(400);
    const after = (await r.call('GET', API + '/countries')).body.countries;
    expect(after.find((c: { tld: string }) => c.tld === 'de').known).toBe(3);
    expect(after.find((c: { tld: string }) => c.tld === 'ch').known).toBe(2);

    // A run over all known domains of one country, named after it.
    const job = await r.call('POST', API + '/jobs', { list: 'all', countries: ['at'], trial: 10, enrich: false, subdomains: false, ct: false });
    expect(job.status).toBe(201);
    expect(job.body.job).toMatchObject({ name: "Top 10 – All known domains in Austria", total: 2 });
    expect((await r.call('POST', API + '/jobs', { list: 'tranco', countries: ['at'] })).status).toBe(400);

    // Per country: each country's best ranked N (here 1: google.de, bbc.co.uk, switch.ch, orf.at).
    const pc = await r.call('POST', API + '/jobs', { list: 'all', trial: 1, perCountry: true, enrich: false, subdomains: false, ct: false });
    expect(pc.status).toBe(201);
    expect(pc.body.job).toMatchObject({ name: 'Top 1 per country – All known domains', total: 4, limit: null, filter: { perCountry: 1 } });
    expect((await r.call('POST', API + '/jobs', { list: 'all', trial: 1, perCountry: true, pick: 'random' })).status).toBe(400);
    expect((await r.call('POST', API + '/jobs', { list: 'tranco', trial: 1, perCountry: true })).status).toBe(400);
    expect((await r.call('POST', API + '/jobs', { list: 'all', perCountry: true })).status).toBe(400);
    // The cut comes first: of the top 2 per country, only the German ones (and still no third).
    expect(await r.store.materialize('pc-de', 'all', 'top', null, { source: null, unscanned: false, countries: ['de'], perCountry: 2 })).toBe(2);
    // Same depth: each country's best ranked 1.
    expect((await r.store.countryReport(1)).find((c) => c.tld === 'de')).toMatchObject({ known: 1 });
    expect((await r.call('GET', API + '/report?depth=50')).status).toBe(400);
    expect((await r.call('GET', API + '/report?depth=1000')).body).toMatchObject({ depth: 1000 });

    expect((await r.call('PUT', API + '/countries', { countries: ['ch', 'li'], perCountry: 1000 })).status).toBe(200);
    expect(await readCountrySettings(r.store)).toEqual({ countries: ['ch', 'li'], perCountry: 1000 });
  });

  it('filters results by country and skips the Swiss register elsewhere', async () => {
    const r = await rig();
    await r.store.putResult('single', { rank: 1, enriched: true, row: { ...emptyRow(), domain: 'kunde.ch', rank: '1', tools: 'drupal' } });
    await r.store.putResult('single', { rank: 2, enriched: true, row: { ...emptyRow(), domain: 'kunde.de', rank: '2', tools: 'drupal' } });
    // The report per country: known, scanned, found.
    await r.store.mergeDomains('tranco', [{ rank: 1, domain: 'kunde.ch', info: {} }, { rank: 2, domain: 'kunde.de', info: {} }, { rank: 3, domain: 'other.de', info: {} }]);
    const report = (await r.call('GET', API + '/countries/report')).body;
    expect(report.countries).toEqual([
      { tld: 'de', name: 'Germany', known: 2, scanned: 1, found: 1, multilingual: 0, leads60: 0 },
      { tld: 'ch', name: 'Switzerland', known: 1, scanned: 1, found: 1, multilingual: 0, leads60: 0 },
    ]);
    expect(report.total).toEqual({ known: 3, scanned: 2, found: 2, multilingual: 0, leads60: 0 });
    // The Reports tab's data, for all countries and for one.
    const all = (await r.call('GET', API + '/report')).body;
    expect(all).toMatchObject({ found: 2, tools: { drupal: 2 }, categories: { drupal: 'cms' }, agencies: 0, countries: [] });
    expect(all.leadBands).toHaveLength(10);
    expect(all.leadBands.reduce((a: number, b: number) => a + b, 0)).toBe(2);
    expect(all.langCounts).toEqual([2, 0, 0, 0, 0]);
    expect(all.perDay.reduce((a: number, d: { n: number }) => a + d.n, 0)).toBe(2);
    expect(all.byCountry.map((c: { tld: string }) => c.tld)).toEqual(['de', 'ch']);
    expect(all.toolsByCountry).toEqual({ ch: { drupal: 1 }, de: { drupal: 1 } });
    expect(all.langsByCountry).toEqual({ ch: {}, de: {} });
    expect(all.langsByTool).toEqual({ drupal: {} });
    const onlyDe = (await r.call('GET', API + '/report?country=de')).body;
    expect(onlyDe).toMatchObject({ found: 1, countries: ['de'] });
    // The CMS-by-country chart always compares every country.
    expect(onlyDe.toolsByCountry).toEqual({ ch: { drupal: 1 }, de: { drupal: 1 } });
    expect((await r.call('GET', API + '/report?country=xx')).status).toBe(400);
    const de = (await r.call('GET', API + '/results?country=de')).body;
    expect(de.rows.map((x: { domain: string }) => x.domain)).toEqual(['kunde.de']);
    expect((await r.call('GET', API + '/agencies?country=de')).body.total).toBe(0);
    // Uploads take any supported country, whatever is ticked.
    await r.call('PUT', API + '/countries', { countries: ['ch'] });
    const list = await saveUpload(r.store, 'upload-test', 'Test', 'kunde.de\nhttps://www.kunde.co.uk/\nkunde.ch\nkunde.us\n');
    expect(list.count).toBe(3);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)('countries on Postgres', () => {
  it('filters domains, results, runs and agencies by country in SQL', async () => {
    const url = process.env.TEST_DATABASE_URL ?? '';
    await ensureDatabase(url);
    const store = new PostgresScanStore(url);
    await store.migrate();
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    const clean = () => admin.query('TRUNCATE scan_results, scan_domains, scan_job_domains');
    await clean();
    try {
      await store.mergeDomains('tranco', ['kunde.ch', 'kunde.de', 'shop.de', 'kunde.co.uk'].map((domain, i) => ({ rank: i + 1, domain, info: { tranco_rank: i + 1 } })));
      for (const [i, domain] of ['kunde.ch', 'kunde.de', 'kunde.co.uk'].entries()) {
        await store.putResult('single', { rank: i + 1, enriched: true, row: { ...emptyRow(), domain, rank: String(i + 1), tools: 'drupal', agency: 'Muster', agency_url: 'muster.eu' } });
      }
      expect((await store.registryStats()).byCountry).toEqual({ ch: 1, de: 2, uk: 1 });
      expect((await store.registryStats()).foundByCountry).toEqual({ ch: 1, de: 1, uk: 1 });
      expect([...(await store.knownDomains(['de', 'uk']))].sort()).toEqual(['kunde.co.uk', 'kunde.de', 'shop.de']);
      const de = await store.domains({ countries: ['de'], sort: { key: 'rank', dir: 'asc' }, offset: 0, limit: 10 });
      expect(de.rows.map((d) => d.domain)).toEqual(['kunde.de', 'shop.de']);
      expect(de.statusCounts).toMatchObject({ all: 2, found: 1 });
      expect(await store.resultCount(null, undefined, undefined, { countries: ['uk', 'ch'] })).toBe(2);
      expect((await store.results(null, { offset: 0, limit: 10, countries: ['de'] })).map((r) => r.row.domain)).toEqual(['kunde.de']);
      expect((await store.agencies({ countries: ['de'], offset: 0, limit: 10 })).rows[0]).toMatchObject({ key: 'muster.eu', sites: 1 });
      expect((await store.agencies({ offset: 0, limit: 10 })).rows[0]).toMatchObject({ sites: 3 });
      expect(await store.countryReport()).toEqual([
        { tld: 'de', known: 2, scanned: 1, found: 1, multilingual: 0, leads60: 0 },
        { tld: 'ch', known: 1, scanned: 1, found: 1, multilingual: 0, leads60: 0 },
        { tld: 'uk', known: 1, scanned: 1, found: 1, multilingual: 0, leads60: 0 },
      ]);
      const rep = await store.report(['de', 'uk']);
      expect(rep).toMatchObject({ found: 2, tools: { drupal: 2 }, agencies: 1, langCounts: [2, 0, 0, 0, 0] });
      expect(rep.leadBands.reduce((x, y) => x + y, 0)).toBe(2);
      expect(rep.perDay.reduce((x, d) => x + d.n, 0)).toBe(2);
      expect((await store.report()).found).toBe(3);
      expect(rep.toolsByCountry).toEqual({ ch: { drupal: 1 }, de: { drupal: 1 }, uk: { drupal: 1 } });
      expect(rep.langsByCountry).toEqual({});
      expect(rep.langsByTool).toEqual({});
      expect(await store.materialize('job-de', 'all', 'top', null, { source: null, unscanned: false, countries: ['de'] })).toBe(2);
      expect(await store.materialize('job-all', 'all', 'top', null, { source: null, unscanned: false })).toBe(4);
      // Per country: the top 1 of each (kunde.ch, kunde.de, kunde.co.uk); all scanned, so none left;
      // the top 2 not scanned yet: only shop.de (the cut first, then the filter).
      expect(await store.materialize('pc-1', 'all', 'top', 5, { source: null, unscanned: false, perCountry: 1 })).toBe(3);
      expect(await store.materialize('pc-1u', 'all', 'top', null, { source: null, unscanned: true, perCountry: 1 })).toBe(0);
      expect(await store.materialize('pc-2u', 'all', 'top', null, { source: null, unscanned: true, perCountry: 2 })).toBe(1);
      expect((await store.jobDomains('pc-2u', 0, 10)).map((d) => d.domain)).toEqual(['shop.de']);
      // Same depth: each country's best ranked 1 (shop.de, rank 3, is out). The ranking is stored
      // once (all four the first time, nothing when nothing changed).
      expect(await store.rankCountries()).toBe(4);
      expect(await store.rankCountries()).toBe(0);
      const full = await store.fullReport(undefined, 1);
      expect(full.byCountry.find((c) => c.tld === 'de')).toMatchObject({ known: 1, found: 1 });
      expect(full.data.found).toBe(3);
      // Postgres can't grow a parallel worker's shared memory (/dev/shm full): the query runs again without workers.
      const pool = (store as unknown as { pool: { query: (...a: unknown[]) => Promise<unknown> } }).pool;
      const query = pool.query.bind(pool);
      let failed = 0;
      pool.query = (...a: unknown[]) => {
        if (!failed && typeof a[0] === 'string' && a[0].includes('unnest(tools)')) {
          failed++;
          return Promise.reject(Object.assign(new Error('could not resize shared memory segment "/PostgreSQL.1" to 8388608 bytes: No space left on device'), { code: '53100' }));
        }
        return query(...a);
      };
      const again = await store.fullReport(undefined, 1);
      pool.query = query;
      expect(failed).toBe(1);
      expect(again.data.found).toBe(3);
      expect(again.data.toolsByCountry).toEqual(full.data.toolsByCountry);
      expect((await store.countryReport()).find((c) => c.tld === 'de')).toMatchObject({ known: 2 });
    } finally {
      await clean();
      await admin.end();
      await store.close();
    }
  });
});
