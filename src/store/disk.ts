import pg from 'pg';

/**
 * How full the Postgres volume is. Web Stack Atlas shares its Postgres server (and so its volume)
 * with the CMS demos: when the volume is full, Postgres stops and takes all of them down. So big
 * imports check this first and stop when it gets close (see scan/sources.ts).
 *
 * Postgres can't tell the size of the volume, only what it uses: every database plus the
 * write-ahead log (pg_wal). The volume size comes from TOOLBOX_DB_VOLUME_MB.
 */

export interface DiskUsage {
  /** Bytes of every database on the server, largest first. */
  databases: { name: string; bytes: number }[];
  /** Bytes in pg_wal; null when the database user may not read it. */
  walBytes: number | null;
  usedBytes: number;
  /** From TOOLBOX_DB_VOLUME_MB; null when not set (0). */
  volumeBytes: number | null;
  /** usedBytes / volumeBytes, 0..1; null without a volume size. */
  share: number | null;
  measuredAt: string;
}

/** Imports stop above this share of the volume. */
export const DISK_STOP_SHARE = 0.85;

export interface DiskMeter {
  measure(maxAgeMs?: number): Promise<DiskUsage>;
  /** Throws an Error with a message for people when the volume is fuller than DISK_STOP_SHARE. */
  check(): Promise<DiskUsage>;
}

export function diskFullMessage(u: DiskUsage): string {
  const mb = (b: number) => `${Math.round(b / 1024 / 1024)} MB`;
  return `The database disk is ${Math.round((u.share ?? 0) * 100)} % full (${mb(u.usedBytes)} of ${mb(u.volumeBytes ?? 0)}). Stopped before it fills up and takes the shared Postgres down. Make the Postgres volume larger (and set TOOLBOX_DB_VOLUME_MB) or free space.`;
}

export class PostgresDiskMeter implements DiskMeter {
  private readonly pool: pg.Pool;
  private last: DiskUsage | null = null;

  constructor(databaseUrl: string, private readonly volumeMb: number) {
    this.pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    this.pool.on('error', () => undefined);
  }

  async measure(maxAgeMs = 15000): Promise<DiskUsage> {
    if (this.last && Date.now() - Date.parse(this.last.measuredAt) < maxAgeMs) return this.last;
    const { rows } = await this.pool.query<{ name: string; bytes: string }>(
      'SELECT datname AS name, pg_database_size(datname) AS bytes FROM pg_database WHERE datallowconn ORDER BY 2 DESC',
    );
    let walBytes: number | null = null;
    try {
      const wal = await this.pool.query<{ bytes: string | null }>('SELECT sum(size) AS bytes FROM pg_ls_waldir()');
      walBytes = Number(wal.rows[0]?.bytes ?? 0);
    } catch {
      // Needs superuser or pg_monitor; without it the share is a bit low.
    }
    const databases = rows.map((r) => ({ name: r.name, bytes: Number(r.bytes) }));
    const usedBytes = databases.reduce((s, d) => s + d.bytes, 0) + (walBytes ?? 0);
    const volumeBytes = this.volumeMb > 0 ? this.volumeMb * 1024 * 1024 : null;
    this.last = { databases, walBytes, usedBytes, volumeBytes, share: volumeBytes ? usedBytes / volumeBytes : null, measuredAt: new Date().toISOString() };
    return this.last;
  }

  async check(): Promise<DiskUsage> {
    const u = await this.measure(0);
    if (u.share !== null && u.share > DISK_STOP_SHARE) throw new Error(diskFullMessage(u));
    return u;
  }

  async close() {
    await this.pool.end();
  }
}

/** Tests and runs without a database: a fixed answer. */
export class FixedDiskMeter implements DiskMeter {
  constructor(public usage: Omit<DiskUsage, 'measuredAt'>) {}
  async measure() {
    return { ...this.usage, measuredAt: new Date().toISOString() };
  }
  async check() {
    const u = await this.measure();
    if (u.share !== null && u.share > DISK_STOP_SHARE) throw new Error(diskFullMessage(u));
    return u;
  }
}
