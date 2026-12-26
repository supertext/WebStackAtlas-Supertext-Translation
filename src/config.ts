/**
 * Settings, all from the environment (Railway variables). See docs/INSTALLATION.md → Settings.
 */

/**
 * Upstreams of the scan. Everything except the scanned websites themselves
 * (those are fetched directly, with the private-address guard in scan/http.ts).
 */
export interface ScanEndpoints {
  /** Tranco: latest list metadata (JSON with a `download` URL). */
  trancoLatest: string;
  /** Common Crawl web graph files, e.g. https://data.commoncrawl.org/projects/hyperlinkgraph */
  commonCrawlGraphs: string;
  /** Zefix (Swiss commercial register) REST backend used by zefix.ch. */
  zefix: string;
  /** Certificate Transparency search (Akeneo Cloud instance names). */
  crtSh: string;
  /** DNS-over-HTTPS JSON endpoints, used when plain DNS (UDP 53) doesn't work. */
  doh: string[];
  /** Supertext's integrations page: which integrations have a plugin (read once a day). */
  integrations: string;
}

export const SCAN_ENDPOINTS: ScanEndpoints = {
  trancoLatest: 'https://tranco-list.eu/api/lists/date/latest',
  commonCrawlGraphs: 'https://data.commoncrawl.org/projects/hyperlinkgraph',
  zefix: 'https://www.zefix.ch/ZefixREST/api/v1',
  crtSh: 'https://crt.sh',
  doh: ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'],
  integrations: 'https://integrations.supertext.com/en/integrations',
};

/** The scan upstreams under one base URL, as the scan stand-in serves them (tests only). */
export function scanStandInEndpoints(base: string): ScanEndpoints {
  const b = base.replace(/\/+$/, '');
  return {
    trancoLatest: `${b}/tranco/api/lists/date/latest`,
    commonCrawlGraphs: `${b}/commoncrawl`,
    zefix: `${b}/zefix`,
    crtSh: `${b}/crtsh`,
    doh: [`${b}/doh`],
    integrations: `${b}/integrations`,
  };
}

export interface ScanSettings {
  endpoints: ScanEndpoints;
  /** Domains scanned at the same time. */
  concurrency: number;
  /** Pause of each worker after a domain (ms), to spread the load (DNS, sites, Railway). */
  pauseMs: number;
  /** `auto` (plain DNS, DNS-over-HTTPS if that fails), `udp` or `doh`. */
  dns: 'auto' | 'udp' | 'doh';
  /** Resolvers for plain DNS. */
  resolvers: string[];
  /** Common Crawl web graph release, e.g. cc-main-2026-may-jun-jul. */
  commonCrawlGraph: string;
  /** Zefix requests per second (shared by the whole service). */
  zefixRps: number;
  /** Timeouts. */
  dnsTimeoutMs: number;
  httpTimeoutMs: number;
  /** Test only: the scanned websites may resolve to private addresses (the stand-in runs on 127.0.0.1). */
  allowPrivateAddresses: boolean;
  /** Test only: fetch https://<host>/<path> from <this>/<host>/<path> instead (the stand-in serves fake sites). */
  sitesBaseForTests: string;
}

/**
 * Sign-in to the browser pages with a Supertext account: OpenID Connect against Supertext's
 * Person Service, the same way as Supertext Plugin Health, with the client Supertext.WebstackAtlas.UI.
 */
export interface OidcSettings {
  /** https://www.supertext.com/person (http only for localhost outside production). */
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  scopes: string;
  /** Lower case. */
  allowedRoles: string[];
  /** Lower case addresses or @domains. */
  allowedEmails: string[];
  /** Lower case. Roles that may also change things (scans, lists, the Access list). */
  superAdminRoles: string[];
  /** At least 32 characters; signs the session and sign-in cookies. */
  sessionSecret: string;
}

export interface MailSettings {
  /** https://api.sendgrid.com (MAIL_SENDGRID_API_BASE, e.g. https://api.eu.sendgrid.com; the test stand-in in tests). */
  apiBase: string;
  apiKey: string;
  /** Sender verified at SendGrid, e.g. "Web Stack Atlas <scan@webstackatlas.com>". */
  from: string;
  /** Who gets the access requests. */
  to: string;
}

