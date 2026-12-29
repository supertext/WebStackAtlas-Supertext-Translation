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
import type { Job, ScanStore } from './store.js';

/**
 * The API for scripts and tools (/api/v1, see docs/USER_GUIDE.md → API): a domain's stored result, a
 * scan of one domain now, and what Web Stack Atlas detects. Every call carries a person's API key
 * (Authorization: Bearer wsa_…, checked in app.ts before these routes); the key's limits are per hour.
 * The domain of a look-up is in the path (it is no secret); scans take it in the body.
 */

/** Runs, as the staff page starts and stops them (index.ts): the same checks for both. */
export interface RunControl {
  list(): Promise<RunView[]>;
  get(id: string): Promise<RunView>;
  create(body: Record<string, unknown>): Promise<RunView>;
  cancel(id: string): Promise<{ job: RunView; cancelling: boolean }>;
}
type RunView = Job & { counts: Record<string, number> };

export interface ApiDeps {
  config: Config;
  store: ScanStore;
  runner: Runner;
  plugins: PluginCatalog;
  activity: Activity;
  runs: RunControl;
}

/** A run as the API shows it: what was chosen, where it stands, what it found so far. */
export function runView(j: RunView) {
  return {
    id: j.id, name: j.name, status: j.status, list: j.listId, listName: j.listName, pick: j.pick, limit: j.limit,
    filter: j.filter ?? null, only: j.only, subdomains: j.subdomains, companyData: j.enrich, akeneoCertificates: j.ct,
    total: j.total, processed: j.processed, matches: j.matches, errors: j.errors, rate: j.rate,
    createdAt: j.createdAt, startedAt: j.startedAt, finishedAt: j.finishedAt, error: j.error, counts: j.counts,
  };
}

/** The body of POST /runs as the staff form sends it (index.ts checks it); unknown fields are refused. */
const RUN_FIELDS = new Set(['list', 'source', 'unscanned', 'found', 'nothing', 'countries', 'trial', 'perCountry', 'pick', 'only', 'subdomains', 'companyData', 'akeneoCertificates', 'name']);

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
  const { config, store, runner, plugins, activity, runs } = deps;
  const api = new Hono();
  const calls = new HourlyLimit(config.api.requestsPerHour);
  const scans = new HourlyLimit(config.api.scansPerHour);
  const keyOf = (c: Context) => c.get('apiKey' as never) as ApiKey;

  api.use('*', async (c, next) => {
    const k = keyOf(c);
    if (!k.unlimited && !calls.take(k.id)) throw new ToolError(429, 'rate_limited', `A key can make ${config.api.requestsPerHour} calls per hour. Try again later.`);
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
    if (!key.unlimited && !scans.take(key.id)) throw new ToolError(429, 'rate_limited', `A key can start ${config.api.scansPerHour} scans per hour. Try again later.`);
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

  // ---- Runs: keys a SuperAdmin allowed to start scans (canRun) ----
  const mayRun = (c: Context) => {
    const key = keyOf(c);
    if (!key.canRun) throw new ToolError(403, 'runs_not_allowed', 'This key may not start or stop scans. A SuperAdmin can create one that may (API tab, "Allow starting scans").');
    return key;
  };
  const ownerName = (key: ApiKey) => `${key.owner.name ?? 'someone'}’s key “${key.name}”`;

  api.get('/runs', async (c) => {
    mayRun(c);
    return c.json({ runs: (await runs.list()).map(runView) });
  });

  api.get('/runs/:id', async (c) => {
    mayRun(c);
    return c.json({ run: runView(await runs.get(c.req.param('id').slice(0, 100))) });
  });

  api.post('/runs', async (c) => {
    const key = mayRun(c);
    const raw = await c.req.text();
    let input: unknown;
    try {
      input = raw.length <= 10_000 ? JSON.parse(raw) : null;
    } catch {
      input = null;
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ToolError(400, 'invalid_request', 'Send JSON, e.g. {"list": "all", "countries": ["ch"], "found": true}.');
    const body = input as Record<string, unknown>;
    const unknown = Object.keys(body).filter((k) => !RUN_FIELDS.has(k));
    if (unknown.length) throw new ToolError(400, 'invalid_request', `Unknown fields: ${unknown.join(', ')}.`);
    // The API's names for the staff form's switches (enrich, ct); the form's defaults otherwise, except company data (off).
    const { companyData, akeneoCertificates, ...rest } = body;
    const run = await runs.create({ ...rest, enrich: companyData === true, ct: akeneoCertificates !== false });
    activity.info('web-stack-atlas', `Scan "${run.name}" started through the API (${ownerName(key)}).`);
    return c.json({ run: runView(run) }, 201);
  });

  api.post('/runs/:id/stop', async (c) => {
    const key = mayRun(c);
    const r = await runs.cancel(c.req.param('id').slice(0, 100));
    activity.info('web-stack-atlas', `Scan "${r.job.name}" stopped through the API (${ownerName(key)}).`);
    return c.json({ run: runView(r.job), stopping: r.cancelling }, r.cancelling ? 202 : 200);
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
