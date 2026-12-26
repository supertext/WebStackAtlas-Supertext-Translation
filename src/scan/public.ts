import { Hono, type Context } from 'hono';
import type { Activity } from '../activity.js';
import type { Config } from '../config.js';
import { ToolError } from '../errors.js';
import type { Mailer } from '../mail.js';
import { parseRequest, RequestError, type AccessRequests } from '../requests.js';
import { COUNTRY_NAME, COUNTRY_TLDS } from './countries.js';
import { normalizeDomain, type Row } from './detect.js';
import { CATEGORY, CONTEXT_TOOLS, TOOL_NAMES, type Category } from './fingerprints.js';
import { INTEGRATIONS_PAGE, type PluginCatalog } from './plugins.js';
import type { Runner } from './runner.js';
import type { ScanStore } from './store.js';

/**
 * The public page's API (/public/api): aggregate statistics per country, a scan of one website on
 * request, and requests for access. No domains, companies, agencies or lead scores from the
 * database leave through here, except the stored result of the one domain a visitor asks about.
 * POSTs need the header X-Web-Stack-Atlas-Public: 1 and the service's own Origin (see app.ts) and are
 * rate limited per address (in memory: one replica).
 */

/** Each country's best ranked domains the statistics count: every country fully scanned at this depth. */
export const STATS_DEPTH = 2000;
/** How many of the best ranked sites with a CMS or site generator the page's example is picked from. */
export const EXAMPLE_POOL = 500;
/** A stored result younger than this answers a scan request; older ones are scanned again. */
export const STORED_DAYS = 90;
/** Top-level domains a visitor may ask about: the 32 countries and the usual generic ones. */
export const SCAN_TLDS = [...COUNTRY_TLDS, 'com', 'net', 'org', 'eu', 'io', 'info', 'biz', 'swiss', 'app', 'dev', 'shop', 'online', 'site', 'co',
  // Generic endings common for startups, agencies and apps (vibehunt.me was refused before).
  'me', 'ai', 'xyz', 'tech', 'studio', 'agency', 'digital', 'cloud', 'store', 'design', 'media', 'world', 'website', 'page', 'so', 'gg', 'tv', 'ly', 'to', 'sh', 'one', 'live', 'news', 'blog', 'company', 'solutions', 'group', 'zone'];

export const CATEGORY_NAMES: Record<Category, string> = {
  cms: 'CMS', ssg: 'Site generator or framework', translation: 'Translation tool', ecommerce: 'E-commerce', pim: 'PIM', email: 'Email marketing',
  design: 'Design files', docs: 'Documentation and office', support: 'Customer support', collaboration: 'Project management and collaboration',
  developer: 'Developer tools', automation: 'Automation', data: 'Reporting', ai: 'AI assistants', marketing: 'Marketing', workplace: 'Workplace',
  frontend: 'Front-end framework', server: 'Web server', hosting: 'Hosting',
};
/** Context-only categories a visitor sees in the website check. */
const SHOWN_CONTEXT = new Set<Category>(['frontend', 'server', 'hosting']);
/** Where a Supertext plugin makes sense to mention. */
const PLUGIN_CATEGORIES = new Set<Category>(['cms', 'ecommerce', 'pim', 'email', 'marketing', 'support', 'docs', 'design']);

/** Counts per key in a sliding hour. */
export class HourlyLimit {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly limit: number) {}
  take(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 10_000) this.hits.clear();
    return true;
  }
}

export interface PublicDeps {
  config: Config;
  store: ScanStore;
  runner: Runner;
  plugins: PluginCatalog;
  activity: Activity;
  requests: AccessRequests;
  mailer: Mailer | null;
}

export interface PublicSystem {
  id: string;
  name: string;
  category: Category | 'other';
  categoryName: string;
  /** Supertext's plugin for it: live, planned, or none known. */
  plugin?: 'live' | 'planned';
  /** Its page on integrations.supertext.com (with a plugin only). */
  link?: string;
}

