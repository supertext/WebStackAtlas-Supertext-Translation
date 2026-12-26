import { serve } from '@hono/node-server';
import { AccessList } from './access.js';
import { Activity } from './activity.js';
import { createApp } from './app.js';
import { ApiKeys } from './keys.js';
import { Members } from './members.js';
import { loadConfig } from './config.js';
import { AccessRequests } from './requests.js';
import { PostgresScanStore } from './scan/store.js';
import { DATABASE, ensureDatabase, LEGACY_DATABASE } from './store/database.js';
import { PostgresDiskMeter } from './store/disk.js';
import { ImportError, importFromToolbox } from './store/import.js';
import { VERSION } from './version.js';

const config = loadConfig();

async function main() {
  // Everything goes through a signed-in person: without sign-in nobody could use the service.
  if (!config.oidc) throw new Error('Supertext sign-in is not set up: set OIDC_ISSUER, OIDC_CLIENT_ID and SESSION_SECRET.');

  const activity = new Activity();
  const access = new AccessList();
  const requests = new AccessRequests();
  const keys = new ApiKeys();
  const members = new Members();
  let disk: PostgresDiskMeter | null = null;

  // The HTTP server answers /health from the start (Railway's health check), and everything else
  // with 503 until the service is ready: a first import can take several minutes.
  let ready: ReturnType<typeof createApp> | null = null;
  serve(
    {
      port: config.port,
      fetch: (req) => {
        if (ready) return ready.fetch(req);
        if (new URL(req.url).pathname === '/health') return Response.json({ status: 'starting', version: VERSION });
        return Response.json({ error: { code: 'starting', message: 'Web Stack Atlas is starting. Try again in a minute.' } }, { status: 503, headers: { 'Retry-After': '30' } });
      },
    },
    (info) => console.log(`Web Stack Atlas: listening on port ${info.port}.`),
  );

  if (config.databaseUrl) {
    // The database was supertext_system_scan before the rename; it is renamed once (see store/database.ts).
    const named = decodeURIComponent(new URL(config.databaseUrl).pathname.slice(1));
    config.databaseUrl = await ensureDatabase(config.databaseUrl, named === DATABASE ? LEGACY_DATABASE : null);
    await activity.usePostgres(config.databaseUrl);
    if (config.importFromDatabaseUrl) await importOnce(config.databaseUrl, config.importFromDatabaseUrl, activity);
    await access.usePostgres(config.databaseUrl);
    await requests.usePostgres(config.databaseUrl);
    await keys.usePostgres(config.databaseUrl);
    await members.usePostgres(config.databaseUrl);
    disk = new PostgresDiskMeter(config.databaseUrl, config.dbVolumeMb);
  } else {
    console.warn('Web Stack Atlas: DATABASE_URL is not set; lists, runs and results are kept in memory only and lost on restart.');
  }

  ready = createApp({ config, log: (l) => console.log(l), startScan: true, activity, access, requests, disk, keys, members });
  activity.info('service', `Started, version ${VERSION}.`);
}

/** The one-time move from the Agent Toolbox's database (see store/import.ts); a failure is logged and the service starts anyway. */
async function importOnce(databaseUrl: string, sourceUrl: string, activity: Activity) {
  // The scan's tables first (the import writes into them).
  const store = new PostgresScanStore(databaseUrl);
  try {
    await store.migrate();
  } finally {
    await store.close();
  }
  activity.info('service', 'Importing the scan data from the Agent Toolbox’s database…');
  try {
    const result = await importFromToolbox(sourceUrl, databaseUrl, (m) => activity.info('service', `Import: ${m}`));
    if (result.status === 'skipped') {
      activity.info('service', `Import skipped: ${result.reason}. Remove IMPORT_FROM_DATABASE_URL.`);
      return;
    }
    const counts = Object.entries(result.rows).map(([t, n]) => `${t} ${n.toLocaleString('de-CH')}`).join(', ');
    activity.info('service', `Import done in ${Math.round(result.ms / 1000)} s: ${counts}. Remove IMPORT_FROM_DATABASE_URL.`);
  } catch (error) {
    // ImportError's message names the table, code and column only; any other error could carry a connection string.
    const code = (error as { code?: string }).code;
    const what = error instanceof ImportError ? error.message : `${error instanceof Error ? error.name : 'error'}${code ? ` ${code}` : ''}`;
    activity.error('service', `Import failed (${what}); nothing was imported. It runs again at the next start.`);
  }
}

// Last line of defence: an error nobody awaited is logged, not a reason to take the service down.
process.on('unhandledRejection', (reason) => {
  console.error(`Web Stack Atlas: unhandled rejection (${reason instanceof Error ? reason.name : typeof reason}).`);
});

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Startup failed.');
  process.exit(1);
});
