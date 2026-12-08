import pg from 'pg';

/** The database's names before and after the service was renamed to Web Stack Atlas (8 December 2026). */
export const LEGACY_DATABASE = 'supertext_system_scan';
export const DATABASE = 'supertext_web_stack_atlas';

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/**
 * Creates the database named in the URL if it doesn't exist (the shared server has several) and
 * returns the URL to use. When it doesn't exist but `legacy` does, the legacy database is renamed
 * (other connections to it, the previous deployment's, are ended first); if that fails, the legacy
 * database is used as it is, never a new empty one.
 */
export async function ensureDatabase(databaseUrl: string, legacy: string | null = null): Promise<string> {
  const url = new URL(databaseUrl);
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!name || name === 'postgres') return databaseUrl;
  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  const exists = async (db: string) => ((await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [db])).rowCount ?? 0) > 0;
  try {
    if (await exists(name)) return databaseUrl;
    if (legacy && legacy !== name && (await exists(legacy))) {
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [legacy]);
          await admin.query(`ALTER DATABASE ${quote(legacy)} RENAME TO ${quote(name)}`);
          console.log(`Renamed database ${legacy} to ${name}.`);
          return databaseUrl;
        } catch (error) {
          if (attempt === 5) {
            console.warn(`Could not rename database ${legacy} to ${name} (${(error as { code?: string }).code ?? 'error'}); using ${legacy}.`);
            const old = new URL(databaseUrl);
            old.pathname = `/${legacy}`;
            return old.toString();
          }
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    }
    await admin.query(`CREATE DATABASE ${quote(name)}`);
    console.log(`Created database ${name}.`);
    return databaseUrl;
  } finally {
    await admin.end();
  }
}