/** What a visitor sees about one site: the systems, languages and title, nothing about the company. */
export function publicView(domain: string, row: Row | null, plugins: PluginCatalog) {
  // Context-only tools stay out (Microsoft 365 and the like come from DNS records), except the front-end
  // framework and the web server: they are what the page itself shows.
  const tools = row ? row.tools.split(' ').filter((t) => t && (!CONTEXT_TOOLS.has(t) || SHOWN_CONTEXT.has(CATEGORY.get(t) ?? 'workplace'))) : [];
  const systems: PublicSystem[] = tools.map((id) => {
    const category = CATEGORY.get(id) ?? 'other';
    // Plain WordPress: Supertext's WordPress plugins (Polylang, WPML) are listed under their own ids.
    const ids = id === 'wordpress' ? ['wordpress-polylang', 'wordpress-wpml'] : [id];
    const best = ids.find((i) => plugins.status(i) === 'live') ?? ids.find((i) => plugins.status(i) === 'planned');
    const s = best ? plugins.status(best) : undefined;
    const plugin = best && category !== 'other' && PLUGIN_CATEGORIES.has(category) && (s === 'live' || s === 'planned') ? s : undefined;
    // Plain WordPress: there are two plugins (Polylang, WPML), so the overview rather than one of them.
    const link = plugin && best ? (id === 'wordpress' ? INTEGRATIONS_PAGE : plugins.link(best)) : null;
    return { id, name: TOOL_NAMES[id] ?? id, category, categoryName: category === 'other' ? 'Other' : CATEGORY_NAMES[category], ...(plugin ? { plugin } : {}), ...(link ? { link } : {}) };
  });
  const languages = row ? row.languages.split(' ').filter(Boolean) : [];
  return { domain, found: systems.some((x) => !CONTEXT_TOOLS.has(x.id)), systems, languages, title: row?.title ?? '' };
}

const ip = (c: Context) => (c.req.header('x-forwarded-for') ?? '').split(',')[0].trim() || 'direct';

async function body(c: Context): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (text.length > 4000) throw new ToolError(413, 'too_large', 'That is too much text.');
  try {
    const v = JSON.parse(text) as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* below */
  }
  throw new ToolError(400, 'bad_request', 'Send JSON.');
}

