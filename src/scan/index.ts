import { Hono, type Context } from 'hono';
import { stream } from 'hono/streaming';
import { randomToken } from '../crypto.js';
import { ToolError, badRequest } from '../errors.js';
import type { Tool, ToolContext } from '../types.js';
import { csvLine } from './csv.js';
import { COLUMNS, normalizeDomain } from './detect.js';
import { parseDomainSort, parseSort } from './sort.js';
import { COUNTRIES, COUNTRY_NAME, COUNTRY_SETTINGS_KEY, COUNTRY_TLDS, PER_COUNTRY_MAX, SWISS, readCountrySettings } from './countries.js';
import { applyLead } from './lead.js';
import { PluginCatalog } from './plugins.js';
import type { Dns } from './dns.js';
import { CATEGORIES, CATEGORY, CONTEXT_TOOLS, TOOL_IDS, TOOL_NAMES, signalsFor, type Category } from './fingerprints.js';
import { FAVICON_MAX_BYTES, faviconService } from './favicon.js';
import { siteFetcher, type SiteFetcher } from './http.js';
import { onlyList, Runner } from './runner.js';
import { MAX_UPLOAD_BYTES, refreshBuiltIn, saveUpload } from './sources.js';
import { MemoryScanStore, PostgresScanStore, type AllFilter, type DomainList, type DomainQuery, type DomainRow, type Job, type LangFilter, type ScanStore } from './store.js';
import { publicRoutes } from './public.js';
import { apiRoutes, apiView, type RunControl } from './api.js';
import type { SessionUser } from '../auth/session.js';
import type { Row } from './detect.js';
import { SCAN_TLDS } from './public.js';
import { uiRoutes } from './ui.js';

/**
 * Web Stack Atlas: finds websites that run a tool Supertext integrates with (CMS, shop,
 * PIM, Mailchimp, HubSpot), from DNS, the homepage and a few subdomains, and adds company
 * data from Zefix. Batches (top or random N of a list) and runs over everything are background jobs
 * that survive a redeploy. Routes: docs/DEVELOPER.md → API; page at /ui/web-stack-atlas.
 */

export interface WebStackAtlasOptions {
  /** Tests: a memory store, a fake DNS and a fake website fetcher. */
  store?: ScanStore;
  dns?: Dns;
  fetchSite?: SiteFetcher;
  /** Fetches site icons (binary, small); tests pass a fake. */
  iconFetch?: SiteFetcher;
  saveEveryMs?: number;
  retryWaitsMs?: number[];
}

export const TRIAL_MAX = 50_000;

export function createWebStackAtlas(options: WebStackAtlasOptions = {}): Tool {
  const states = new WeakMap<ToolContext, State>();
  const state = (ctx: ToolContext) => {
    let s = states.get(ctx);
    if (!s) states.set(ctx, (s = build(ctx, options)));
    return s;
  };
  return {
    name: 'web-stack-atlas',
    description: 'Finds Swiss websites running a CMS, shop, PIM, Mailchimp or HubSpot that Supertext integrates with (batches or everything, GUI at /ui/web-stack-atlas).',
    api: (ctx) => state(ctx).api,
    public: (ctx) => state(ctx).publicApi,
    keyApi: (ctx) => state(ctx).keyApi,
    ui: () => uiRoutes(),
    start: async (ctx) => {
      const s = state(ctx);
      await s.ready;
      // A download that was running when the service stopped will never finish: say so.
      for (const list of await s.store.lists()) {
        if (list.refresh?.running) {
          list.refresh = { ...list.refresh, running: false, error: 'Interrupted by a restart of the service. Download it again.' };
          await s.store.saveList(list);
          ctx.activity.warn('web-stack-atlas', `${list.name}: the download was interrupted by a restart of the service (${list.refresh.read.toLocaleString('de-CH')} lines read). Start it again.`);
        }
      }
      // What an interrupted import left half-loaded only takes up space (nothing is loading at start-up).
      await s.store.dropStaging();
      // Runs from before "one run" (12 November 2026), and any left over: the newest stays.
      await s.pruneRuns();
      await s.runner.resume();
      // Which integrations have a plugin: now, then once a day (one replica: the timer is in memory).
      const readPlugins = async () => {
        if (!(await s.plugins.refresh())) ctx.activity.warn('web-stack-atlas', 'Could not read integrations.supertext.com; the plugin filter uses the last known list.');
        // The lead scores depend on the plugin list: score the stored results again (only changed rows are written).
        try {
          const changed = await s.store.rescore();
          if (changed) ctx.activity.info('web-stack-atlas', `Lead scores updated for ${changed.toLocaleString('de-CH')} sites.`);
        } catch {
          ctx.activity.warn('web-stack-atlas', 'Could not update the lead scores; they are updated again with the next plugin check.');
        }
      };
      void readPlugins();
      setInterval(() => void readPlugins(), 24 * 60 * 60 * 1000).unref();
      // The place of each domain within its country (new domains since the last import, the first time all).
      void s.store.rankCountries().then(
        (n) => { if (n) ctx.activity.info('web-stack-atlas', `Ranking per country updated for ${n.toLocaleString('de-CH')} domains.`); },
        () => ctx.activity.warn('web-stack-atlas', 'Could not update the ranking per country; the Reports\' "each country\'s top N" may miss new domains.'),
      );
    },
  };
}

export const webStackAtlas = createWebStackAtlas();

interface State {
  api: Hono;
  publicApi: Hono;
  keyApi: Hono;
  runner: Runner;
  store: ScanStore;
  ready: Promise<void>;
  plugins: PluginCatalog;
  /** Keeps one run in the list (see pruneRuns). */
  pruneRuns: (keep?: string) => Promise<void>;
}

