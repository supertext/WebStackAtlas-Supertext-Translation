import pg from 'pg';

/**
 * One-time move of the scan's data from the Agent Toolbox's database (`supertext_toolbox`, where
 * the scan lived until 26 November 2026) into this service's own database. Runs at start-up when
 * IMPORT_FROM_DATABASE_URL is set, and only while this database holds no domains and no results,
 * so a later restart with the setting still there does nothing. Everything goes in one transaction:
 * if anything fails, this database stays empty and the next start tries again.
 *
 * Rows are read with a cursor (one snapshot of the source) and written in batches through
 * json_populate_recordset, which matches columns by name: a column the source doesn't have yet
 * stays NULL. The activity log isn't moved (it starts fresh here).
 */

/** Source table → table here, in an order that respects how they refer to each other. */
export const IMPORTED_TABLES: [string, string][] = [
  ['scan_cache', 'scan_cache'],
  ['scan_lists', 'scan_lists'],
  ['scan_list_domains', 'scan_list_domains'],
  ['scan_domains', 'scan_domains'],
  ['scan_hosts', 'scan_hosts'],
  ['scan_jobs', 'scan_jobs'],
  ['scan_job_domains', 'scan_job_domains'],
  ['scan_results', 'scan_results'],
  ['toolbox_access', 'scan_access'],
];

const BATCH = 2000;

/** Which table failed, with the Postgres code: enough to fix it, and nothing from the rows or the connection. */
export class ImportError extends Error {
  readonly code?: string;
  readonly column?: string;
  constructor(readonly table: string, cause: unknown) {
    const e = cause as { code?: string; column?: string };
    super(`${table}: Postgres ${e?.code ?? 'error'}${e?.column ? ` (column ${e.column})` : ''}`);
    this.name = 'ImportError';
    this.code = e?.code;
    this.column = e?.column;
  }
}

/** Column names the source and the target table both have, in the target's order. */
async function sharedColumns(source: pg.Client, target: pg.Client, from: string, to: string): Promise<string[]> {
  const q = 'SELECT column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position';
  const have = new Set((await source.query<{ c: string }>(q, [from])).rows.map((r) => r.c));
  return (await target.query<{ c: string }>(q, [to])).rows.map((r) => r.c).filter((c) => have.has(c));
}

export interface ImportResult {
  status: 'imported' | 'skipped';
  /** Why it was skipped. */
  reason?: string;
  /** Rows per table here. */
  rows: Record<string, number>;
  ms: number;
}

export async function importFromToolbox(sourceUrl: string, targetUrl: string, progress: (message: string) => void = () => undefined): Promise<ImportResult> {
  const started = Date.now();
  const rows: Record<string, number> = {};
  const source = new pg.Client({ connectionString: sourceUrl });
  const target = new pg.Client({ connectionString: targetUrl });
  // A lost connection must end this import, not the process.
  source.on('error', () => undefined);
  target.on('error', () => undefined);
  await source.connect();
  try {
    await target.connect();
    try {
      const { rows: here } = await target.query<{ n: string }>('SELECT (SELECT count(*) FROM scan_domains) + (SELECT count(*) FROM scan_results) AS n');
      if (Number(here[0].n) > 0) return { status: 'skipped', reason: 'this database already has domains or results', rows, ms: Date.now() - started };
      await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await target.query('BEGIN');
      // The Access list's table is made by AccessList.usePostgres, which reads it afterwards: make sure it's there.
      await target.query('CREATE TABLE IF NOT EXISTS scan_access (entry TEXT PRIMARY KEY, added_by TEXT, added_at TIMESTAMPTZ NOT NULL DEFAULT now())');
      for (const [from, to] of IMPORTED_TABLES) {
        const exists = await source.query<{ t: string | null }>('SELECT to_regclass($1)::text AS t', [from]);
        if (!exists.rows[0].t) {
          rows[to] = 0;
          continue;
        }
        // Only the columns both sides have: a column the source's (older) table lacks keeps its
        // default here instead of NULL (scan_cache.updated_at, 7 Dec 2026). Names come from the
        // catalogs and the fixed list above, never from a request, and are quoted.
        const columns = await sharedColumns(source, target, from, to);
        const list = columns.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
        await source.query(`DECLARE c NO SCROLL CURSOR FOR SELECT row_to_json(t) AS r FROM (SELECT ${list} FROM ${from}) t`);
        let n = 0;
        try {
          for (;;) {
            const batch = await source.query<{ r: unknown }>(`FETCH ${BATCH} FROM c`);
            if (!batch.rows.length) break;
            await target.query(`INSERT INTO ${to} (${list}) SELECT ${list} FROM json_populate_recordset(NULL::${to}, $1::json) ON CONFLICT DO NOTHING`, [JSON.stringify(batch.rows.map((x) => x.r))]);
            n += batch.rows.length;
            if (Math.floor(n / 200_000) > Math.floor((n - batch.rows.length) / 200_000)) progress(`${to}: ${n.toLocaleString('de-CH')} rows so far.`);
          }
        } catch (error) {
          throw new ImportError(to, error);
        }
        await source.query('CLOSE c');
        rows[to] = n;
      }
      await target.query('COMMIT');
      await source.query('COMMIT');
      return { status: 'imported', rows, ms: Date.now() - started };
    } catch (error) {
      await target.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      await target.end().catch(() => undefined);
    }
  } finally {
    await source.end().catch(() => undefined);
  }
}
