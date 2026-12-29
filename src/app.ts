import { Hono, type Context } from 'hono';
import { AccessError, AccessList } from './access.js';
import { Activity, isLevel } from './activity.js';
import { authRoutes } from './auth/routes.js';
import type { SessionUser } from './auth/session.js';
import type { Config } from './config.js';
import { ToolError } from './errors.js';
import { API_DOCS_HTML, openApi } from './apidocs.js';
import { ApiKeyError, ApiKeys, KEY_DAYS } from './keys.js';
import { Members } from './members.js';
import { landingRoutes } from './landing.js';
import { CSP } from './scan/ui.js';
import { sendgridMailer, type Mailer } from './mail.js';
import { AccessRequests } from './requests.js';
import { webStackAtlas } from './scan/index.js';
import type { DiskMeter } from './store/disk.js';
import type { Tool, ToolContext } from './types.js';
import { VERSION } from './version.js';

/** Where the page lives; its data comes from `${PAGE}/api/*`. */
export const PAGE = '/ui/web-stack-atlas';

export interface AppOptions {
  config: Config;
  fetch?: typeof fetch;
  /** The scan (tests pass one with fake DNS and sites). */
  scan?: Tool;
  /** Run the scan's `start` hook (the server does; tests opt in). */
  startScan?: boolean;
  /** The activity log (default: in memory, not on the console). */
  activity?: Activity;
  /** Who else may sign in besides the roles (default: an empty list in memory). */
  access?: AccessList;
  /** How full the Postgres volume is (default: none). */
  disk?: DiskMeter | null;
  /** Requests for access from the public page (default: in memory). */
  requests?: AccessRequests;
  /** E-mail for access requests (default: from the settings, none without them). */
  mailer?: Mailer | null;
  /** API keys (default: in memory). */
  keys?: ApiKeys;
  /** Members signed up by e-mail (default: in memory). */
  members?: Members;
  /** Request log lines (method, path without query, status, ms). Off in tests. */
  log?: (line: string) => void;
}

/**
 * The service: /health (public), /auth/* (Supertext sign-in), the page at /ui/web-stack-atlas and its
 * data at /ui/web-stack-atlas/api/* (session cookie + X-Web-Stack-Atlas-UI header, own origin only),
 * and the API for scripts at /api/v1/* (a person's API key as bearer token; docs at /api/docs).
 */
