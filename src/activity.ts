import pg from 'pg';

/**
 * The activity log: what the service did in the background (downloads, scans, uploads,
 * restarts, problems), for people. Shown in the Activity tab of the browser pages and by
 * Every entry also goes to the console (Railway's log).
 *
 * Messages are written by the service itself, never copied from a request: no tokens, keys,
 * codes, links with secrets, query strings or bodies (see CLAUDE.md → Never log).
 *
 * Postgres keeps the last MAX_ROWS entries (table scan_activity). The last MEMORY_ROWS
 * also stay in memory, so the log still answers while the database is down — which is
 * exactly when it's needed most.
 */

export type ActivityLevel = 'info' | 'warn' | 'error';

export interface ActivityEntry {
  id: number;
  at: string;
  level: ActivityLevel;
  /** What it's about: "web-stack-atlas" or "service". */
  source: string;
  message: string;
}

export interface ActivityQuery {
  source?: string;
  /** warn: warnings and errors; error: errors only. */
  level?: ActivityLevel;
  /** Entries older than this id (paging back). */
  before?: number;
  limit?: number;
}

const MEMORY_ROWS = 1000;
const MAX_ROWS = 20000;
const LEVELS: ActivityLevel[] = ['info', 'warn', 'error'];

export function isLevel(value: unknown): value is ActivityLevel {
  return typeof value === 'string' && (LEVELS as string[]).includes(value);
}

export class Activity {
  private readonly memory: ActivityEntry[] = [];
  private nextId = 1;
  private pool: pg.Pool | null = null;
  private writing: Promise<void> = Promise.resolve();
  private storedOk = true;

  constructor(private readonly options: { console?: boolean } = {}) {}

  /** Persists entries in this database (the service's own). Call before `start`. */
  async usePostgres(databaseUrl: string) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    // A lost connection is an event of the pool, not of a query: without a listener Node ends the process.
    pool.on('error', () => undefined);
    await pool.query(`CREATE TABLE IF NOT EXISTS scan_activity (
      id BIGSERIAL PRIMARY KEY,
      at TIMESTAMPTZ NOT NULL DEFAULT now(),
      level TEXT NOT NULL,
      source TEXT NOT NULL,
      message TEXT NOT NULL
    )`);
    // Entries from before the rename to Web Stack Atlas (8 December 2026).
    await pool.query(`UPDATE scan_activity SET source = 'web-stack-atlas' WHERE source = 'system-scan'`);
    const { rows } = await pool.query<{ id: string; at: Date; level: ActivityLevel; source: string; message: string }>(
      `SELECT id, at, level, source, message FROM scan_activity ORDER BY id DESC LIMIT ${MEMORY_ROWS}`,
    );
    // Older entries first in memory; new ids continue after the stored ones.
    for (const r of rows.reverse()) this.memory.push({ id: Number(r.id), at: r.at.toISOString(), level: r.level, source: r.source, message: r.message });
    this.nextId = (this.memory.at(-1)?.id ?? 0) + 1;
    this.pool = pool;
  }

  info(source: string, message: string) {
    this.add('info', source, message);
  }
  warn(source: string, message: string) {
    this.add('warn', source, message);
  }
  error(source: string, message: string) {
    this.add('error', source, message);
  }

  add(level: ActivityLevel, source: string, message: string) {
    const entry: ActivityEntry = { id: this.nextId++, at: new Date().toISOString(), level, source, message: message.slice(0, 500) };
    this.memory.push(entry);
    if (this.memory.length > MEMORY_ROWS) this.memory.splice(0, this.memory.length - MEMORY_ROWS);
    if (this.options.console !== false) {
      const line = `[${source}] ${entry.message}`;
      if (level === 'error') console.error(line);
      else if (level === 'warn') console.warn(line);
      else console.log(line);
    }
    this.persist(entry);
  }

  /** Newest first. */
  async recent(query: ActivityQuery = {}): Promise<{ entries: ActivityEntry[]; stored: boolean }> {
    const limit = Math.min(500, Math.max(1, query.limit ?? 100));
    const min = query.level === 'error' ? 2 : query.level === 'warn' ? 1 : 0;
    const keep = (e: ActivityEntry) =>
      LEVELS.indexOf(e.level) >= min && (!query.source || e.source === query.source) && (query.before === undefined || e.id < query.before);
    // Memory has everything recent; the database only adds older entries when paging back.
    const fromMemory = this.memory.filter(keep).reverse().slice(0, limit);
    if (!this.pool || fromMemory.length >= limit || (this.memory.length < MEMORY_ROWS && query.before === undefined)) {
      return { entries: fromMemory, stored: this.storedOk };
    }
    try {
      await this.writing;
      const { rows } = await this.pool.query<{ id: string; at: Date; level: ActivityLevel; source: string; message: string }>(
        `SELECT id, at, level, source, message FROM scan_activity
         WHERE level = ANY($1::text[]) AND ($2::text IS NULL OR source = $2) AND ($3::bigint IS NULL OR id < $3)
         ORDER BY id DESC LIMIT $4`,
        [LEVELS.slice(min), query.source ?? null, query.before ?? null, limit],
      );
      return { entries: rows.map((r) => ({ id: Number(r.id), at: r.at.toISOString(), level: r.level, source: r.source, message: r.message })), stored: true };
    } catch {
      return { entries: fromMemory, stored: false };
    }
  }

  /** Waits for pending writes (tests, shutdown). */
  async flush() {
    await this.writing;
  }

  async close() {
    await this.writing;
    await this.pool?.end();
  }

  private persist(entry: ActivityEntry) {
    const pool = this.pool;
    if (!pool) return;
    // One after the other, so ids keep their order; a failed write keeps the entry in memory only.
    this.writing = this.writing.then(async () => {
      try {
        await pool.query('INSERT INTO scan_activity (id, at, level, source, message) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING', [
          entry.id, entry.at, entry.level, entry.source, entry.message,
        ]);
        if (entry.id % 500 === 0) await pool.query('DELETE FROM scan_activity WHERE id <= $1', [entry.id - MAX_ROWS]);
        this.storedOk = true;
      } catch {
        this.storedOk = false;
      }
    });
  }
}