function build(ctx: ToolContext, options: WebStackAtlasOptions): State {
  const settings = ctx.config.scan;
  const store = options.store ?? (ctx.config.databaseUrl ? new PostgresScanStore(ctx.config.databaseUrl) : new MemoryScanStore());
  const ready = store.migrate();
  const fetchSite = options.fetchSite ?? siteFetcher(settings);
  const favicons = faviconService(fetchSite, options.iconFetch ?? (options.fetchSite ? options.fetchSite : siteFetcher(settings, FAVICON_MAX_BYTES)));
  const runner = new Runner({
    store,
    settings,
    fetch: ctx.fetch,
    fetchSite,
    dns: options.dns,
    saveEveryMs: options.saveEveryMs,
    retryWaitsMs: options.retryWaitsMs,
    activity: ctx.activity,
  });
  const refreshing = new Set<string>();
  const plugins = new PluginCatalog(settings.endpoints.integrations, ctx.fetch);
  // Every result gets its lead score when stored (see lead.ts); start() scores the stored ones again
  // whenever the plugin list has been read.
  store.setScorer((row) => applyLead(row, (id) => plugins.status(id)));
  /** `?plugin=live|planned` → the tools that qualify (undefined: no filter). */
  const pluginTools = (value: string | undefined) => {
    if (value === undefined || value === '') return undefined;
    if (value !== 'live' && value !== 'planned') throw new ToolError(400, 'invalid_plugin', 'plugin is live or planned.');
    // Context-only signals (Microsoft 365, the Adobe account record) don't make a site a plugin prospect.
    return plugins.tools(value, TOOL_IDS).filter((id) => !CONTEXT_TOOLS.has(id));
  };
  /** `?category=cms` → the tools of that category (undefined: no filter). */
  const categoryTools = (value: string | undefined) => {
    if (!value) return undefined;
    if (!CATEGORIES.includes(value as Category)) throw badRequest(`category is one of: ${CATEGORIES.join(', ')}.`);
    return TOOL_IDS.filter((id) => CATEGORY.get(id) === value);
  };
  /** The plugin filter and the category together: tools in both (none left: nothing matches). */
  const toolFilter = (q: (k: string) => string | undefined) => {
    const a = pluginTools(q('plugin'));
    const b = categoryTools(q('category'));
    if (!a || !b) return a ?? b;
    const both = a.filter((t) => b.includes(t));
    return both.length ? both : ['-'];
  };

  const api = new Hono();
  api.use('*', async (_c, next) => {
    await ready;
    await next();
  });

  // ---- Members (signed up by e-mail, see members.ts): systems only, no company data, agencies, lead
  // scores, upload tags or lists, a daily budget of rows and single-site scans per hour. app.ts lets
  // them reach only the routes the page needs; here their parameters and answers are trimmed. ----
  const memberOf = (c: Context) => {
    const u = c.get('uiUser' as never) as SessionUser | undefined;
    return u?.access === 'member' ? (u.email ?? u.sub) : null;
  };
  const memberRows = new DailyBudget(ctx.config.members.rowsPerDay);
  const memberScans = new HourlyCount(ctx.config.members.scansPerHour);
  /** The query as members may use it: no lead-score or agency filter, no upload source, sorts that say nothing about companies. */
  const queryOf = (c: Context, sorts: ReadonlySet<string>) => (k: string): string | undefined => {
    const v = c.req.query(k);
    if (!memberOf(c)) return v;
    if (k === 'min_score' || k === 'agency') return undefined;
    if (k === 'source') return v === 'tranco' || v === 'commoncrawl' ? v : undefined;
    if (k === 'sort') return v && sorts.has(v.split(':')[0]) ? v : undefined;
    return v;
  };
  /** Refuses when a member's rows for today are used up; counts the rows answered. */
  const spendRows = (c: Context, rows: number) => {
    const m = memberOf(c);
    if (m) memberRows.add(m, rows);
  };
  const checkRows = (c: Context) => {
    const m = memberOf(c);
    if (m && !memberRows.left(m)) throw new ToolError(429, 'daily_limit', `You've seen ${ctx.config.members.rowsPerDay.toLocaleString('en-US')} sites today, the most for one day. Come back tomorrow.`);
  };

  /** A job with live counters if it's the one running, plus per-tool counts. */
  const view = async (job: Job) => {
    const live = runner.current?.id === job.id ? runner.current : job;
    return { ...live, counts: await store.toolCounts(job.id, onlyList(job)) };
  };
  const findJob = async (id: string) => {
    const job = await store.job(id);
    if (!job) throw new ToolError(404, 'not_found', 'No such scan job.');
    return job;
  };

  api.get('/tools', (c) =>
    c.json({
      tools: TOOL_IDS.map((id) => ({
        id, name: TOOL_NAMES[id] ?? id, category: CATEGORY.get(id), context: CONTEXT_TOOLS.has(id), plugin: plugins.status(id), signals: signalsFor(id),
      })),
      columns: COLUMNS,
      pluginsReadAt: plugins.readAt,
    }),
  );

  api.get('/settings', (c) =>
    c.json({
      concurrency: settings.concurrency,
      pauseMs: settings.pauseMs,
      dns: settings.dns,
      commonCrawlGraph: settings.commonCrawlGraph,
      zefixRps: settings.zefixRps,
      trialMax: TRIAL_MAX,
      storage: ctx.config.databaseUrl ? 'postgres' : 'memory',
    }),
  );

  // ---- Domain lists ----
  /** The permanent list as a list: every domain any import brought in. */
  const allList = async (): Promise<DomainList> => {
    const stats = await store.registryStats();
    return {
      id: 'all', name: 'All known domains', kind: 'all', count: stats.total, refreshedAt: null, refresh: null,
      origin: 'Every domain from Tranco, Common Crawl and the uploads, kept when they drop out of a list',
    };
  };

  api.get('/lists', async (c) => {
    const [lists, known] = await Promise.all([store.lists(), store.registryStats()]);
    // Members don't see uploads (their names and tags are Supertext's own).
    const shown = memberOf(c) ? lists.filter((l) => l.kind !== 'upload') : lists;
    return c.json({ lists: [await allList(), ...shown], known });
  });

  /**
   * Keeps one run in the list: `keep` (or the newest) and any run still going. Finished,
   * failed and cancelled runs go; their results don't (one result per domain, see store.ts).
   */
  async function pruneRuns(keep?: string) {
    const all = await store.jobs();
    const keepId = keep ?? [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.id;
    const active = new Set<Job['status']>(['queued', 'running', 'enriching', 'paused']);
    for (const j of all) {
      if (j.id === keepId || active.has(j.status)) continue;
      await store.deleteJob(j.id);
      ctx.activity.info('web-stack-atlas', `Run "${j.name}" removed: a newer run replaces it (its results stay with the domains).`);
    }
  }

  // ---- Domains: the permanent list with each domain's latest result ----
  /** Filters and sort from the query string (shared by the page, the CSV and the CLI). */
  const domainQuery = (q: (k: string) => string | undefined, offset: number, limit: number): DomainQuery => {
    const scanned = q('scanned') || undefined;
    if (scanned && !['found', 'nothing', 'yes', 'no'].includes(scanned)) throw badRequest('scanned is found, nothing, yes or no.');
    const source = q('source') || undefined;
    if (source && !/^[a-z0-9-]{1,60}$/.test(source)) throw badRequest('source is tranco, commoncrawl, upload (any upload) or the id of an upload.');
    const search = (q('q') ?? '').trim();
    if (search.length > 100) throw badRequest('Search for at most 100 characters.');
    return {
      q: search || undefined,
      source,
      scanned: scanned as DomainQuery['scanned'],
      tool: toolParam(q('tool')),
      anyOf: toolFilter(q),
      ...langParams(q),
      countries: countryParam(q('country')),
      sort: parseDomainSort(q('sort'), q('dir')),
      offset,
      limit,
    };
  };
  /** What the page shows of a domain (the full result is in the CSV and GET /domains/:domain). */
  const domainView = (d: DomainRow) => ({
    domain: d.domain, sources: d.sources, tranco_rank: d.tranco_rank ?? null, cc_rank: d.cc_rank ?? null, cc_hosts: d.cc_hosts ?? null,
    tags: d.tags, lastScannedAt: d.lastScannedAt, lastScan: d.lastScan,
    tools: d.result ? d.result.tools.split(' ').filter(Boolean) : d.lastTools ?? [],
    result: d.result
      ? Object.fromEntries((['company', 'uid', 'match', 'size_hint', 'founded', 'capital', 'lang', 'languages', 'title', 'final_url', 'lead_score', 'lead_reasons', 'agency', 'agency_url'] as const).map((k) => [k, d.result![k] ?? '']))
      : null,
  });

  // A known domain's site icon, fetched by the service and cached (the browser never asks the site).
  // The domain is in the query string, which the request log leaves out.
  api.get('/favicon', async (c) => {
    const domain = (c.req.query('domain') ?? '').trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/.test(domain)) throw badRequest('domain is a domain name, like example.ch.');
    if (!(await store.knownDomain(domain))) throw new ToolError(404, 'not_found', `${domain} isn't in the list of known domains.`);
    const icon = await favicons.get(domain);
    if (!icon) throw new ToolError(404, 'no_icon', `${domain} has no icon we could fetch.`);
    return c.body(new Uint8Array(icon.bytes), 200, {
      'Content-Type': icon.type,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      // An SVG is only ever an image here: no scripts, no requests, even if opened directly.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
  });

  // One known domain, scanned now (the Scan now button on the Domains tab), outside any run.
  // The domain comes in the body: the request log has the path only.
  api.post('/domains/scan', async (c) => {
    const body = await jsonBody(c.req.raw);
    const domain = String(body.domain ?? '').trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/.test(domain)) throw badRequest('Send {"domain": "example.ch"}.');
    if (!(await store.knownDomain(domain))) throw new ToolError(404, 'not_found', `${domain} isn't in the list of known domains.`);
    const result = await runner.scanOne(domain);
    if (!result) throw new ToolError(429, 'busy', 'Three domains are being scanned already; try again in a moment.');
    return c.json({ domain, ...result, known: await store.knownDomain(domain) });
  });

  api.get('/domains', async (c) => {
    const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 100) || 100));
    const offset = Math.max(0, Number(c.req.query('offset') ?? 0) || 0);
    checkRows(c);
    const member = !!memberOf(c);
    const page = await store.domains({ ...domainQuery(queryOf(c, MEMBER_DOMAIN_SORTS), offset, limit), ...(member ? { domainOnly: true } : {}) });
    spendRows(c, page.rows.length);
    return c.json({ total: page.total, offset, rows: page.rows.map((d) => (member ? memberDomainView(domainView(d)) : domainView(d))), statusCounts: page.statusCounts });
  });

  /** How many sites per language (two-letter codes): one scan's (?job=) or every domain's latest result. */
  api.get('/languages', async (c) => {
    const jobId = c.req.query('job');
    if (jobId) await findJob(jobId);
    return c.json({ languages: await store.languageCounts(jobId || undefined) });
  });

  /** The same as a CSV file: the permanent list's numbers, then every column of the latest result. */
  api.get('/domains.csv', async (c) => {
    const query = domainQuery((k) => c.req.query(k), 0, 2000);
    const head = ['domain', 'sources', 'tranco_rank', 'cc_rank', 'cc_hosts', 'tags', 'last_scanned_at', 'scanned_by', 'tools'];
    const rest = COLUMNS.filter((col) => !['domain', 'rank', 'sources', 'tranco_rank', 'cc_rank', 'cc_hosts', 'tags', 'tools'].includes(col));
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="domains${query.scanned ? `-${query.scanned}` : ''}${query.tool ? `-${query.tool}` : ''}.csv"`);
    c.header('Cache-Control', 'no-store');
    return stream(c, async (out) => {
      await out.write('\ufeff' + csvLine([...head, ...rest]));
      for (let offset = 0; ; offset += query.limit) {
        const page = await store.domains({ ...query, offset });
        if (!page.rows.length) break;
        await out.write(page.rows.map((d) => csvLine([
          d.domain, d.sources.join(' '), d.tranco_rank ?? '', d.cc_rank ?? '', d.cc_hosts ?? '',
          Object.entries(d.tags).map(([k, v]) => `${k}: ${v}`).join('; '), d.lastScannedAt ?? '', d.lastScan ?? '',
          d.result ? d.result.tools : (d.lastTools ?? []).join(' '),
          ...rest.map((col) => d.result?.[col] ?? ''),
        ].map(String))).join(''));
        if (page.rows.length < query.limit) break;
      }
    });
  });

  /** What the permanent list knows about one domain, and the subdomains Common Crawl saw. */
  api.get('/domains/:domain', async (c) => {
    const domain = normalizeDomain(c.req.param('domain'));
    const known = domain ? await store.knownDomain(domain) : undefined;
    if (!domain || !known) throw new ToolError(404, 'not_found', 'This domain is not in the list of known domains.');
    const latest = await store.latestResult(domain);
    if (memberOf(c)) {
      return c.json({ domain: { ...known, tags: {}, sources: publicSources(known.sources) }, subdomains: await store.hostsOf(domain), result: latest ? memberRow(latest.row) : null });
    }
    return c.json({ domain: known, subdomains: await store.hostsOf(domain), result: latest ? { ...latest.row, scan: latest.jobId } : null });
  });

  api.post('/lists/:kind/refresh', async (c) => {
    const kind = c.req.param('kind');
    if (kind !== 'tranco' && kind !== 'commoncrawl' && kind !== 'commoncrawl-hosts') {
      throw new ToolError(404, 'not_found', 'Only tranco, commoncrawl and commoncrawl-hosts can be refreshed.');
    }
    if (refreshing.has(kind)) throw new ToolError(409, 'already_running', 'This list is being downloaded already.');
    refreshing.add(kind);
    // Common Crawl is a 2.2 GB stream: never inside the request (Railway closes long requests).
    refreshBuiltIn(kind, store, { settings, fetch: ctx.fetch, activity: ctx.activity, disk: ctx.disk })
      .catch((error: unknown) => ctx.activity.error('web-stack-atlas', `${kind}: the download could not start (${error instanceof Error ? error.message.slice(0, 200) : 'error'}).`))
      .finally(() => refreshing.delete(kind));
    await new Promise((r) => setTimeout(r, 50));
    return c.json({ list: await store.list(kind) }, 202);
  });

  api.post('/lists', async (c) => {
    const name = (c.req.query('name') ?? '').trim();
    if (!name || name.length > 100 || /[\u0000-\u001f]/.test(name)) throw badRequest('Give the list a name (?name=, at most 100 characters).');
    const text = await readText(c.req.raw, MAX_UPLOAD_BYTES);
    if (ctx.disk) {
      try {
        await ctx.disk.check();
      } catch (error) {
        ctx.activity.error('web-stack-atlas', `Upload "${name}" refused: ${(error as Error).message}`);
        throw new ToolError(507, 'disk_full', (error as Error).message);
      }
    }
    const list = await saveUpload(store, `upload-${randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, '')}`, name, text);
    ctx.activity.info('web-stack-atlas', `List "${name}" uploaded: ${list.count.toLocaleString('de-CH')} domains.`);
    return c.json({ list }, 201);
  });

  api.delete('/lists/:id', async (c) => {
    const list = await store.list(c.req.param('id'));
    if (!list) throw new ToolError(404, 'not_found', 'No such list.');
    if (list.kind !== 'upload') throw new ToolError(409, 'built_in_list', 'Built-in lists are refreshed, not deleted.');
    await store.deleteList(list.id);
    ctx.activity.info('web-stack-atlas', `List "${list.name}" deleted.`);
    return c.json({ deleted: list.id });
  });

  // ---- Jobs ----
  api.get('/jobs', async (c) => {
    const jobs = await store.jobs();
    return c.json({ jobs: await Promise.all(jobs.map(view)) });
  });

  /** Starts a run (the staff page's form and POST /api/v1/runs): checks the choice, picks the domains, queues it. */
  async function createJob(body: Record<string, unknown>) {
    const listId = String(body.list ?? '');
    const list = listId === 'all' ? await allList() : await store.list(listId);
    if (!list || !list.count || list.kind === 'hosts') throw badRequest(`The list "${listId}" doesn't exist or is empty. Refresh or upload it first.`, 'no_list');
    // A scan of all known domains can be narrowed to one source and to domains never scanned.
    let filter: AllFilter | undefined;
    let sourceName: string | null = null;
    if (listId === 'all') {
      const source = typeof body.source === 'string' && body.source ? body.source : null;
      if (source && !['tranco', 'commoncrawl', 'upload'].includes(source) && !(await store.list(source))) {
        throw badRequest('source is tranco, commoncrawl, upload (any upload) or the id of an upload.');
      }
      if ([body.unscanned, body.found, body.nothing].filter((v) => v === true).length > 1) {
        throw badRequest('unscanned, found and nothing exclude each other: choose one.');
      }
      if (body.countries !== undefined && !Array.isArray(body.countries)) throw badRequest('countries is a list of top-level domains (e.g. ["de", "at"]).');
      const countries = Array.isArray(body.countries) ? countryParam(body.countries.map(String).join(',')) : undefined;
      filter = { source, unscanned: body.unscanned === true, ...(body.found === true ? { found: true } : {}), ...(body.nothing === true ? { nothing: true } : {}), ...(countries ? { countries } : {}) };
      sourceName = !source ? null : source === 'upload' ? 'uploads' : source === 'tranco' ? 'Tranco' : source === 'commoncrawl' ? 'Common Crawl' : ((await store.list(source))?.name ?? source);
    } else if (body.source !== undefined || body.unscanned !== undefined || body.found !== undefined || body.nothing !== undefined || body.countries !== undefined) {
      throw badRequest('source, unscanned, found, nothing and countries only apply to the list "all".');
    }
    const trial = body.trial === undefined || body.trial === null ? null : Number(body.trial);
    if (trial !== null && (!Number.isInteger(trial) || trial < 1 || trial > TRIAL_MAX)) {
      throw badRequest(`trial is the number of domains for a batch (1 to ${TRIAL_MAX}); leave it out to scan everything.`);
    }
    // perCountry: the batch size applies to each country (each one's best ranked `trial`, of list "all").
    if (body.perCountry === true) {
      if (list.id !== 'all' || trial === null || body.pick === 'random') throw badRequest('perCountry needs the list "all", a batch size (trial) and the best ranked (not a random sample).');
      filter = { ...(filter ?? { source: null, unscanned: false }), perCountry: trial };
    }
    const pick = body.pick === 'random' ? 'random' : 'top';
    const only = Array.isArray(body.only) ? body.only.map(String) : [];
    const unknown = only.filter((t) => !TOOL_IDS.includes(t));
    if (unknown.length) throw badRequest(`Unknown tools: ${unknown.join(', ')}.`);
    const nameIn = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
    const id = `scan-${new Date().toISOString().slice(0, 10)}-${randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)}`;
    const job: Job = {
      id,
      // "Top 5'000 – …" or "Random 200 – …" for a batch; just the list for everything.
      name: nameIn || `${trial ? `${pick === 'random' ? 'Random' : 'Top'} ${trial.toLocaleString('de-CH')}${filter?.perCountry ? ' per country' : ''} – ` : ''}${list.name}${sourceName ? ` from ${sourceName}` : ''}${filter?.unscanned ? ', not scanned yet' : ''}${filter?.found ? ', with a result' : ''}${filter?.nothing ? ', scanned with nothing found' : ''}${countriesName(filter?.countries)}`,
      listId: list.id,
      listName: list.name,
      pick,
      limit: filter?.perCountry ? null : trial,
      ...(filter ? { filter } : {}),
      only,
      subdomains: body.subdomains !== false,
      enrich: body.enrich !== false,
      ct: body.ct !== false,
      status: 'queued',
      total: 0,
      checkpoint: 0,
      processed: 0,
      matches: 0,
      errors: 0,
      enrichTotal: 0,
      enriched: 0,
      companies: 0,
      dns: '',
      rate: 0,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      error: null,
    };
    job.total = await store.materialize(id, list.id, pick, trial, filter);
    // Behind another run, a filtered run of all known domains chooses again when it starts.
    if (list.id === 'all' && filter && (runner.current || (await store.jobs()).some((x) => x.id !== id && x.status === 'queued'))) job.pickAtStart = true;
    if (!job.total) throw badRequest('No known domain matches this choice (source, not scanned yet).', 'no_list');
    await store.saveJob(job);
    // One run: the new one replaces the finished runs before it (their results stay with the domains).
    await pruneRuns(job.id);
    runner.kick();
    return view(job);
  }
  api.post('/jobs', async (c) => c.json({ job: await createJob(await jsonBody(c.req.raw)) }, 201));

  api.get('/jobs/:id', async (c) => c.json({ job: await view(await findJob(c.req.param('id'))) }));

  api.post('/jobs/:id/pause', async (c) => {
    const job = await findJob(c.req.param('id'));
    if (runner.pause(job.id)) return c.json({ job: await view(job), pausing: true }, 202);
    if (job.status !== 'queued') throw new ToolError(409, 'not_running', `The job is ${job.status}.`);
    job.status = 'paused';
    await store.saveJob(job);
    return c.json({ job: await view(job) });
  });

  api.post('/jobs/:id/resume', async (c) => {
    const job = await findJob(c.req.param('id'));
    if (!['paused', 'failed', 'cancelled'].includes(job.status)) throw new ToolError(409, 'not_paused', `The job is ${job.status}.`);
    job.status = 'queued';
    job.finishedAt = null;
    job.error = null;
    await store.saveJob(job);
    runner.kick();
    return c.json({ job: await view(job) });
  });

  /** Stops a run for good (results found so far stay); `cancelling` while the running one winds down. */
  async function cancelJob(id: string) {
    const job = await findJob(id);
    if (runner.cancel(job.id)) return { job: await view(job), cancelling: true };
    if (!['queued', 'paused'].includes(job.status)) throw new ToolError(409, 'not_running', `The job is ${job.status}.`);
    job.status = 'cancelled';
    job.finishedAt = new Date().toISOString();
    await store.saveJob(job);
    return { job: await view(job), cancelling: false };
  }
  api.post('/jobs/:id/cancel', async (c) => {
    const r = await cancelJob(c.req.param('id'));
    return r.cancelling ? c.json(r, 202) : c.json({ job: r.job });
  });

  api.delete('/jobs/:id', async (c) => {
    const job = await findJob(c.req.param('id'));
    if (runner.current?.id === job.id) throw new ToolError(409, 'job_running', 'Pause or cancel the job first.');
    await store.deleteJob(job.id);
    ctx.activity.info('web-stack-atlas', `Scan "${job.name}" deleted.`);
    return c.json({ deleted: job.id });
  });

  /**
   * Results as a page or a CSV: of one run (`job`), or with null of the scan as a whole (every
   * domain's latest result, whichever run wrote it). Same filters and sorts for both.
   */
  const resultsPage = async (c: Context, job: Job | null) => {
    checkRows(c);
    const q = queryOf(c, MEMBER_SORTS);
    const tool = toolParam(q('tool'));
    const limit = Math.min(500, Math.max(1, Number(q('limit') ?? 100) || 100));
    const offset = Math.max(0, Number(q('offset') ?? 0) || 0);
    const sort = parseSort(q('sort'), q('dir'));
    const narrowed = toolFilter(q);
    const anyOf = job ? scoped(job, narrowed) : narrowed;
    const langs = resultFilter(q);
    const id = job?.id ?? null;
    const [total, results] = await Promise.all([store.resultCount(id, tool, anyOf, langs), store.results(id, { tool, anyOf, offset, limit, sort, ...langs })]);
    spendRows(c, results.length);
    const member = !!memberOf(c);
    return c.json({ total, offset, rows: results.map((r) => (member ? memberRow(r.row) : r.row)) });
  };
  const resultsCsv = (c: Context, job: Job | null) => {
    const tool = toolParam(c.req.query('tool'));
    const sort = parseSort(c.req.query('sort'), c.req.query('dir'));
    const plugin = c.req.query('plugin');
    const category = c.req.query('category');
    const narrowed = toolFilter((k) => c.req.query(k));
    const anyOf = job ? scoped(job, narrowed) : narrowed;
    const langs = resultFilter((k) => c.req.query(k));
    const id = job?.id ?? null;
    const file = `${job ? job.id : `scan-${new Date().toISOString().slice(0, 10)}`}${langs.agency ? `-agency-${langs.agency.replace(/[^a-z0-9.-]/g, '')}` : ''}${langs.q ? `-${langs.q.replace(/[^a-z0-9.-]/g, '')}` : ''}${tool ? `-${tool}` : ''}${category ? `-${category}` : ''}${plugin ? `-plugin-${plugin}` : ''}${langs.lang ? `-${langs.lang.join('-')}` : ''}.csv`;
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="${file}"`);
    c.header('Cache-Control', 'no-store');
    return stream(c, async (out) => {
      await out.write('\ufeff' + csvLine([...COLUMNS]));
      for (let offset = 0; ; offset += 1000) {
        const page = await store.results(id, { tool, anyOf, offset, limit: 1000, sort, ...langs });
        if (!page.length) break;
        // The scan as a whole: "rank" is the place in this file (ranks of different runs don't compare).
        await out.write(page.map((r, i) => csvLine(COLUMNS.map((col) => (col === 'rank' && !job ? String(offset + i + 1) : r.row[col] ?? '')))).join(''));
      }
    });
  };

  api.get('/jobs/:id/results', async (c) => resultsPage(c, await findJob(c.req.param('id'))));
  api.get('/jobs/:id/results.csv', async (c) => resultsCsv(c, await findJob(c.req.param('id'))));

  // ---- The scan as a whole: every run adds to it ----
  api.get('/results', (c) => resultsPage(c, null));
  /** The agencies credited on the sites found: sites, languages, lead scores, integrations (most sites first); ?tool= only their sites on it. */
  api.get('/agencies', async (c) => {
    const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 100) || 100));
    const offset = Math.max(0, Number(c.req.query('offset') ?? 0) || 0);
    const page = await store.agencies({ q: domainSearch(c.req.query('q')), countries: countryParam(c.req.query('country')), tool: toolParam(c.req.query('tool')), offset, limit });
    return c.json({ total: page.total, offset, agencies: page.rows });
  });

  // ---- Countries: which ones the imports keep (SuperAdmins on the page; see countries.ts) ----
  const countriesView = async () => {
    const [settings, known] = await Promise.all([readCountrySettings(store), store.registryStats()]);
    return {
      perCountry: settings.perCountry,
      perCountryMax: PER_COUNTRY_MAX,
      countries: COUNTRIES.map((x) => ({ tld: x.tld, name: x.name, chosen: settings.countries.includes(x.tld), swiss: SWISS.has(x.tld), known: known.byCountry[x.tld] ?? 0, found: known.foundByCountry[x.tld] ?? 0 })),
    };
  };
  api.get('/countries', async (c) => c.json(await countriesView()));
  // ---- Reports tab: everything in one answer, kept a minute (the queries read every result) ----
  const reportCache = new Map<string, { at: number; data: unknown }>();
  api.get('/report', async (c) => {
    const countries = countryParam(c.req.query('country'));
    const rawDepth = c.req.query('depth');
    const depth = rawDepth === undefined || rawDepth === '' ? undefined : Number(rawDepth);
    if (depth !== undefined && !(Number.isInteger(depth) && depth >= 100 && depth <= 1_000_000)) throw badRequest('depth is a whole number from 100 to 1,000,000: each country\'s best ranked domains.');
    const key = (countries ?? []).join(',') + '|' + (depth ?? '');
    const hit = reportCache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return c.json(hit.data);
    const { data, byCountry } = await store.fullReport(countries, depth);
    const out = {
      at: new Date().toISOString(),
      countries: countries ?? [],
      depth: depth ?? null,
      ...data,
      categories: Object.fromEntries([...new Set([...Object.keys(data.tools), ...Object.values(data.toolsByCountry).flatMap((m) => Object.keys(m))])].map((t) => [t, CATEGORY.get(t) ?? 'other'])),
      byCountry: byCountry.map((r) => ({ ...r, name: COUNTRY_NAME.get(r.tld) ?? r.tld })),
    };
    if (reportCache.size > 50) reportCache.clear();
    reportCache.set(key, { at: Date.now(), data: out });
    return c.json(out);
  });
  /** Per country: known domains, scanned, sites found, multilingual, leads of 60 or more. */
  api.get('/countries/report', async (c) => {
    const rows = await store.countryReport();
    const total = rows.reduce((t, r) => ({ known: t.known + r.known, scanned: t.scanned + r.scanned, found: t.found + r.found, multilingual: t.multilingual + r.multilingual, leads60: t.leads60 + r.leads60 }), { known: 0, scanned: 0, found: 0, multilingual: 0, leads60: 0 });
    // Leads are Supertext's own prioritisation: not for members.
    const hide = memberOf(c) ? { leads60: null } : {};
    return c.json({ total: { ...total, ...hide }, countries: rows.map((r) => ({ ...r, name: COUNTRY_NAME.get(r.tld) ?? r.tld, ...hide })) });
  });
  api.put('/countries', async (c) => {
    const body = await jsonBody(c.req.raw);
    if (!Array.isArray(body.countries) || !body.countries.length) throw badRequest('countries is a list of top-level domains, at least one (e.g. ["ch", "li", "de"]).');
    const countries = countryParam(body.countries.map(String).join(',')) ?? [];
    const before = await readCountrySettings(store);
    const per = body.perCountry === undefined ? before.perCountry : Number(body.perCountry);
    if (!Number.isInteger(per) || per < 0 || per > PER_COUNTRY_MAX) throw badRequest(`perCountry is a whole number from 0 to ${PER_COUNTRY_MAX.toLocaleString('en-US')}.`);
    await store.cachePut(COUNTRY_SETTINGS_KEY, { countries, perCountry: per });
    const added = countries.filter((t) => !before.countries.includes(t));
    const removed = before.countries.filter((t) => !countries.includes(t));
    const names = (l: string[]) => l.map((t) => COUNTRY_NAME.get(t) ?? t).join(', ');
    ctx.activity.info('web-stack-atlas', `Countries changed${added.length ? `; added ${names(added)}` : ''}${removed.length ? `; removed ${names(removed)}` : ''}; ${per.toLocaleString('de-CH')} Common Crawl domains per country outside Switzerland. The next list update applies it.`);
    return c.json(await countriesView());
  });
  api.get('/results.csv', (c) => resultsCsv(c, null));
  /**
   * One website scanned now, for everyone signed in (members within MEMBER_SCANS_PER_HOUR): a known domain
   * is stored like Scan now, any other only answered. Members get the systems, languages and title.
   */
  api.post('/scan-site', async (c) => {
    const body = await jsonBody(c.req.raw);
    const domain = normalizeDomain(String(body.domain ?? '').slice(0, 300), SCAN_TLDS);
    if (!domain) throw new ToolError(400, 'bad_domain', 'Enter a website address such as example.ch (the 32 country domains Web Stack Atlas covers, .com, .eu, .org and a few more).');
    const member = memberOf(c);
    if (member && !memberScans.take(member)) throw new ToolError(429, 'rate_limited', `You can scan ${ctx.config.members.scansPerHour} websites an hour. Try again later.`);
    const known = await store.knownDomain(domain);
    let view;
    if (known) {
      const result = await runner.scanOne(domain);
      if (!result) throw new ToolError(429, 'busy', 'Three websites are being scanned already; try again in a moment.');
      const after = await store.knownDomain(domain);
      view = { ...apiView(domain, (await store.latestResult(domain))?.row ?? null, result.tools, after?.lastScannedAt ?? new Date().toISOString(), plugins), stored: true };
    } else {
      const row = await runner.scanOnly(domain);
      if (row === 'busy') throw new ToolError(429, 'busy', 'Three websites are being scanned already; try again in a moment.');
      view = { ...apiView(domain, row, [], new Date().toISOString(), plugins), stored: false };
    }
    if (!member) return c.json(view);
    const { company: _c, agency: _a, lead: _l, ...rest } = view;
    return c.json(rest);
  });

  /** Sites found, with company data, domains scanned and the integrations found (the list's size: GET /lists). */
  api.get('/summary', async (c) => {
    const [summary, counts] = await Promise.all([store.summary(), store.toolCounts(null)]);
    return c.json({ ...summary, counts });
  });

  const publicApi = publicRoutes({ config: ctx.config, store, runner, plugins, activity: ctx.activity, requests: ctx.requests, mailer: ctx.mailer });
  const runs: RunControl = {
    list: async () => Promise.all((await store.jobs()).map(view)),
    get: async (id) => view(await findJob(id)),
    create: createJob,
    cancel: cancelJob,
  };
  const keyApi = apiRoutes({ config: ctx.config, store, runner, plugins, activity: ctx.activity, runs });
  return { api, publicApi, keyApi, runner, store, ready, plugins, pruneRuns };
}

/**
 * A scan's results are the domains whose latest result it wrote, and with "only" just the rows
 * with one of those tools (the stored result has every tool found). Combined with the plugin filter.
 */
function scoped(job: Job, anyOf: string[] | undefined): string[] | undefined {
  const only = onlyList(job);
  if (!only) return anyOf;
  if (!anyOf) return only;
  const both = only.filter((t) => anyOf.includes(t));
  return both.length ? both : ['-'];
}

/** ?lang=de,fr (sites in any of these languages, two- or three-letter codes) and ?langs=2 (at least this many languages). */
function langParams(q: (k: string) => string | undefined): LangFilter {
  const raw = q('lang') || undefined;
  const lang = raw ? [...new Set(raw.split(',').map((l) => l.trim()).filter(Boolean))] : undefined;
  if (lang && (lang.length > 50 || lang.some((l) => !/^[a-z]{2,3}$/.test(l)))) throw badRequest('lang is one or more language codes like de or de,fr,it.');
  const count = q('langs') || undefined;
  const minLangs = count === undefined ? undefined : Number(count);
  if (minLangs !== undefined && !(Number.isInteger(minLangs) && minLangs >= 1 && minLangs <= 20)) throw badRequest('langs is a number from 1 to 20.');
  return { lang: lang?.length ? lang : undefined, minLangs };
}

/** The results' filters: languages, ?q= (domain), ?agency= (an agency's key) and ?min_score= (lead score). */
function resultFilter(q: (k: string) => string | undefined): LangFilter {
  const agency = (q('agency') ?? '').trim().toLowerCase() || undefined;
  if (agency && agency.length > 200) throw badRequest('agency is the key GET /agencies gives (at most 200 characters).');
  const raw = q('min_score');
  const minScore = raw === undefined || raw === '' ? undefined : Number(raw);
  if (minScore !== undefined && !(Number.isInteger(minScore) && minScore >= 0 && minScore <= 100)) throw badRequest('min_score is a number from 0 to 100.');
  return { ...langParams(q), q: domainSearch(q('q')), agency, minScore, countries: countryParam(q('country')) };
}

/** " in Germany, Austria" for a run's name (", 5 countries" when there are more than three). */
function countriesName(list: string[] | undefined): string {
  if (!list?.length) return '';
  return list.length > 3 ? `, ${list.length} countries` : ` in ${list.map((t) => COUNTRY_NAME.get(t) ?? t).join(', ')}`;
}

/** ?country=de,at: top-level domains of supported countries (see countries.ts). */
function countryParam(raw: string | undefined): string[] | undefined {
  const list = (raw ?? '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return undefined;
  const unknown = list.filter((t) => !COUNTRY_TLDS.includes(t));
  if (unknown.length) throw badRequest(`country takes top-level domains of supported countries (${COUNTRY_TLDS.join(', ')}); unknown: ${unknown.join(', ').slice(0, 100)}.`);
  return [...new Set(list)];
}

/** ?q=: results whose domain contains this text (at most 100 characters). */
function domainSearch(value: string | undefined): string | undefined {
  const q = (value ?? '').trim().toLowerCase();
  if (q.length > 100) throw badRequest('Search for at most 100 characters.');
  return q || undefined;
}

function toolParam(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (!TOOL_IDS.includes(value)) throw badRequest(`Unknown tool "${value}".`);
  return value;
}

/** The body as text, refusing more than `max` bytes while it streams in. */
async function readText(request: Request, max: number): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > max) throw new ToolError(413, 'payload_too_large', `Lists up to ${max / 1024 / 1024} MB.`);
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new ToolError(413, 'payload_too_large', `Lists up to ${max / 1024 / 1024} MB.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) throw badRequest('Send a JSON body.');
  const text = await readText(request, 64 * 1024);
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw badRequest('The body is not a JSON object.');
  }
}