export function createApp(options: AppOptions) {
  const { config } = options;
  const scan = options.scan ?? webStackAtlas;
  const ctx: ToolContext = {
    config,
    fetch: options.fetch ?? fetch,
    activity: options.activity ?? new Activity({ console: false }),
    disk: options.disk ?? null,
    requests: options.requests ?? new AccessRequests(),
    mailer: options.mailer !== undefined ? options.mailer : sendgridMailer(config, options.fetch ?? fetch),
  };
  const access = options.access ?? new AccessList();
  const keys = options.keys ?? new ApiKeys();
  const members = options.members ?? new Members();
  const app = new Hono();

  // Only method, path and status: never the query, headers (cookies) or bodies.
  if (options.log) {
    const log = options.log;
    app.use('*', async (c, next) => {
      const started = Date.now();
      await next();
      log(`${c.req.method} ${new URL(c.req.url).pathname} ${c.res.status} ${Date.now() - started}ms`);
    });
  }

  app.get('/health', (c) => c.json({ status: 'ok', version: VERSION }));
  // The staff page's address before the rename to Web Stack Atlas (8 December 2026): bookmarks and old e-mails.
  app.get('/ui/system-scan', (c) => c.redirect(PAGE, 301));
  app.get('/ui/system-scan/', (c) => c.redirect(PAGE, 301));
  // The public page (static files) and its API: statistics, one-site scans, access requests.
  app.route('/', landingRoutes());
  const origin = new URL(config.publicUrl).origin;
  app.use('/public/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      // Only the public page itself: its header and the service's own origin (no forms from other sites).
      if (c.req.header('x-web-stack-atlas-public') !== '1' || c.req.header('origin') !== origin) {
        throw new ToolError(403, 'forbidden', 'Only the Web Stack Atlas page can send this.');
      }
    }
    c.header('Cache-Control', 'no-store');
    await next();
  });
  app.route('/public/api', scan.public(ctx));

  // The activity log and the database disk, for the Activity tab.
  const activity = async (c: Context) => {
    const level = c.req.query('level');
    const before = c.req.query('before');
    const result = await ctx.activity.recent({
      source: c.req.query('source') || undefined,
      level: isLevel(level) ? level : undefined,
      before: before && /^\d+$/.test(before) ? Number(before) : undefined,
      limit: Number(c.req.query('limit') ?? 100) || 100,
    });
    let disk = null;
    try {
      disk = ctx.disk ? await ctx.disk.measure() : null;
    } catch {
      disk = { error: 'The database is not answering.' };
    }
    return c.json({ ...result, disk });
  };

  // Who may sign in besides the roles: the Access tab, SuperAdmins only (the role, see
  // OIDC_SUPERADMIN_ROLES). Addresses come in the body (the request log has the path), and never go to a log.
  const adminOnly = (c: Context) => {
    const u = c.get('uiUser' as never) as SessionUser | undefined;
    if (!u?.superAdmin) throw new ToolError(403, 'admin_only', 'Only SuperAdmins manage who can sign in.');
    return { name: u.name ?? 'someone' };
  };
  const accessBody = async (c: Context): Promise<unknown> => {
    const text = await c.req.text();
    if (text.length > 2000) throw new ToolError(400, 'bad_request', 'Send one entry.');
    try {
      return (JSON.parse(text) as { entry?: unknown }).entry;
    } catch {
      throw new ToolError(400, 'bad_request', 'Send JSON: {"entry": "ada@supertext.com"}.');
    }
  };
  const accessList = (c: Context) =>
    c.json({
      entries: access.list(),
      settings: { roles: config.oidc?.allowedRoles ?? [], superAdminRoles: config.oidc?.superAdminRoles ?? [], emails: config.oidc?.allowedEmails ?? [] },
      signIn: !!config.oidc,
    });
  const kind = (entry: string) => (entry.startsWith('@') ? 'a domain' : 'an address');
  const accessRoutes = new Hono();
  accessRoutes.get('/', (c) => {
    adminOnly(c);
    return accessList(c);
  });
  accessRoutes.post('/', async (c) => {
    const who = adminOnly(c);
    try {
      const { entry, added } = await access.add(await accessBody(c), who.name);
      if (added) ctx.activity.info('service', `${who.name} added ${kind(entry.entry)} to the access list (${access.list().length} entries).`);
    } catch (e) {
      if (e instanceof AccessError) throw new ToolError(400, e.code, e.message);
      throw e;
    }
    return accessList(c);
  });
  // Requests for access from the public page: SuperAdmins approve (address onto the list) or reject.
  const requestId = async (c: Context) => {
    const text = await c.req.text();
    try {
      const id = (JSON.parse(text) as { id?: unknown }).id;
      if (typeof id === 'string' && ctx.requests.get(id)) return id;
    } catch {
      /* below */
    }
    throw new ToolError(404, 'not_found', 'That request isn’t open any more.');
  };
  accessRoutes.get('/requests', (c) => {
    adminOnly(c);
    return c.json({ requests: ctx.requests.list(), mail: !!ctx.mailer });
  });
  accessRoutes.post('/requests/approve', async (c) => {
    const who = adminOnly(c);
    const id = await requestId(c);
    const req = ctx.requests.get(id)!;
    try {
      await access.add(req.email, who.name);
    } catch (e) {
      if (e instanceof AccessError) throw new ToolError(400, e.code, e.message);
      throw e;
    }
    await ctx.requests.remove(id);
    ctx.activity.info('service', `${who.name} approved an access request (${access.list().length} entries on the list).`);
    return c.json({ requests: ctx.requests.list(), mail: !!ctx.mailer, entries: access.list() });
  });
  accessRoutes.post('/requests/reject', async (c) => {
    const who = adminOnly(c);
    await ctx.requests.remove(await requestId(c));
    ctx.activity.info('service', `${who.name} rejected an access request.`);
    return c.json({ requests: ctx.requests.list(), mail: !!ctx.mailer });
  });
  // Members (signed up by e-mail): SuperAdmins see them and block or unblock them. Addresses never go to a log.
  const memberList = (c: Context) => c.json({ members: members.list().slice(0, 1000), total: members.size, emailSignIn: !!ctx.mailer });
  accessRoutes.get('/members', (c) => {
    adminOnly(c);
    return memberList(c);
  });
  for (const [path, blocked] of [['/members/block', true], ['/members/unblock', false]] as const) {
    accessRoutes.post(path, async (c) => {
      const who = adminOnly(c);
      const email = await accessBody(c);
      if (!(await members.setBlocked(email, blocked))) throw new ToolError(404, 'not_found', 'No member with that address.');
      ctx.activity.info('service', `${who.name} ${blocked ? 'blocked' : 'unblocked'} a member.`);
      return memberList(c);
    });
  }
  accessRoutes.post('/remove', async (c) => {
    const who = adminOnly(c);
    const entry = await accessBody(c);
    if (!(await access.remove(entry))) throw new ToolError(404, 'not_found', 'That entry isn’t on the list.');
    ctx.activity.info('service', `${who.name} removed ${kind(String(entry))} from the access list (${access.list().length} entries).`);
    return accessList(c);
  });

  // API keys: everyone signed in manages their own (the API tab); SuperAdmins also see and revoke everyone's.
  // A new key is in the answer once; the activity log names the key and its owner, never the key itself.
  const keyRoutes = new Hono();
  const signedIn = (c: Context) => c.get('uiUser' as never) as SessionUser;
  keyRoutes.use('*', async (c, next) => {
    if (signedIn(c).access === 'member') throw new ToolError(403, 'not_for_members', 'API keys are for Supertext staff.');
    await next();
  });
  const keyList = (c: Context, extra: Record<string, unknown> = {}) => {
    const u = signedIn(c);
    return c.json({ keys: keys.list(u.sub), ...(u.superAdmin ? { all: keys.list() } : {}), days: KEY_DAYS, ...extra });
  };
  const keyBody = async (c: Context): Promise<Record<string, unknown>> => {
    const raw = await c.req.text();
    try {
      const v = raw.length <= 2000 ? (JSON.parse(raw) as unknown) : null;
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* below */
    }
    throw new ToolError(400, 'bad_request', 'Send JSON: {"name": "CRM sync", "days": 90} (SuperAdmins may add "canRun": true and "unlimited": true).');
  };
  keyRoutes.get('/', (c) => keyList(c));
  keyRoutes.post('/', async (c) => {
    const u = signedIn(c);
    const b = await keyBody(c);
    const canRun = b.canRun === true;
    const unlimited = b.unlimited === true;
    if (canRun && !u.superAdmin) throw new ToolError(403, 'superadmin_only', 'Only SuperAdmins can create keys that start scans.');
    if (unlimited && !u.superAdmin) throw new ToolError(403, 'superadmin_only', 'Only SuperAdmins can create keys without the hourly limit.');
    try {
      const { key, info } = await keys.create({ name: b.name, days: b.days, canRun, unlimited }, { sub: u.sub, name: u.name ?? null, email: u.email ?? null, access: u.access === 'listed' ? 'listed' : 'admin' });
      ctx.activity.info('service', `${u.name ?? 'Someone'} created the API key “${info.name}” (${info.prefix}…, until ${info.expiresAt.slice(0, 10)}${info.canRun ? ', may start scans' : ''}${info.unlimited ? ', no hourly limit' : ''}).`);
      return keyList(c, { key, created: info });
    } catch (e) {
      if (e instanceof ApiKeyError) throw new ToolError(400, e.code, e.message);
      throw e;
    }
  });
  keyRoutes.post('/revoke', async (c) => {
    const u = signedIn(c);
    const id = (await keyBody(c)).id;
    const k = typeof id === 'string' ? keys.get(id) : null;
    if (!k || (k.owner.sub !== u.sub && !u.superAdmin)) throw new ToolError(404, 'not_found', 'That key doesn’t exist (any more).');
    await keys.revoke(k.id);
    const whose = k.owner.sub === u.sub ? 'their' : `${k.owner.name ?? 'someone'}’s`;
    ctx.activity.info('service', `${u.name ?? 'Someone'} revoked ${whose} API key “${k.name}” (${k.prefix}…).`);
    return keyList(c);
  });

  // SuperAdmins switch the hourly limits off (or back on) for any existing key.
  keyRoutes.post('/limit', async (c) => {
    const u = signedIn(c);
    if (!u.superAdmin) throw new ToolError(403, 'superadmin_only', 'Only SuperAdmins can change a key’s hourly limit.');
    const b = await keyBody(c);
    if (typeof b.unlimited !== 'boolean') throw new ToolError(400, 'bad_request', 'Send JSON: {"id": "…", "unlimited": true}.');
    const k = typeof b.id === 'string' ? await keys.setUnlimited(b.id, b.unlimited) : null;
    if (!k) throw new ToolError(404, 'not_found', 'That key doesn’t exist (any more).');
    const whose = k.owner.sub === u.sub ? 'their' : `${k.owner.name ?? 'someone'}’s`;
    ctx.activity.info('service', `${u.name ?? 'Someone'} ${k.unlimited ? 'lifted the hourly limit of' : 'put the hourly limit back on'} ${whose} API key “${k.name}” (${k.prefix}…).`);
    return keyList(c);
  });

  // The API for scripts: documentation (public) and /api/v1 behind a key.
  const docHeaders = { 'Content-Security-Policy': CSP, 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' };
  app.get('/api', (c) => c.redirect('/api/docs', 302));
  app.get('/api/docs', (c) => c.body(API_DOCS_HTML, 200, { ...docHeaders, 'Content-Type': 'text/html; charset=utf-8' }));
  app.get('/api/v1/openapi.json', (c) => c.json(openApi(config.publicUrl), 200, { ...docHeaders, 'Access-Control-Allow-Origin': '*' }));
  app.use('/api/v1/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    // A key in the address ends up in logs and browser histories: refuse it, whatever else is sent.
    const query = new URL(c.req.url).searchParams;
    if (['key', 'api_key', 'apikey', 'api-key', 'token', 'access_token', 'auth', 'authorization'].some((p) => query.has(p))) {
      throw new ToolError(400, 'key_in_url', 'Send the key in the Authorization header, never in the address. Revoke this key on the API tab and create a new one.');
    }
    const header = c.req.header('authorization') ?? '';
    const m = /^Bearer\s+(\S+)$/i.exec(header);
    if (!m) {
      c.header('WWW-Authenticate', 'Bearer realm="Web Stack Atlas"');
      throw new ToolError(401, 'no_key', 'Send your API key: Authorization: Bearer wsa_… (create one on the API tab of the staff page).');
    }
    const key = keys.find(m[1]);
    // Someone let in by the access list: their keys end with their entry, like their sessions.
    if (!key || (key.owner.access === 'listed' && !access.allows(key.owner.email))) {
      c.header('WWW-Authenticate', 'Bearer realm="Web Stack Atlas", error="invalid_token"');
      throw new ToolError(401, 'bad_key', 'This API key is unknown, revoked or expired.');
    }
    keys.touch(key.id);
    c.set('apiKey' as never, key as never);
    await next();
  });
  app.route('/api/v1', scan.keyApi(ctx));

  // Supertext sign-in (OIDC, Person Service).
  const auth = authRoutes({ config, fetch: ctx.fetch, defaultNext: PAGE, access, members, mailer: ctx.mailer, activity: ctx.activity });
  app.route('/auth', auth.routes);

  app.use(`${PAGE}/api/*`, auth.requireUiSession);
  // Members (signed up by e-mail) reach only what the results and Domains views need; scan/index.ts trims
  // the answers (no company data, agencies, lead scores, uploads) and counts their rows per day.
  app.use(`${PAGE}/api/*`, async (c, next) => {
    const u = c.get('uiUser' as never) as SessionUser | undefined;
    if (u?.access === 'member') {
      const path = new URL(c.req.url).pathname.slice(`${PAGE}/api`.length);
      const ok = c.req.method === 'POST' ? path === '/scan-site' : MEMBER_GET.some((re) => re.test(path));
      if (!ok) throw new ToolError(403, 'not_for_members', 'This part of Web Stack Atlas is for Supertext staff.');
    }
    await next();
  });
  app.get(`${PAGE}/api/activity`, activity);
  app.route(`${PAGE}/api/access`, accessRoutes);
  app.route(`${PAGE}/api/keys`, keyRoutes);
  app.route(`${PAGE}/api`, scan.api(ctx));
  app.route(PAGE, scan.ui(ctx));

  if (options.startScan) {
    scan.start?.(ctx).catch((error: unknown) => ctx.activity.error(scan.name, `Start failed (${error instanceof Error ? error.name : 'error'}).`));
  }

  app.notFound((c) => c.json(new ToolError(404, 'not_found', 'No such endpoint.').toJSON(), 404));
  app.onError((error, c) => {
    if (error instanceof ToolError) return c.json(error.toJSON(), error.status);
    // The message may come from a library; log the type only, never the details of a request.
    console.error(`Unexpected error (${error.name}) on ${c.req.method} ${new URL(c.req.url).pathname}`);
    return c.json(new ToolError(500, 'internal_error', 'Something went wrong in Web Stack Atlas.').toJSON(), 500);
  });
  return app;
}

/** What members may read (paths under /ui/web-stack-atlas/api). */
const MEMBER_GET: RegExp[] = [
  /^\/tools$/, /^\/summary$/, /^\/lists$/, /^\/jobs$/, /^\/jobs\/[A-Za-z0-9_-]{1,80}$/, /^\/jobs\/[A-Za-z0-9_-]{1,80}\/results$/, /^\/results$/,
  /^\/languages$/, /^\/countries$/, /^\/countries\/report$/, /^\/domains$/, /^\/domains\/[a-z0-9.-]{1,253}$/, /^\/favicon$/,
];