export interface Config {
  port: number;
  databaseUrl: string;
  /** One-time move of the scan's data from the Agent Toolbox's database (IMPORT_FROM_DATABASE_URL), see store/import.ts. */
  importFromDatabaseUrl: string;
  /** Size of the Postgres volume in MB (DB_VOLUME_MB): imports stop before it fills up. 0: no limit. */
  dbVolumeMb: number;
  /** Public address of the service, without trailing slash (the sign-in's redirect URI). */
  publicUrl: string;
  /** True when PUBLIC_URL is set (otherwise redirect URIs point at localhost). */
  publicUrlSet: boolean;
  scan: ScanSettings;
  /** E-mail for access requests (SendGrid); null when not set up. */
  mail: MailSettings | null;
  /** Public page: visitor scans per address and hour, and for everyone together per hour. */
  publicScansPerHour: number;
  publicScansPerHourTotal: number;
  /** Supertext sign-in; null when not set up (the server then refuses to start, see server.ts). */
  oidc: OidcSettings | null;
  /** The API (/api/v1): calls and scans per key and hour. */
  api: { requestsPerHour: number; scansPerHour: number };
  /** Members (signed up by e-mail): result rows they may read per day, single-site scans per hour. */
  members: { rowsPerDay: number; scansPerHour: number };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const oidc = oidcSettings(env);
  // Test-only: points every upstream and the scanned sites at the stand-in. Refused in production.
  const scanStandIn = env.SCAN_BASE_URL_FOR_TESTS ?? '';
  if (scanStandIn && env.NODE_ENV === 'production') {
    throw new Error('SCAN_BASE_URL_FOR_TESTS is for tests only and must not be set in production.');
  }
  const scanDns = (env.SCAN_DNS || 'auto').toLowerCase();
  if (!['auto', 'udp', 'doh'].includes(scanDns)) throw new Error('SCAN_DNS must be auto, udp or doh.');
  const commonCrawlGraph = env.SCAN_COMMONCRAWL_GRAPH || 'cc-main-2026-may-jun-jul';
  if (!/^cc-main-[a-z0-9-]+$/.test(commonCrawlGraph)) throw new Error('SCAN_COMMONCRAWL_GRAPH looks like cc-main-2026-may-jun-jul.');
  const mailKey = env.MAIL_SENDGRID_API_KEY ?? '';
  const mailBase = (env.MAIL_SENDGRID_API_BASE || 'https://api.sendgrid.com').replace(/\/+$/, '');
  if (!/^https:\/\/api(\.eu)?\.sendgrid\.com$/.test(mailBase)) throw new Error('MAIL_SENDGRID_API_BASE is https://api.sendgrid.com or https://api.eu.sendgrid.com.');
  const mailFrom = env.MAIL_FROM ?? '';
  const mailTo = env.ACCESS_REQUEST_MAIL_TO ?? '';
  const mail = mailKey && mailFrom && mailTo ? { apiBase: scanStandIn ? `${scanStandIn.replace(/\/+$/, '')}/sendgrid` : mailBase, apiKey: mailKey, from: mailFrom, to: mailTo } : null;
  return {
    port: Number(env.PORT || 8080),
    mail,
    publicScansPerHour: clamp(Number(env.PUBLIC_SCANS_PER_HOUR || 5), 0, 1000),
    publicScansPerHourTotal: clamp(Number(env.PUBLIC_SCANS_PER_HOUR_TOTAL || 60), 0, 10_000),
    api: {
      requestsPerHour: clamp(Number(env.API_REQUESTS_PER_HOUR || 1000), 1, 100_000),
      scansPerHour: clamp(Number(env.API_SCANS_PER_HOUR || 60), 0, 10_000),
    },
    members: {
      rowsPerDay: clamp(Number(env.MEMBER_ROWS_PER_DAY || 2000), 0, 1_000_000),
      scansPerHour: clamp(Number(env.MEMBER_SCANS_PER_HOUR || 10), 0, 10_000),
    },
    databaseUrl: env.DATABASE_URL ?? '',
    importFromDatabaseUrl: env.IMPORT_FROM_DATABASE_URL ?? '',
    dbVolumeMb: clamp(Number(env.DB_VOLUME_MB ?? 5000), 0, 10_000_000),
    publicUrl: (env.PUBLIC_URL ?? `http://localhost:${env.PORT || 8080}`).replace(/\/+$/, ''),
    publicUrlSet: Boolean(env.PUBLIC_URL),
    oidc,
    scan: {
      endpoints: scanStandIn ? scanStandInEndpoints(scanStandIn) : SCAN_ENDPOINTS,
      concurrency: clamp(Number(env.SCAN_CONCURRENCY || 40), 1, 400),
      // Against the test stand-in no pause, unless asked for.
      pauseMs: clamp(Number(env.SCAN_PAUSE_MS ?? (scanStandIn ? 0 : 500)) || 0, 0, 10_000),
      dns: scanDns as ScanSettings['dns'],
      resolvers: (env.SCAN_RESOLVERS || '1.1.1.1,8.8.8.8,9.9.9.9').split(',').map((r) => r.trim()).filter(Boolean),
      commonCrawlGraph,
      zefixRps: clamp(Number(env.SCAN_ZEFIX_RPS || 2), 0.1, 10),
      dnsTimeoutMs: Number(env.SCAN_DNS_TIMEOUT_MS || 3000),
      httpTimeoutMs: Number(env.SCAN_HTTP_TIMEOUT_MS || 8000),
      allowPrivateAddresses: Boolean(scanStandIn),
      sitesBaseForTests: scanStandIn ? `${scanStandIn.replace(/\/+$/, '')}/sites` : '',
    },
  };
}

