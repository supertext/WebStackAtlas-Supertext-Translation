import { Hono, type Context } from 'hono';
import type { Activity } from '../activity.js';
import type { Config } from '../config.js';
import { ToolError } from '../errors.js';
import type { ApiKey } from '../keys.js';
import { normalizeDomain, type Row } from './detect.js';
import { CATEGORY, CONTEXT_TOOLS, TOOL_IDS, TOOL_NAMES, signalsFor } from './fingerprints.js';
import { parseDetails } from './keep.js';
import { CATEGORY_NAMES, HourlyLimit, SCAN_TLDS } from './public.js';
import type { PluginCatalog } from './plugins.js';
import type { Runner } from './runner.js';
import type { ScanStore } from './store.js';

/**
 * The API for scripts and tools (/api/v1, see docs/USER_GUIDE.md → API): a domain's stored result, a
 * scan of one domain now, and what Web Stack Atlas detects. Every call carries a person's API key
 * (Authorization: Bearer wsa_…, checked in app.ts before these routes); the key's limits are per hour.
 * The domain of a look-up is in the path (it is no secret); scans take it in the body.
 */

export interface ApiDeps {
  config: Config;
  store: ScanStore;
  runner: Runner;
  plugins: PluginCatalog;
  activity: Activity;
}

export interface ApiSystem {
  id: string;
  name: string;
  category: string;
  categoryName: string;
  /** Context only (Microsoft 365, front-end frameworks, web servers): doesn't make a site a result. */
  contextOnly: boolean;
  /** Supertext's plugin for it. */
  plugin: 'live' | 'planned' | null;
  /** Its page on integrations.supertext.com (live or planned plugins). */
  link: string | null;
  /** What was found, in sentences (empty when the scan kept no details). */
  evidence: string[];
}

const text = (v: string | undefined) => (v ? v : null);

/** Everything the staff page shows about one site, as JSON. */
export function apiView(domain: string, row: Row | null, lastTools: string[], scannedAt: string | null, plugins: PluginCatalog) {
  const tools = row ? row.tools.split(' ').filter(Boolean) : lastTools;
  const details = row ? parseDetails(row.details ?? '') : new Map<string, string>();
  const systems: ApiSystem[] = tools.map((id) => {
    const category = CATEGORY.get(id);
    const s = plugins.status(id);
    return {
      id,
      name: TOOL_NAMES[id] ?? id,
      category: category ?? 'other',
      categoryName: category ? CATEGORY_NAMES[category] : 'Other',
      contextOnly: CONTEXT_TOOLS.has(id),
      plugin: s === 'live' || s === 'planned' ? s : null,
      link: plugins.link(id),
      evidence: (details.get(id) ?? '').split(' · ').filter(Boolean),
    };
  });
  return {
    domain,
    scannedAt,
    found: systems.some((x) => !x.contextOnly),
    systems,
    languages: row ? row.languages.split(' ').filter(Boolean) : [],
    mainLanguage: text(row?.lang),
    title: text(row?.title),
    finalUrl: text(row?.final_url),
    company: row?.company
      ? {
          name: row.company, uid: text(row.uid), match: text(row.match), legalForm: text(row.legal_form), seat: text(row.seat), zip: text(row.zip),
          status: text(row.reg_status), founded: text(row.founded), size: text(row.size_hint), registerUrl: text(row.register_url),
        }
      : null,
    agency: row?.agency ? { name: row.agency, url: text(row.agency_url) } : null,
    lead: row?.lead_score ? { score: Number(row.lead_score), reasons: row.lead_reasons ? row.lead_reasons.split('; ') : [] } : null,
  };
}

const BAD_DOMAIN = 'Send a domain such as example.ch (the 32 country domains Web Stack Atlas covers, .com, .eu, .org and a few more).';

export function apiRoutes(deps: ApiDeps): Hono {
  const { config, store, runner, plugins, activity } = deps;
  const api = new Hono();
  const calls = new HourlyLimit(config.api.requestsPerHour);
  const scans = new HourlyLimit(config.api.scansPerHour);
  const keyOf = (c: Context) => c.get('apiKey' as never) as ApiKey;

  api.use('*', async (c, next) => {
    if (!calls.take(keyOf(c).id)) throw new ToolError(429, 'rate_limited', `A key can make ${config.api.requestsPerHour} calls per hour. Try again later.`);
    await next();
  });

  /** A domain's latest stored result (404 when it was never scanned). */
  api.get('/domains/:domain', async (c) => {
    const domain = normalizeDomain(c.req.param('domain').slice(0, 300), SCAN_TLDS);
    if (!domain) throw new ToolError(400, 'bad_domain', BAD_DOMAIN);
    const known = await store.knownDomain(domain);
    if (!known?.lastScannedAt) throw new ToolError(404, 'not_scanned', `${domain} hasn't been scanned yet. Scan it with POST /api/v1/scans.`);
    const latest = await store.latestResult(domain);
    return c.json(apiView(domain, latest?.row ?? null, known.lastTools ?? [], known.lastScannedAt, plugins));
  });

  /** Scans one domain now: stored (with the company) when it is a known domain, else only answered. */
  api.post('/scans', async (c) => {
    const raw = await c.req.text();
    let input: unknown;
    try {
      input = raw.length <= 2000 ? JSON.parse(raw) : null;
    } catch {
      input = null;
    }
    const value = input && typeof input === 'object' ? (input as { domain?: unknown }).domain : undefined;
    const domain = typeof value === 'string' ? normalizeDomain(value.slice(0, 300), SCAN_TLDS) : null;
    if (!domain) throw new ToolError(400, 'bad_domain', `${BAD_DOMAIN} Body: {"domain": "example.ch"}.`);
    const key = keyOf(c);
    if (!scans.take(key.id)) throw new ToolError(429, 'rate_limited', `A key can start ${config.api.scansPerHour} scans per hour. Try again later.`);
    const known = await store.knownDomain(domain);
    if (known) {
      const result = await runner.scanOne(domain);
      if (!result) throw new ToolError(429, 'busy', 'Three domains are being scanned already; try again in a moment.');
      const after = await store.knownDomain(domain);
      const latest = await store.latestResult(domain);
      return c.json({ ...apiView(domain, latest?.row ?? null, result.tools, after?.lastScannedAt ?? new Date().toISOString(), plugins), stored: true });
    }
    const row = await runner.scanOnly(domain);
    if (row === 'busy') throw new ToolError(429, 'busy', 'Three domains are being scanned already; try again in a moment.');
    activity.info('web-stack-atlas', `${domain} scanned through the API (key “${key.name}”; not on a list, not stored).`);
    return c.json({ ...apiView(domain, row, [], new Date().toISOString(), plugins), stored: false });
  });

  /** What Web Stack Atlas detects, with Supertext's plugin for each and how it is recognised. */
  api.get('/technologies', (c) =>
    c.json({
      technologies: TOOL_IDS.map((id) => {
        const category = CATEGORY.get(id);
        const s = plugins.status(id);
        return {
          id, name: TOOL_NAMES[id] ?? id, category: category ?? 'other', categoryName: category ? CATEGORY_NAMES[category] : 'Other',
          contextOnly: CONTEXT_TOOLS.has(id), plugin: s === 'live' || s === 'planned' ? s : null, link: plugins.link(id), signals: signalsFor(id),
        };
      }),
      pluginsReadAt: plugins.readAt,
    }),
  );

  return api;
}
