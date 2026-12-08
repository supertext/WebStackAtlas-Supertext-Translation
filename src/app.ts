import { Hono, type Context } from 'hono';
import { AccessError, AccessList } from './access.js';
import { Activity, isLevel } from './activity.js';
import { authRoutes } from './auth/routes.js';
import type { SessionUser } from './auth/session.js';
import type { Config } from './config.js';
import { ToolError } from './errors.js';
import { landingRoutes } from './landing.js';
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
  /** Request log lines (method, path without query, status, ms). Off in tests. */
  log?: (line: string) => void;
}

/**
 * The service: /health (public), /auth/* (Supertext sign-in), the page at /ui/web-stack-atlas and its
 * data at /ui/web-stack-atlas/api/* (session cookie + X-Web-Stack-Atlas-UI header, own origin only).
 * There is no token API: everything goes through a signed-in person.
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
  accessRoutes.post('/remove', async (c) => {
    const who = adminOnly(c);
    const entry = await accessBody(c);
    if (!(await access.remove(entry))) throw new ToolError(404, 'not_found', 'That entry isn’t on the list.');
    ctx.activity.info('service', `${who.name} removed ${kind(String(entry))} from the access list (${access.list().length} entries).`);
    return accessList(c);
  });

  // Supertext sign-in (OIDC, Person Service).
  const auth = authRoutes({ config, fetch: ctx.fetch, defaultNext: PAGE, access });
  app.route('/auth', auth.routes);

  app.use(`${PAGE}/api/*`, auth.requireUiSession);
  app.get(`${PAGE}/api/activity`, activity);
  app.route(`${PAGE}/api/access`, accessRoutes);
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