function clamp(n: number, min: number, max: number): number {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}

const list = (value: string | undefined, fallback: string) =>
  (value ?? fallback).split(/[\s,]+/).map((v) => v.trim().toLowerCase()).filter(Boolean);

/** OIDC settings from OIDC_*; null when issuer or client id is missing. Throws when they're wrong. */
function oidcSettings(env: NodeJS.ProcessEnv): OidcSettings | null {
  const issuer = env.OIDC_ISSUER?.trim().replace(/\/+$/, '');
  const clientId = env.OIDC_CLIENT_ID?.trim();
  if (!issuer && !clientId) return null;
  if (!issuer || !clientId) throw new Error('Set both OIDC_ISSUER and OIDC_CLIENT_ID (or neither).');
  let url: URL;
  try {
    url = new URL(issuer);
  } catch {
    throw new Error('OIDC_ISSUER is not a URL.');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local && env.NODE_ENV !== 'production')) {
    throw new Error('OIDC_ISSUER must be an https URL (e.g. https://www.supertext.com/person).');
  }
  const sessionSecret = env.SESSION_SECRET ?? '';
  if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters (openssl rand -base64 48).');
  if (env.NODE_ENV === 'production' && !(env.PUBLIC_URL ?? '').startsWith('https://')) {
    throw new Error('Supertext sign-in needs PUBLIC_URL with https:// (the Person Service sends people back there).');
  }
  const scopes = env.OIDC_SCOPES?.trim() || 'openid profile email custom.profile';
  if (!scopes.split(' ').includes('openid')) throw new Error('OIDC_SCOPES must include openid.');
  const allowedRoles = list(env.OIDC_ALLOWED_ROLES, 'Administrator');
  const allowedEmails = list(env.OIDC_ALLOWED_EMAILS, '');
  if (!allowedRoles.length && !allowedEmails.length) throw new Error('Nobody could sign in: set OIDC_ALLOWED_ROLES or OIDC_ALLOWED_EMAILS.');
  const superAdminRoles = list(env.OIDC_SUPERADMIN_ROLES, 'SuperAdmin');
  return { issuer, clientId, clientSecret: env.OIDC_CLIENT_SECRET?.trim() || null, scopes, allowedRoles, allowedEmails, superAdminRoles, sessionSecret };
}
