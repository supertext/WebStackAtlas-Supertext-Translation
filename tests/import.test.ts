import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { emptyRow } from '../src/scan/detect.js';
import { PostgresScanStore } from '../src/scan/store.js';
import { ensureDatabase } from '../src/store/database.js';
import { importFromToolbox } from '../src/store/import.js';

// The one-time move from the Agent Toolbox's database. Needs a Postgres (TEST_DATABASE_URL); the
// source and target databases are made next to it.
const base = process.env.TEST_DATABASE_URL ?? '';
const named = (name: string) => {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
};

async function fresh(name: string): Promise<string> {
  const url = named(name);
  const admin = new pg.Client({ connectionString: named('postgres') });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.end();
  await ensureDatabase(url);
  return url;
}

const count = async (url: string, table: string) => {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const { rows } = await c.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`);
  await c.end();
  return Number(rows[0].n);
};

describe.skipIf(!base)('import from the Agent Toolbox', () => {
  it('copies every scan table and the access list once, in one go', async () => {
    const sourceUrl = await fresh('web_stack_atlas_import_source');
    const targetUrl = await fresh('web_stack_atlas_import_target');

    // The Toolbox's database: the same scan tables, its access list under its old name.
    const source = new PostgresScanStore(sourceUrl);
    await source.migrate();
    await source.mergeDomains('tranco', [{ rank: 1, domain: 'kunde.ch', info: {} }, { rank: 2, domain: 'kunde.de', info: {} }, { rank: 3, domain: 'other.at', info: {} }]);
    await source.putResult('single', { rank: 1, enriched: true, row: { ...emptyRow(), domain: 'kunde.ch', rank: '1', tools: 'drupal', company: 'Kunde AG' } });
    await source.putResult('single', { rank: 2, enriched: false, row: { ...emptyRow(), domain: 'kunde.de', rank: '2', tools: 'wordpress hugo' } });
    await source.rankCountries();
    await source.close();
    const c = new pg.Client({ connectionString: sourceUrl });
    await c.connect();
    await c.query(`CREATE TABLE toolbox_access (entry TEXT PRIMARY KEY, added_by TEXT, added_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await c.query(`INSERT INTO toolbox_access (entry, added_by) VALUES ('@supertext.ch', 'Sue Super')`);
    await c.query(`INSERT INTO scan_cache (key, value) VALUES ('settings:countries', '{"countries":["ch","de"],"perCountry":50000}')`);
    // A cached lookup with nothing found: the JSON value null, which must stay JSON null.
    await c.query(`INSERT INTO scan_cache (key, value) VALUES ('zefix:CHE-000.000.000', 'null'::jsonb)`);
    // An older table in the Toolbox: no updated_at, which is NOT NULL with a default here.
    await c.query('ALTER TABLE scan_cache DROP COLUMN updated_at');
    await c.end();

    // This service's database: its tables, empty.
    const target = new PostgresScanStore(targetUrl);
    await target.migrate();
    await target.close();

    const progress: string[] = [];
    const result = await importFromToolbox(sourceUrl, targetUrl, (m) => progress.push(m));
    expect(result.status).toBe('imported');
    expect(result.rows).toMatchObject({ scan_domains: 3, scan_results: 2, scan_access: 1, scan_cache: 2 });
    for (const t of ['scan_domains', 'scan_results', 'scan_cache']) expect(await count(targetUrl, t)).toBe(await count(sourceUrl, t));
    expect(await count(targetUrl, 'scan_access')).toBe(1);

    // The copy works like the original: results with their rows, ranks per country, settings.
    const copy = new PostgresScanStore(targetUrl);
    const all = await copy.results(null, { offset: 0, limit: 10 });
    expect(all.map((r) => r.row.domain).sort()).toEqual(['kunde.ch', 'kunde.de']);
    expect(all.find((r) => r.row.domain === 'kunde.ch')?.row.company).toBe('Kunde AG');
    expect((await copy.fullReport(undefined, 1)).data.found).toBe(2);
    await copy.close();

    // A second start with the setting still there does nothing.
    expect((await importFromToolbox(sourceUrl, targetUrl)).status).toBe('skipped');
    expect(await count(targetUrl, 'scan_domains')).toBe(3);
  });

  it('leaves this database empty when the copy fails part-way', async () => {
    const sourceUrl = await fresh('web_stack_atlas_import_source2');
    const targetUrl = await fresh('web_stack_atlas_import_target2');
    const source = new PostgresScanStore(sourceUrl);
    await source.migrate();
    await source.mergeDomains('tranco', [{ rank: 1, domain: 'kunde.ch', info: {} }]);
    await source.close();
    const target = new PostgresScanStore(targetUrl);
    await target.migrate();
    await target.close();
    // A results table here that can't take the source's rows: the import fails after copying domains.
    const t = new pg.Client({ connectionString: targetUrl });
    await t.connect();
    await t.query('ALTER TABLE scan_hosts ADD COLUMN must_have TEXT NOT NULL DEFAULT NULL');
    await t.end();
    const c = new pg.Client({ connectionString: sourceUrl });
    await c.connect();
    await c.query("INSERT INTO scan_hosts (domain, sub) VALUES ('kunde.ch', 'shop')");
    await c.end();
    await expect(importFromToolbox(sourceUrl, targetUrl)).rejects.toThrow('scan_hosts: Postgres 23502 (column must_have)');
    expect(await count(targetUrl, 'scan_domains')).toBe(0);
  });
});

describe.skipIf(!base)('rename of the database to Web Stack Atlas', () => {
  it('renames the legacy database once, with its data, and drops its other connections', async () => {
    const legacyUrl = await fresh('wsa_legacy_test');
    const target = named('wsa_renamed_test');
    const admin = new pg.Client({ connectionString: named('postgres') });
    await admin.connect();
    await admin.query('DROP DATABASE IF EXISTS "wsa_renamed_test" WITH (FORCE)');
    await admin.end();
    const old = new pg.Client({ connectionString: legacyUrl });
    await old.connect();
    old.on('error', () => undefined);
    await old.query('CREATE TABLE marker (v TEXT)');
    await old.query("INSERT INTO marker VALUES ('kept')");
    // An open connection, like the previous deployment's.
    expect(await ensureDatabase(target, 'wsa_legacy_test')).toBe(target);
    await old.end().catch(() => undefined);
    const c = new pg.Client({ connectionString: target });
    await c.connect();
    expect((await c.query('SELECT v FROM marker')).rows).toEqual([{ v: 'kept' }]);
    await c.end();
    // Second start: nothing to do.
    expect(await ensureDatabase(target, 'wsa_legacy_test')).toBe(target);
  });

  it('creates a new database when there is no legacy one', async () => {
    const admin = new pg.Client({ connectionString: named('postgres') });
    await admin.connect();
    await admin.query('DROP DATABASE IF EXISTS "wsa_new_test" WITH (FORCE)');
    await admin.end();
    expect(await ensureDatabase(named('wsa_new_test'), 'wsa_absent_test')).toBe(named('wsa_new_test'));
  });
});