export function publicRoutes(deps: PublicDeps): Hono {
  const { store, runner, plugins, activity, requests, mailer, config } = deps;
  const api = new Hono();
  const scansPerIp = new HourlyLimit(config.publicScansPerHour);
  const scansTotal = new HourlyLimit(config.publicScansPerHourTotal);
  const lookups = new HourlyLimit(60);
  const asks = new HourlyLimit(3);
  let stats: { at: number; data: unknown } | null = null;

  /** Per country at each country's best ranked STATS_DEPTH domains: totals and the leading website systems. */
  api.get('/stats', async (c) => {
    if (stats && Date.now() - stats.at < 10 * 60_000) return c.json(stats.data);
    const [{ data, byCountry }, registry] = await Promise.all([store.fullReport(undefined, STATS_DEPTH), store.registryStats()]);
    const isSystem = (t: string) => (CATEGORY.get(t) === 'cms' || CATEGORY.get(t) === 'ssg') && !t.startsWith('wordpress-');
    const top = (counts: Record<string, number>, of: number, n: number) =>
      Object.entries(counts)
        .filter(([t]) => isSystem(t))
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([id, sites]) => ({ id, name: TOOL_NAMES[id] ?? id, share: of ? Math.round((sites / of) * 1000) / 10 : 0 }));
    // The leading systems across Europe; per country the share of each (the map colours by one of them).
    const leading = top(data.tools, data.found, 8);
    const pct = (n: number, of: number) => (of ? Math.round((n / of) * 1000) / 10 : 0);
    const countries = byCountry
      .filter((r) => r.found > 0)
      .map((r) => ({
        tld: r.tld,
        name: COUNTRY_NAME.get(r.tld) ?? r.tld,
        scanned: r.scanned,
        found: r.found,
        multilingual: pct(r.multilingual, r.found),
        systems: top(data.toolsByCountry[r.tld] ?? {}, r.found, 3),
        shares: Object.fromEntries(leading.map((t) => [t.id, pct((data.toolsByCountry[r.tld] ?? {})[t.id] ?? 0, r.found)])),
      }));
    const found = countries.reduce((t, r) => t + r.found, 0);
    const multilingual = byCountry.reduce((t, r) => t + r.multilingual, 0);
    const out = {
      at: new Date().toISOString(),
      depth: STATS_DEPTH,
      totals: {
        known: registry.total,
        scannedEver: registry.scanned,
        sitesFoundEver: Object.values(registry.foundByCountry).reduce((t, n) => t + n, 0),
        countries: countries.length,
        found,
        multilingual: found ? Math.round((multilingual / found) * 1000) / 10 : 0,
      },
      systems: leading,
      countries,
    };
    stats = { at: Date.now(), data: out };
    return c.json(out);
  });

  /**
   * An example for the page to show at load: one of the best ranked sites we found a CMS or site
   * generator on, picked at random. The candidates (EXAMPLE_POOL) are read once an hour.
   */
  let pool: { at: number; rows: { domain: string; row: Row; scannedAt: string }[] } | null = null;
  const systemIds = [...CATEGORY].filter(([, cat]) => cat === 'cms' || cat === 'ssg').map(([id]) => id);
  api.get('/example', async (c) => {
    if (!pool || Date.now() - pool.at > 3_600_000) {
      const { rows } = await store.domains({ scanned: 'found', anyOf: systemIds, sort: { key: 'rank', dir: 'asc' }, offset: 0, limit: EXAMPLE_POOL });
      pool = { at: Date.now(), rows: rows.flatMap((r) => (r.result && r.lastScannedAt ? [{ domain: r.domain, row: r.result, scannedAt: r.lastScannedAt }] : [])) };
    }
    if (!pool.rows.length) return c.json({ example: null });
    const pick = pool.rows[Math.floor(Math.random() * pool.rows.length)];
    return c.json({ example: { ...publicView(pick.domain, pick.row, plugins), scannedAt: pick.scannedAt, stored: true } });
  });

  /** One website: our stored result when we have a recent one, else a fresh scan (rate limited). `fresh: true` (Scan again) always scans. */
  api.post('/scan', async (c) => {
    const b = await body(c);
    const domain = normalizeDomain(String(b.url ?? '').slice(0, 300), SCAN_TLDS);
    if (!domain) throw new ToolError(400, 'bad_domain', 'Enter a website address such as example.ch (Swiss, Liechtenstein and European country domains, .com, .eu, .org and a few more).');
    if (!lookups.take(ip(c))) throw new ToolError(429, 'rate_limited', 'Too many look-ups from your address. Try again in an hour.');
    const known = await store.knownDomain(domain);
    const recent = (at: string | null | undefined) => !!at && Date.now() - Date.parse(at) < STORED_DAYS * 86_400_000;
    if (known && recent(known.lastScannedAt) && b.fresh !== true) {
      const latest = await store.latestResult(domain);
      return c.json({ ...publicView(domain, latest?.row ?? null, plugins), scannedAt: known.lastScannedAt, stored: true });
    }
    if (!scansPerIp.take(ip(c))) throw new ToolError(429, 'rate_limited', `You can have ${config.publicScansPerHour} new websites scanned per hour. Try again later.`);
    if (!scansTotal.take('all')) throw new ToolError(429, 'rate_limited', 'Many people are scanning right now. Try again in a little while.');
    let row: Row | null;
    if (known) {
      const result = await runner.scanOne(domain);
      if (!result) throw new ToolError(429, 'busy', 'Three websites are being scanned already; try again in a moment.');
      row = (await store.latestResult(domain))?.row ?? null;
    } else {
      const r = await runner.scanOnly(domain);
      if (r === 'busy') throw new ToolError(429, 'busy', 'Three websites are being scanned already; try again in a moment.');
      row = r;
      activity.info('web-stack-atlas', `${domain} scanned from the public page (not on a list, not stored): ${publicView(domain, row, plugins).systems.length} systems found.`);
    }
    return c.json({ ...publicView(domain, row, plugins), scannedAt: new Date().toISOString(), stored: false });
  });

  /** A request for access: stored for the SuperAdmins (Access tab) and mailed when e-mail is set up. */
  api.post('/access-request', async (c) => {
    const b = await body(c);
    if (!asks.take(ip(c))) throw new ToolError(429, 'rate_limited', 'Too many requests from your address. Try again in an hour.');
    // A field people don't see: bots fill it in. Answer as if it worked.
    if (typeof b.website === 'string' && b.website.trim()) return c.json({ ok: true });
    let input;
    try {
      input = parseRequest(b);
    } catch (e) {
      if (e instanceof RequestError) throw new ToolError(400, e.code, e.message);
      throw e;
    }
    let saved;
    try {
      saved = await requests.add(input);
    } catch (e) {
      if (e instanceof RequestError) throw new ToolError(429, e.code, e.message);
      throw e;
    }
    let mailed: Awaited<ReturnType<Mailer['send']>> | null = null;
    if (mailer) {
      mailed = await mailer.send({
        subject: `Web Stack Atlas: access request from ${saved.name}${saved.company ? ` (${saved.company})` : ''}`,
        replyTo: saved.email,
        text: [
          `${saved.name} asks for access to Web Stack Atlas.`,
          '',
          `E-mail: ${saved.email}`,
          `Company: ${saved.company || '–'}`,
          '',
          saved.message || '(no message)',
          '',
          `Approve or reject it on the Access tab: ${config.publicUrl}/ui/web-stack-atlas#access`,
        ].join('\n'),
      });
    }
    // No name or address in the log: it's personal data.
    activity.info('service', `New access request (${!mailed ? 'e-mail is not set up' : mailed.ok ? 'mailed' : `the e-mail could not be sent, SendGrid says ${mailed.reason}`}); see the Access tab.`);
    return c.json({ ok: true });
  });

  return api;
}