/** Sorts members may use (none that orders by company data or lead score). */
const MEMBER_SORTS: ReadonlySet<string> = new Set(['rank', 'tools', 'languages', 'hosts', 'domain']);
const MEMBER_DOMAIN_SORTS: ReadonlySet<string> = new Set(['rank', 'domain', 'hosts', 'scanned', 'tools', 'languages']);
/** What members see of a result row: everything about the site, nothing about the company, agency, lead score or uploads. */
const MEMBER_HIDDEN_COLUMNS = new Set<string>([
  'tags', 'uid', 'match', 'imprint_names', 'company', 'legal_form', 'seat', 'zip', 'reg_status', 'size_hint', 'founded', 'capital', 'auditor',
  'branches', 'taken_over', 'purpose', 'register_url', 'lead_score', 'lead_reasons', 'agency', 'agency_url', 'agency_detail',
]);
const publicSources = (sources: string[] | string | undefined) => {
  if (Array.isArray(sources)) return sources.filter((x) => !x.startsWith('upload'));
  return (sources ?? '').split(/[ ,;]+/).filter((x) => x && !x.startsWith('upload')).join(' ');
};
export function memberRow(row: Row): Row {
  const out = { ...row } as Record<string, string>;
  for (const k of MEMBER_HIDDEN_COLUMNS) if (k in out) out[k] = '';
  if (out.sources) out.sources = publicSources(out.sources) as string;
  return out as Row;
}
function memberDomainView<T extends { tags: unknown; sources: string[]; result: Record<string, string> | null }>(d: T): T {
  const result = d.result ? Object.fromEntries(Object.entries(d.result).map(([k, v]) => [k, MEMBER_HIDDEN_COLUMNS.has(k) ? '' : v])) : null;
  return { ...d, tags: {}, sources: publicSources(d.sources) as string[], result };
}

/** Rows a member may read per calendar day (UTC), in memory (one replica; a restart resets it). */
class DailyBudget {
  private readonly used = new Map<string, { day: string; n: number }>();
  constructor(private readonly perDay: number) {}
  private today(key: string) {
    const day = new Date().toISOString().slice(0, 10);
    const u = this.used.get(key);
    if (!u || u.day !== day) {
      if (this.used.size > 50_000) this.used.clear();
      const fresh = { day, n: 0 };
      this.used.set(key, fresh);
      return fresh;
    }
    return u;
  }
  left(key: string) {
    return this.today(key).n < this.perDay;
  }
  add(key: string, n: number) {
    this.today(key).n += n;
  }
}

/** Counts per key in a sliding hour, in memory. */
class HourlyCount {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly limit: number) {}
  take(key: string, now = Date.now()) {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 50_000) this.hits.clear();
    return true;
  }
}
