import pg from 'pg';
import { agencyKey } from './agency.js';
import { tldOf } from './countries.js';
import { CONTEXT_TOOLS } from './fingerprints.js';
import { compareRows, orderBy, SORTS, type Sort } from './sort.js';
import type { Row } from './detect.js';

/**
 * Domain lists, jobs and results of Web Stack Atlas. Postgres when DATABASE_URL is
 * set (jobs survive a redeploy and resume), memory otherwise (tests, local runs).
 * These are not credentials, so they live in their own tables, not in tool_credentials.
 */

export type ListKind = 'tranco' | 'commoncrawl' | 'upload' | 'all' | 'hosts';

/** What an import knows about a domain (merged into the permanent list). */
export interface DomainInfo {
  tranco_rank?: number;
  /** Common Crawl web graph: harmonic-centrality rank and value, PageRank rank and value, hosts seen under the domain. */
  cc_rank?: number;
  cc_hc?: number;
  cc_pr_rank?: number;
  cc_pr?: number;
  cc_hosts?: number;
  /** Columns of an uploaded list (company-level only, see sources.ts). */
  tags?: Record<string, string>;
}

/** One domain of the permanent list: every domain any import ever brought in. */
export interface KnownDomain extends DomainInfo {
  domain: string;
  firstSeen: string;
  lastSeen: string;
  /** List ids it came from: tranco, commoncrawl, upload-…. */
  sources: string[];
  tags: Record<string, string>;
  lastScannedAt: string | null;
  lastScan: string | null;
  /** Tools found by the last scan (empty: scanned, nothing found). */
  lastTools: string[] | null;
}

/** Which known domains a scan of "all" covers. */
export interface AllFilter {
  /** Only domains from this source (tranco, commoncrawl, an upload id, or "upload" for any upload). */
  source: string | null;
  /** Only domains no scan has looked at yet. */
  unscanned: boolean;
  /** Only domains with a result (an integration found), e.g. to scan them again with new detections. */
  found?: boolean;
  /** Only domains scanned with nothing found, e.g. to look for a system detected since. */
  nothing?: boolean;
  /** Only domains of these countries (top-level domains, see countries.ts). */
  countries?: string[];
  /**
   * The best ranked N of each country: the cut is made first, then unscanned/found apply, so
   * "2'000 per country, not scanned yet" completes each country's top 2'000. The run's limit is ignored.
   */
  perCountry?: number;
}

export interface RegistryStats {
  total: number;
  bySource: Record<string, number>;
  /** Known domains per country (top-level domain). */
  byCountry: Record<string, number>;
  /** Sites found (results) per country: what the Results and Agencies country pickers count. */
  foundByCountry: Record<string, number>;
  scanned: number;
  hosts: number;
  hostDomains: number;
}

export interface DomainList {
  id: string;
  name: string;
  kind: ListKind;
  count: number;
  refreshedAt: string | null;
  /** Set while a download runs: how far it got, or why it failed. */
  refresh: {
    running: boolean;
    /** Lines read so far. */
    read: number;
    error: string | null;
    startedAt: string;
    /** Bytes downloaded (compressed) and the size of the download, when the server sent it: the percentage. */
    bytes?: number;
    totalBytes?: number | null;
    /** Domains (or subdomains) kept so far. */
    found?: number;
  } | null;
  /** Where the list came from (shown in the GUI). */
  origin: string;
}

export interface ListDomain {
  rank: number;
  domain: string;
  info?: DomainInfo;
}

export type JobStatus = 'queued' | 'running' | 'enriching' | 'paused' | 'done' | 'failed' | 'cancelled';

export interface Job {
  id: string;
  name: string;
  listId: string;
  listName: string;
  /** `top`: best ranked first; `random`: a random sample. */
  pick: 'top' | 'random';
  /** Number of domains for a trial run; null = the whole list. */
  limit: number | null;
  /** For the list "all": which known domains. */
  filter?: AllFilter;
  /** Queued behind another run: chooses its domains again when it starts (what the other scans meanwhile drops out). */
  pickAtStart?: boolean;
  /** Keep only rows with one of these tools (empty: every tool). */
  only: string[];
  subdomains: boolean;
  enrich: boolean;
  /** Use Akeneo Cloud certificate names. */
  ct: boolean;
  status: JobStatus;
  total: number;
  /** Every domain with idx < checkpoint is done (resume point). */
  checkpoint: number;
  processed: number;
  matches: number;
  errors: number;
  enrichTotal: number;
  enriched: number;
  companies: number;
  dns: string;
  /** Domains per second, last measurement. */
  rate: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
}

export interface StoredResult {
  rank: number;
  row: Row;
  enriched: boolean;
}

/** What the Domains view asks for: the permanent list, filtered, sorted and paged. */
export interface DomainQuery {
  /** Part of the domain, a tag or the company name. */
  q?: string;
  /** Search the domain only (members: not tags or company names). */
  domainOnly?: boolean;
  /** tranco, commoncrawl, upload (every upload) or one upload's list id. */
  source?: string;
  /** found: an integration was found; nothing: scanned, nothing found; yes: scanned; no: never scanned. */
  scanned?: 'found' | 'nothing' | 'yes' | 'no';
  /** Has this integration (latest result). */
  tool?: string;
  /** Has one of these integrations (the plugin filter). */
  anyOf?: string[];
  /** The site is in one of these languages (two-letter codes, latest result). */
  lang?: string[];
  /** The site is in at least this many languages. */
  minLangs?: number;
  /** Only domains of these countries (top-level domains). */
  countries?: string[];
  sort: DomainSort;
  offset: number;
  limit: number;
}

export type DomainSortKey = 'rank' | 'domain' | 'hosts' | 'scanned' | 'tools' | 'company' | 'size' | 'languages' | 'lead';

export interface ScanSummary {
  /** Domains whose latest result found an integration. */
  found: number;
  /** Of those, with a company from Zefix. */
  companies: number;
  /** Known domains a run has scanned. */
  scanned: number;
}

/** Language filters on results (scan view and Domains view). */
export interface LangFilter {
  /** The site is in one of these languages (codes). */
  lang?: string[];
  minLangs?: number;
  /** The domain contains this text (lower case). */
  q?: string;
  /** Credited to this agency (its key: the agency's domain, else its name in lower case; see agency.ts). */
  agency?: string;
  /** Lead score at least this. */
  minScore?: number;
  /** Only domains of these countries (top-level domains). */
  countries?: string[];
}

/** The languages of a stored row, as codes. */
export const langsOf = (row: Pick<Row, 'languages'> | null | undefined) => (row?.languages ?? '').split(' ').filter(Boolean);
const langOk = (row: Row, f: LangFilter = {}) => {
  const langs = langsOf(row);
  return (!f.lang?.length || f.lang.some((l) => langs.includes(l))) && (!f.minLangs || langs.length >= f.minLangs) && (!f.q || row.domain.includes(f.q))
    && (!f.agency || agencyKey(row) === f.agency) && (!f.minScore || Number(row.lead_score || 0) >= f.minScore)
    && (!f.countries?.length || f.countries.includes(tldOf(row.domain)));
};
/** The domain search as a LIKE pattern ($6), or null. */
const likeOf = (q: string | undefined) => (q ? `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%` : null);
/** SQL for the number of languages of r.row / row. */
export const LANG_COUNT_SQL = (alias: string) => `COALESCE(cardinality(string_to_array(NULLIF(${alias}row->>'languages', ''), ' ')), 0)`;
export interface DomainSort {
  key: DomainSortKey;
  dir: 'asc' | 'desc';
}

/** How many domains each status filter would show, with every other filter applied. */
export interface StatusCounts {
  all: number;
  found: number;
  nothing: number;
  yes: number;
  no: number;
}

/** One known domain with its latest result, if a scan found something. */
export interface DomainRow extends KnownDomain {
  result: Row | null;
  /** The scan that wrote the result. */
  resultJob: string | null;
}

export interface ScanStore {
  migrate(): Promise<void>;
  lists(): Promise<DomainList[]>;
  list(id: string): Promise<DomainList | undefined>;
  saveList(list: DomainList): Promise<void>;
  /** Replaces the list's domains with these, in batches. */
  replaceDomains(listId: string, domains: AsyncIterable<ListDomain[]>): Promise<number>;
  deleteList(id: string): Promise<void>;
  /** Removes what a stopped import left half-loaded (staging rows). */
  dropStaging(): Promise<void>;

  /** Adds domains to the permanent list (or updates them): source, numbers, tags. Never removes. */
  mergeDomains(source: string, domains: ListDomain[]): Promise<void>;
  knownDomain(domain: string): Promise<KnownDomain | undefined>;
  registryStats(): Promise<RegistryStats>;
  /** Remembers the outcome of a scan per domain (also for domains where nothing was found). */
  markScanned(jobId: string, entries: { domain: string; tools: string[] }[]): Promise<void>;
  /**
   * Marks the run's domains (those before \`before\`, or all) as scanned where the mark is missing,
   * e.g. after a failed write. Returns how many the run picked there and how many it had to mark.
   */
  markJobScanned(jobId: string, before: number | null): Promise<{ picked: number; repaired: number }>;
  /** Subdomain labels Common Crawl saw (replaced by each import), per registrable domain. */
  replaceHosts(batches: AsyncIterable<{ domain: string; sub: string }[]>): Promise<number>;
  hostsOf(domain: string): Promise<string[]>;

  jobs(): Promise<Job[]>;
  job(id: string): Promise<Job | undefined>;
  saveJob(job: Job): Promise<void>;
  deleteJob(id: string): Promise<void>;
  /** Copies `limit` domains of the list (top ranks or random) into the job. Returns how many. List "all": the permanent list, with `filter`. */
  materialize(jobId: string, listId: string, pick: 'top' | 'random', limit: number | null, filter?: AllFilter): Promise<number>;
  jobDomains(jobId: string, fromIdx: number, count: number): Promise<{ idx: number; domain: string; rank: number }[]>;

  /**
   * The domain's result: one per domain, a newer scan replaces it. `sameJobOnly`: only when the
   * stored result is still this job's (enrichment must not undo a newer scan).
   */
  putResult(jobId: string, result: StoredResult, options?: { sameJobOnly?: boolean }): Promise<void>;
  /** A scan found nothing (any more) on the domain: its old result goes. */
  clearResult(domain: string): Promise<void>;
  /** The domain's result, whichever scan wrote it. */
  latestResult(domain: string): Promise<(StoredResult & { jobId: string }) | undefined>;
  /** The permanent list with the latest results (Domains view, CSV). */
  domains(query: DomainQuery): Promise<{ total: number; rows: DomainRow[]; statusCounts: StatusCounts }>;
  /** `tool`: rows with that tool; `anyOf`: rows with at least one of these tools (e.g. those Supertext has a plugin for). */
  /**
   * A run's results (`jobId`), or with null the scan's: every domain's latest result, whichever
   * run wrote it; then `rank` is the domain's place in the list of known domains (Tranco, then
   * Common Crawl).
   */
  results(jobId: string | null, options: { tool?: string; anyOf?: string[]; offset: number; limit: number; sort?: Sort } & LangFilter): Promise<StoredResult[]>;
  resultCount(jobId: string | null, tool?: string, anyOf?: string[], langs?: LangFilter): Promise<number>;
  /** The scan as a whole: sites found, with company data, domains scanned. */
  summary(): Promise<ScanSummary>;
  /** How many results per language: of one scan, or (no job) every domain's latest. */
  languageCounts(jobId?: string): Promise<Record<string, number>>;
  toolCounts(jobId: string | null, anyOf?: string[]): Promise<Record<string, number>>;
  /** Results not enriched yet (rank order). */
  unenriched(jobId: string, limit: number): Promise<StoredResult[]>;

  /** Agencies credited on the sites found, with their sites' numbers (most sites first). */
  /** Agencies credited on the sites found (of these countries, running this integration), with those sites' numbers (most sites first). */
  agencies(options: { q?: string; countries?: string[]; tool?: string; offset: number; limit: number }): Promise<{ total: number; rows: AgencyRow[] }>;
  /** The figures of the Reports tab for the sites found (of these countries, or all). */
  report(countries?: string[], depth?: number): Promise<ReportData>;
  /** report() and countryReport() together. */
  fullReport(countries?: string[], depth?: number): Promise<{ data: ReportData; byCountry: CountryReportRow[] }>;
  /** Per country (top-level domain): known, scanned, sites found, multilingual sites, leads (most known first). */
  countryReport(depth?: number): Promise<CountryReportRow[]>;
  /** Stores each known domain's place within its country (after list imports and at start); returns the rows changed. */
  rankCountries(): Promise<number>;
  /** The known domains of these countries (the subdomain import keeps only theirs outside Switzerland). */
  knownDomains(countries: string[]): Promise<Set<string>>;

  /** Called on every result before it's stored (the lead score; see lead.ts). */
  setScorer(scorer: ((row: Row) => boolean) | null): void;
  /** Runs the scorer over every stored result again; returns how many changed. */
  rescore(): Promise<number>;

  cacheGet(key: string): Promise<unknown | undefined>;
  cachePut(key: string, value: unknown): Promise<void>;
  close(): Promise<void>;
}

/** The Reports tab's figures about the sites found (see report). */
export interface ReportData {
  found: number;
  /** Sites per integration id. */
  tools: Record<string, number>;
  /** Sites per lead score band: [0–9, 10–19, …, 90–100]. */
  leadBands: number[];
  /** Sites by number of languages: [none detected, 1, 2, 3, 4 or more]. */
  langCounts: number[];
  /** Sites per language code, most first (at most 15). */
  languages: { lang: string; n: number }[];
  /** Sites by the day of their latest scan (Zurich time), the last 60 days: { day: 'YYYY-MM-DD', n }. */
  perDay: { day: string; n: number }[];
  /** Distinct agencies credited. */
  agencies: number;
  /** Sites per country and integration (all countries, whatever the filter): { de: { wordpress: 412, … }, … }. */
  toolsByCountry: Record<string, Record<string, number>>;
  /** Sites per country and language (every country, whatever the filter). */
  langsByCountry: Record<string, Record<string, number>>;
  /** Sites per integration and language (of the filtered countries). */
  langsByTool: Record<string, Record<string, number>>;
}

/** report() over result rows (the memory store; Postgres does the same in SQL). */
export function reportOf(rows: { row: Row; scannedAt: string }[], everyRow: Row[] = rows.map((r) => r.row)): ReportData {
  const toolsByCountry: Record<string, Record<string, number>> = {};
  const langsByCountry: Record<string, Record<string, number>> = {};
  for (const row of everyRow) {
    const by = (toolsByCountry[tldOf(row.domain)] ??= {});
    for (const t of row.tools.split(' ').filter(Boolean)) by[t] = (by[t] ?? 0) + 1;
    const byL = (langsByCountry[tldOf(row.domain)] ??= {});
    for (const l of langsOf(row)) byL[l] = (byL[l] ?? 0) + 1;
  }
  const langsByTool: Record<string, Record<string, number>> = {};
  for (const { row } of rows) {
    const l = langsOf(row);
    for (const t of row.tools.split(' ').filter(Boolean)) {
      const by = (langsByTool[t] ??= {});
      for (const x of l) by[x] = (by[x] ?? 0) + 1;
    }
  }
  const tools: Record<string, number> = {};
  const leadBands = Array(10).fill(0);
  const langCounts = Array(5).fill(0);
  const langs: Record<string, number> = {};
  const days: Record<string, number> = {};
  const agencies = new Set<string>();
  const since = Date.now() - 60 * 86_400_000;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' });
  for (const { row, scannedAt } of rows) {
    for (const t of row.tools.split(' ').filter(Boolean)) tools[t] = (tools[t] ?? 0) + 1;
    leadBands[Math.min(9, Math.floor(Number(row.lead_score || 0) / 10))]++;
    const l = langsOf(row);
    langCounts[Math.min(4, l.length)]++;
    for (const x of l) langs[x] = (langs[x] ?? 0) + 1;
    if (Date.parse(scannedAt) >= since) { const d = day.format(new Date(scannedAt)); days[d] = (days[d] ?? 0) + 1; }
    const k = agencyKey(row);
    if (k) agencies.add(k);
  }
  return {
    found: rows.length, tools, leadBands, langCounts,
    languages: Object.entries(langs).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 15).map(([lang, n]) => ({ lang, n })),
    perDay: Object.entries(days).sort((a, b) => a[0].localeCompare(b[0])).map(([d, n]) => ({ day: d, n })),
    agencies: agencies.size,
    toolsByCountry,
    langsByCountry,
    langsByTool,
  };
}

/** One country of the report (see countryReport). */
export interface CountryReportRow {
  tld: string;
  known: number;
  /** Scanned at least once (with or without a result). */
  scanned: number;
  /** Sites found: a result with an integration. */
  found: number;
  /** Of those, in two or more languages. */
  multilingual: number;
  /** Of those, with a lead score of 60 or more. */
  leads60: number;
}

/** One agency of the Agencies view. */
export interface AgencyRow {
  /** What the results filter takes (?agency=). */
  key: string;
  name: string;
  url: string;
  sites: number;
  /** Of those, in two or more languages. */
  multilingual: number;
  /** Highest and average lead score of its sites. */
  topScore: number;
  avgScore: number;
  /** Integrations on its sites: id → sites (context-only tools left out). */
  tools: Record<string, number>;
  /** A few of its sites, best lead first. */
  examples: string[];
}

/** Groups result rows by agency (the memory store; Postgres does the same in SQL). */
export function groupAgencies(rows: Row[], q?: string): AgencyRow[] {
  const map = new Map<string, { names: Map<string, number>; url: string; rows: Row[] }>();
  for (const row of rows) {
    const key = agencyKey(row);
    if (!key) continue;
    const g = map.get(key) ?? { names: new Map<string, number>(), url: row.agency_url ?? '', rows: [] as Row[] };
    g.names.set(row.agency, (g.names.get(row.agency) ?? 0) + 1);
    g.rows.push(row);
    map.set(key, g);
  }
  const needle = q?.toLowerCase();
  return [...map.entries()]
    .map(([key, g]) => {
      const scores = g.rows.map((r) => Number(r.lead_score || 0));
      const tools: Record<string, number> = {};
      for (const r of g.rows) for (const t of r.tools.split(' ').filter((t) => t && !CONTEXT_TOOLS.has(t))) tools[t] = (tools[t] ?? 0) + 1;
      return {
        key,
        // The name used most; on a tie the first in order (as Postgres' mode()).
        name: [...g.names.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0],
        url: g.url,
        sites: g.rows.length,
        multilingual: g.rows.filter((r) => langsOf(r).length >= 2).length,
        topScore: Math.max(...scores),
        avgScore: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
        tools,
        examples: [...g.rows].sort((a, b) => Number(b.lead_score || 0) - Number(a.lead_score || 0)).slice(0, 5).map((r) => r.domain),
      };
    })
    .filter((a) => !needle || a.key.includes(needle) || a.name.toLowerCase().includes(needle))
    .sort((a, b) => b.sites - a.sites || b.topScore - a.topScore || a.key.localeCompare(b.key));
}

/** Does a known domain pass the filter of a scan over "all"? */
function matchesFilter(k: KnownDomain, filter: AllFilter | undefined, hasResult: boolean) {
  // A domain with a result counts as scanned, recorded or not (as on the Domains tab).
  if (filter?.unscanned && (k.lastScannedAt || hasResult)) return false;
  if (filter?.found && !hasResult) return false;
  if (filter?.nothing && (!k.lastScannedAt || hasResult)) return false;
  if (filter?.countries?.length && !filter.countries.includes(tldOf(k.domain))) return false;
  if (!filter?.source) return true;
  return filter.source === 'upload' ? k.sources.some((s) => s.startsWith('upload-')) : k.sources.includes(filter.source);
}

/** The order of "all": Tranco rank first (the most visited sites), then Common Crawl rank, then the rest by name. */
function knownOrder(a: KnownDomain, b: KnownDomain) {
  const key = (k: KnownDomain): [number, number] =>
    k.tranco_rank != null ? [0, k.tranco_rank] : k.cc_rank != null ? [1, k.cc_rank] : [2, 0];
  const [ga, ra] = key(a);
  const [gb, rb] = key(b);
  return ga - gb || ra - rb || a.domain.localeCompare(b.domain);
}

/** The Domains view's orders for the memory store (Postgres: domainOrderBy). Rows without a value last. */
function compareDomains(sort: DomainSort) {
  const value = (d: DomainRow): number | string | null => {
    switch (sort.key) {
      case 'domain': return d.domain;
      case 'hosts': return d.cc_hosts ?? null;
      case 'scanned': return d.lastScannedAt;
      case 'tools': return d.lastTools ? d.lastTools.length : null;
      case 'company': return d.result?.company ? d.result.company.toLowerCase() : null;
      case 'size': return d.result ? SORTS.size.value(d.result, 0) : null;
      case 'languages': return d.result && langsOf(d.result).length ? langsOf(d.result).length : null;
      case 'lead': return d.result?.lead_score ? Number(d.result.lead_score) : null;
      default: return null;
    }
  };
  return (a: DomainRow, b: DomainRow) => {
    if (sort.key !== 'rank') {
      const va = value(a);
      const vb = value(b);
      if (va !== vb) {
        if (va === null) return 1;
        if (vb === null) return -1;
        const c = va < vb ? -1 : 1;
        return sort.dir === 'desc' ? -c : c;
      }
    }
    const c = knownOrder(a, b);
    return sort.key === 'rank' && sort.dir === 'desc' ? -c : c;
  };
}

const hasTool = (row: Row, tool?: string) => !tool || row.tools.split(' ').includes(tool);
const hasAny = (row: Row, anyOf?: string[]) => !anyOf || row.tools.split(' ').some((t) => anyOf.includes(t));

export class MemoryScanStore implements ScanStore {
  private readonly listRows = new Map<string, DomainList>();
  private readonly listDomains = new Map<string, ListDomain[]>();
  private readonly jobRows = new Map<string, Job>();
  private readonly jobDomainRows = new Map<string, { domain: string; rank: number }[]>();
  /** domain → its latest result and the scan that wrote it. */
  private readonly resultRows = new Map<string, StoredResult & { jobId: string; scannedAt: string }>();
  private readonly cache = new Map<string, unknown>();
  private readonly known = new Map<string, KnownDomain>();
  private hostRows = new Map<string, string[]>();
  private scorer: ((row: Row) => boolean) | null = null;

  async migrate() {}
  setScorer(scorer: ((row: Row) => boolean) | null) {
    this.scorer = scorer;
  }
  async rescore() {
    let changed = 0;
    if (this.scorer) for (const r of this.resultRows.values()) if (this.scorer(r.row)) changed++;
    return changed;
  }
  async knownDomains(countries: string[]) {
    return new Set([...this.known.keys()].filter((d) => countries.includes(tldOf(d))));
  }
  /** Each country's best ranked `depth` known domains (all known domains without a depth: null). */
  private topSet(depth?: number): Set<string> | null {
    if (!depth) return null;
    const perTld = new Map<string, number>();
    const out = new Set<string>();
    for (const k of [...this.known.values()].sort(knownOrder)) {
      const t = tldOf(k.domain);
      const n = (perTld.get(t) ?? 0) + 1;
      perTld.set(t, n);
      if (n <= depth) out.add(k.domain);
    }
    return out;
  }
  async report(countries?: string[], depth?: number) {
    const top = this.topSet(depth);
    const every = [...this.resultRows.values()].filter((r) => !top || top.has(r.row.domain));
    return reportOf(every.filter((r) => !countries?.length || countries.includes(tldOf(r.row.domain))).map((r) => ({ row: r.row, scannedAt: r.scannedAt })), every.map((r) => r.row));
  }
  async fullReport(countries?: string[], depth?: number) {
    return { data: await this.report(countries, depth), byCountry: await this.countryReport(depth) };
  }
  async rankCountries() {
    return 0; // topSet() ranks on the fly
  }
  async countryReport(depth?: number) {
    const top = this.topSet(depth);
    const by = new Map<string, CountryReportRow>();
    const get = (tld: string) => by.get(tld) ?? by.set(tld, { tld, known: 0, scanned: 0, found: 0, multilingual: 0, leads60: 0 }).get(tld)!;
    for (const k of this.known.values()) {
      if (top && !top.has(k.domain)) continue;
      const c = get(tldOf(k.domain));
      c.known++;
      if (k.lastScannedAt || this.resultRows.has(k.domain)) c.scanned++;
    }
    for (const r of this.resultRows.values()) {
      if (top && !top.has(r.row.domain)) continue;
      const c = get(tldOf(r.row.domain));
      c.found++;
      if (langsOf(r.row).length >= 2) c.multilingual++;
      if (Number(r.row.lead_score || 0) >= 60) c.leads60++;
    }
    return [...by.values()].sort((a, b) => b.known - a.known || a.tld.localeCompare(b.tld));
  }
  async agencies(options: { q?: string; countries?: string[]; tool?: string; offset: number; limit: number }) {
    const rows = [...this.resultRows.values()].map((r) => r.row)
      .filter((r) => (!options.countries?.length || options.countries.includes(tldOf(r.domain))) && (!options.tool || r.tools.split(' ').includes(options.tool)));
    const all = groupAgencies(rows, options.q);
    return { total: all.length, rows: all.slice(options.offset, options.offset + options.limit) };
  }

  async mergeDomains(source: string, domains: ListDomain[]) {
    const now = new Date().toISOString();
    for (const d of domains) {
      const k = this.known.get(d.domain) ?? {
        domain: d.domain, firstSeen: now, lastSeen: now, sources: [], tags: {}, lastScannedAt: null, lastScan: null, lastTools: null,
      };
      k.lastSeen = now;
      if (!k.sources.includes(source)) k.sources.push(source);
      const { tags, ...numbers } = d.info ?? {};
      for (const [key, v] of Object.entries(numbers)) if (v !== undefined && v !== null) (k as unknown as Record<string, unknown>)[key] = v;
      if (tags) k.tags = { ...k.tags, ...tags };
      this.known.set(d.domain, k);
    }
  }
  async knownDomain(domain: string) {
    const k = this.known.get(domain);
    return k && structuredClone(k);
  }
  async registryStats() {
    const bySource: Record<string, number> = {};
    const byCountry: Record<string, number> = {};
    let scanned = 0;
    for (const k of this.known.values()) {
      for (const s of k.sources) bySource[s] = (bySource[s] ?? 0) + 1;
      byCountry[tldOf(k.domain)] = (byCountry[tldOf(k.domain)] ?? 0) + 1;
      if (k.lastScannedAt) scanned++;
    }
    const foundByCountry: Record<string, number> = {};
    for (const r of this.resultRows.values()) foundByCountry[tldOf(r.row.domain)] = (foundByCountry[tldOf(r.row.domain)] ?? 0) + 1;
    let hosts = 0;
    for (const v of this.hostRows.values()) hosts += v.length;
    return { total: this.known.size, bySource, byCountry, foundByCountry, scanned, hosts, hostDomains: this.hostRows.size };
  }
  async markScanned(jobId: string, entries: { domain: string; tools: string[] }[]) {
    const now = new Date().toISOString();
    for (const e of entries) {
      const k = this.known.get(e.domain);
      if (k) Object.assign(k, { lastScannedAt: now, lastScan: jobId, lastTools: e.tools });
    }
  }
  async replaceHosts(batches: AsyncIterable<{ domain: string; sub: string }[]>) {
    const next = new Map<string, string[]>();
    let n = 0;
    for await (const batch of batches) {
      for (const h of batch) {
        const list = next.get(h.domain) ?? [];
        if (!list.includes(h.sub)) { list.push(h.sub); n++; }
        next.set(h.domain, list);
      }
    }
    this.hostRows = next;
    return n;
  }
  async hostsOf(domain: string) {
    return [...(this.hostRows.get(domain) ?? [])].sort();
  }
  async lists() {
    return [...this.listRows.values()].map((l) => structuredClone(l));
  }
  async list(id: string) {
    const l = this.listRows.get(id);
    return l && structuredClone(l);
  }
  async saveList(list: DomainList) {
    this.listRows.set(list.id, structuredClone(list));
  }
  async replaceDomains(listId: string, batches: AsyncIterable<ListDomain[]>) {
    const all: ListDomain[] = [];
    for await (const batch of batches) all.push(...batch);
    this.listDomains.set(listId, all);
    return all.length;
  }
  async dropStaging() {}
  async deleteList(id: string) {
    this.listRows.delete(id);
    this.listDomains.delete(id);
  }

  async jobs() {
    return [...this.jobRows.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((j) => structuredClone(j));
  }
  async job(id: string) {
    const j = this.jobRows.get(id);
    return j && structuredClone(j);
  }
  async saveJob(job: Job) {
    this.jobRows.set(job.id, structuredClone(job));
  }
  async markJobScanned(jobId: string, before: number | null) {
    const now = new Date().toISOString();
    let picked = 0;
    let repaired = 0;
    for (const [idx, d] of (this.jobDomainRows.get(jobId) ?? []).entries()) {
      if (before !== null && idx >= before) continue;
      picked++;
      const k = this.known.get(d.domain);
      if (k && !k.lastScannedAt) {
        Object.assign(k, { lastScannedAt: now, lastScan: jobId });
        repaired++;
      }
    }
    return { picked, repaired };
  }
  async deleteJob(id: string) {
    // The results stay: they are the domains' latest results now.
    this.jobRows.delete(id);
    this.jobDomainRows.delete(id);
  }
  async materialize(jobId: string, listId: string, pick: 'top' | 'random', limit: number | null, filter?: AllFilter) {
    if (listId === 'all' && filter?.perCountry) {
      // Each country's best ranked N (of the source and countries), then the unscanned/found filter.
      const perTld = new Map<string, number>();
      const cut = [...this.known.values()]
        .filter((k) => matchesFilter(k, { source: filter.source, unscanned: false, countries: filter.countries }, false))
        .sort(knownOrder)
        .map((k, i) => ({ k, rank: i + 1 }))
        .filter(({ k }) => { const t = tldOf(k.domain); const n = (perTld.get(t) ?? 0) + 1; perTld.set(t, n); return n <= filter.perCountry!; })
        .filter(({ k }) => matchesFilter(k, { ...filter, countries: undefined, source: null }, this.resultRows.has(k.domain)));
      this.jobDomainRows.set(jobId, cut.map(({ k, rank }) => ({ domain: k.domain, rank })));
      return cut.length;
    }
    let domains =
      listId === 'all'
        ? [...this.known.values()]
            .filter((k) => matchesFilter(k, filter, this.resultRows.has(k.domain)))
            .sort(knownOrder)
            .map((k, i) => ({ domain: k.domain, rank: i + 1 }))
        : [...(this.listDomains.get(listId) ?? [])];
    if (pick === 'random') {
      for (let i = domains.length - 1; i > 0; i--) {
        const k = Math.floor(Math.random() * (i + 1));
        [domains[i], domains[k]] = [domains[k], domains[i]];
      }
    } else domains.sort((a, b) => a.rank - b.rank);
    if (limit !== null) domains = domains.slice(0, limit);
    this.jobDomainRows.set(jobId, domains.map((d) => ({ domain: d.domain, rank: d.rank })));
    return domains.length;
  }
  async jobDomains(jobId: string, fromIdx: number, count: number) {
    return (this.jobDomainRows.get(jobId) ?? []).slice(fromIdx, fromIdx + count).map((d, i) => ({ idx: fromIdx + i, ...d }));
  }

  async putResult(jobId: string, result: StoredResult, options: { sameJobOnly?: boolean } = {}) {
    const old = this.resultRows.get(result.row.domain);
    if (options.sameJobOnly && old?.jobId !== jobId) return;
    const scannedAt = options.sameJobOnly && old ? old.scannedAt : new Date().toISOString();
    const stored = structuredClone(result);
    this.scorer?.(stored.row);
    this.resultRows.set(result.row.domain, { ...stored, jobId, scannedAt });
  }
  async clearResult(domain: string) {
    this.resultRows.delete(domain);
  }
  async latestResult(domain: string) {
    const r = this.resultRows.get(domain);
    return r && { rank: r.rank, row: structuredClone(r.row), enriched: r.enriched, jobId: r.jobId };
  }
  async domains(query: DomainQuery) {
    const q = query.q?.trim().toLowerCase();
    const rows = [...this.known.values()]
      .map((k): DomainRow => {
        const r = this.resultRows.get(k.domain);
        return { ...structuredClone(k), result: r ? structuredClone(r.row) : null, resultJob: r?.jobId ?? null };
      })
      .filter((d) => {
        if (q && !(d.domain.includes(q) || (!query.domainOnly && (JSON.stringify(d.tags).toLowerCase().includes(q) || (d.result?.company ?? '').toLowerCase().includes(q))))) return false;
        if (query.source && !(query.source === 'upload' ? d.sources.some((s) => s.startsWith('upload-')) : d.sources.includes(query.source))) return false;
        if (query.tool && !(d.result && hasTool(d.result, query.tool))) return false;
        if (query.anyOf && !(d.result && hasAny(d.result, query.anyOf))) return false;
        if ((query.lang?.length || query.minLangs) && !(d.result && langOk(d.result, { lang: query.lang, minLangs: query.minLangs }))) return false;
        if (query.countries?.length && !query.countries.includes(tldOf(d.domain))) return false;
        return true;
      });
    // The status filter last: the counts per status take every other filter into account.
    const status = (d: DomainRow) => ({ found: !!d.result, nothing: !d.result && !!d.lastScannedAt, yes: !!d.lastScannedAt || !!d.result, no: !d.lastScannedAt && !d.result });
    const statusCounts: StatusCounts = { all: rows.length, found: 0, nothing: 0, yes: 0, no: 0 };
    for (const d of rows) for (const [k, v] of Object.entries(status(d))) if (v) statusCounts[k as keyof StatusCounts]++;
    const shown = query.scanned ? rows.filter((d) => status(d)[query.scanned!]) : rows;
    shown.sort(compareDomains(query.sort));
    return { total: shown.length, rows: shown.slice(query.offset, query.offset + query.limit), statusCounts };
  }
  private sorted(jobId: string | null, tool?: string, anyOf?: string[], langs?: LangFilter) {
    return [...this.resultRows.values()]
      .filter((r) => (jobId === null || r.jobId === jobId) && hasTool(r.row, tool) && hasAny(r.row, anyOf) && langOk(r.row, langs))
      .map(({ rank, row, enriched }) => ({ rank: jobId === null ? this.listRank(row.domain) : rank, row, enriched }))
      .sort((a, b) => a.rank - b.rank || a.row.domain.localeCompare(b.row.domain));
  }
  /** A domain's place in the list of known domains (the same numbers as Postgres' RESULTS_ALL). */
  private listRank(domain: string) {
    const k = this.known.get(domain);
    return k?.tranco_rank ?? (k?.cc_rank !== undefined ? 1e9 + k.cc_rank : 1e10);
  }
  async summary() {
    const rows = [...this.resultRows.values()];
    return {
      found: rows.length,
      companies: rows.filter((r) => r.row.company || r.row.uid).length,
      scanned: [...this.known.values()].filter((k) => k.lastScannedAt).length
        + rows.filter((r) => !this.known.get(r.row.domain)?.lastScannedAt).length,
    };
  }
  async results(jobId: string | null, options: { tool?: string; anyOf?: string[]; offset: number; limit: number; sort?: Sort } & LangFilter) {
    const rows = this.sorted(jobId, options.tool, options.anyOf, options);
    if (options.sort && options.sort.key !== 'rank') rows.sort(compareRows(options.sort));
    else if (options.sort?.dir === 'desc') rows.reverse();
    return rows.slice(options.offset, options.offset + options.limit).map((r) => structuredClone(r));
  }
  async resultCount(jobId: string | null, tool?: string, anyOf?: string[], langs?: LangFilter) {
    return this.sorted(jobId, tool, anyOf, langs).length;
  }
  async languageCounts(jobId?: string) {
    const counts: Record<string, number> = {};
    for (const r of this.resultRows.values()) {
      if (jobId && r.jobId !== jobId) continue;
      for (const l of langsOf(r.row)) counts[l] = (counts[l] ?? 0) + 1;
    }
    return counts;
  }
  async toolCounts(jobId: string | null, anyOf?: string[]) {
    const counts: Record<string, number> = {};
    for (const r of this.sorted(jobId, undefined, anyOf)) for (const t of r.row.tools.split(' ').filter(Boolean)) counts[t] = (counts[t] ?? 0) + 1;
    return counts;
  }
  async unenriched(jobId: string, limit: number) {
    return this.sorted(jobId).filter((r) => !r.enriched).slice(0, limit).map((r) => structuredClone(r));
  }

  async cacheGet(key: string) {
    return this.cache.get(key);
  }
  async cachePut(key: string, value: unknown) {
    this.cache.set(key, value);
  }
  async close() {}
}

/**
 * Every domain's latest result as one table with the columns of scan_results, `rank` being the
 * domain's place in the list of known domains (Tranco rank, then Common Crawl rank), so the same
 * filters and orders work on the scan as a whole.
 */
const RESULTS_ALL = `(SELECT r.domain, r.job_id, r.tools, r.row, r.enriched,
    CASE WHEN d.tranco_rank IS NOT NULL THEN d.tranco_rank::bigint WHEN d.cc_rank IS NOT NULL THEN 1000000000 + d.cc_rank::bigint ELSE 10000000000 END AS rank
  FROM scan_results r LEFT JOIN scan_domains d ON d.domain = r.domain) AS scan_results`;

/** The permanent list's order: Tranco rank, then Common Crawl rank, then the name. */
const KNOWN_ORDER = '(tranco_rank IS NULL), tranco_rank, (cc_rank IS NULL), cc_rank, domain';
/** The top-level domain of a domain column (the country, see countries.ts). */
const TLD_SQL = (col: string) => `substring(${col} from '[^.]+$')`;
/** agencyKey() in SQL: the agency's domain, else its name in lower case. */
const AGENCY_KEY_SQL = `trim(COALESCE(NULLIF(row->>'agency_url', ''), lower(COALESCE(row->>'agency', ''))))`;
const SCORE_SQL = `COALESCE(NULLIF(row->>'lead_score', '')::int, 0)`;

/**
 * The filters of a scan's results: $2 tool, $3 any of these tools, $4 any of these languages,
 * $5 at least this many languages, $6 the domain is LIKE this.
 */
const RESULT_FILTER = `($2::text IS NULL OR $2 = ANY(tools)) AND ($3::text[] IS NULL OR tools && $3::text[])
  AND ($4::text[] IS NULL OR string_to_array(row->>'languages', ' ') && $4::text[]) AND ($5::int IS NULL OR ${LANG_COUNT_SQL('')} >= $5)
  AND ($6::text IS NULL OR domain LIKE $6) AND ($7::text IS NULL OR ${AGENCY_KEY_SQL} = $7) AND ($8::int IS NULL OR ${SCORE_SQL} >= $8)
  AND ($9::text[] IS NULL OR ${TLD_SQL('domain')} = ANY($9))`;
/** The parameters $2 … $9 of RESULT_FILTER. */
const filterParams = (tool: string | undefined, anyOf: string[] | undefined, f: LangFilter) =>
  [tool ?? null, anyOf ?? null, f.lang?.length ? f.lang : null, f.minLangs ?? null, likeOf(f.q), f.agency ?? null, f.minScore ?? null, f.countries?.length ? f.countries : null];

/** A scan_domains row (pg) → KnownDomain. */
function knownFromRow(r: Record<string, any>): KnownDomain {
  const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));
  return {
    domain: r.domain, firstSeen: new Date(r.first_seen).toISOString(), lastSeen: new Date(r.last_seen).toISOString(), sources: r.sources,
    tranco_rank: num(r.tranco_rank), cc_rank: num(r.cc_rank), cc_hc: num(r.cc_hc), cc_pr_rank: num(r.cc_pr_rank), cc_pr: num(r.cc_pr),
    cc_hosts: num(r.cc_hosts), tags: r.tags ?? {}, lastScannedAt: r.last_scanned_at ? new Date(r.last_scanned_at).toISOString() : null,
    lastScan: r.last_scan, lastTools: r.last_tools,
  } as KnownDomain;
}

/** ORDER BY for the Domains view (fixed expressions per key; rows without a value last; ties in list order). */
function domainOrderBy(sort: DomainSort): string {
  const list = 'd.tranco_rank IS NULL, d.tranco_rank, d.cc_rank IS NULL, d.cc_rank, d.domain';
  const dir = sort.dir === 'desc' ? 'DESC' : 'ASC';
  const expr: Record<Exclude<DomainSortKey, 'rank'>, string> = {
    domain: 'd.domain',
    hosts: 'd.cc_hosts',
    scanned: 'd.last_scanned_at',
    tools: 'cardinality(r.tools)',
    company: "NULLIF(lower(r.row->>'company'), '')",
    size: SORTS.size.sql.replace(/row->>/g, 'r.row->>'),
    languages: `NULLIF(${LANG_COUNT_SQL('r.')}, 0)`,
    lead: SORTS.lead.sql.replace(/row->>/g, 'r.row->>'),
  };
  if (sort.key === 'rank') {
    return sort.dir === 'desc' ? 'd.tranco_rank IS NULL DESC, d.tranco_rank DESC, d.cc_rank IS NULL DESC, d.cc_rank DESC, d.domain DESC' : list;
  }
  return `${expr[sort.key]} ${dir} NULLS LAST, ${list}`;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS scan_lists (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS scan_list_domains (
  list_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  domain TEXT NOT NULL,
  PRIMARY KEY (list_id, domain)
);
CREATE INDEX IF NOT EXISTS scan_list_domains_rank ON scan_list_domains (list_id, rank);
CREATE TABLE IF NOT EXISTS scan_jobs (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  data JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS scan_job_domains (
  job_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  domain TEXT NOT NULL,
  rank INTEGER NOT NULL,
  PRIMARY KEY (job_id, idx)
);
CREATE TABLE IF NOT EXISTS scan_results (
  domain TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rank INTEGER NOT NULL,
  tools TEXT[] NOT NULL,
  enriched BOOLEAN NOT NULL DEFAULT false,
  row JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS scan_domains (
  domain TEXT PRIMARY KEY,
  first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  sources TEXT[] NOT NULL DEFAULT '{}',
  tranco_rank INTEGER,
  cc_rank INTEGER,
  cc_hc REAL,
  cc_pr_rank INTEGER,
  cc_pr DOUBLE PRECISION,
  cc_hosts INTEGER,
  tags JSONB NOT NULL DEFAULT '{}',
  last_scanned_at TIMESTAMPTZ,
  last_scan TEXT,
  last_tools TEXT[]
);
CREATE INDEX IF NOT EXISTS scan_domains_order ON scan_domains ((tranco_rank IS NULL), tranco_rank, (cc_rank IS NULL), cc_rank, domain);
CREATE INDEX IF NOT EXISTS scan_domains_sources ON scan_domains USING GIN (sources);
-- The place within the country (see rankCountries): the Reports' "each country's top N".
ALTER TABLE scan_domains ADD COLUMN IF NOT EXISTS country_rank INTEGER;
CREATE INDEX IF NOT EXISTS scan_domains_country_rank ON scan_domains (country_rank);
CREATE TABLE IF NOT EXISTS scan_hosts (
  domain TEXT NOT NULL,
  sub TEXT NOT NULL,
  PRIMARY KEY (domain, sub)
);
CREATE TABLE IF NOT EXISTS scan_cache (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

/** Postgres could not grow a parallel worker's shared memory (SQLSTATE 53100, disk_full, on /dev/shm). */
export function isSharedMemoryFull(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return e?.code === '53100' && /shared memory/i.test(e.message ?? '');
}

export class PostgresScanStore implements ScanStore {
  private readonly pool: pg.Pool;
  private scorer: ((row: Row) => boolean) | null = null;

  setScorer(scorer: ((row: Row) => boolean) | null) {
    this.scorer = scorer;
  }
  async rescore() {
    if (!this.scorer) return 0;
    let changed = 0;
    // Keyset pages of 1000: memory stays small whatever the number of results.
    for (let after = ''; ; ) {
      const { rows } = await this.pool.query<{ domain: string; row: Row }>('SELECT domain, row FROM scan_results WHERE domain > $1 ORDER BY domain LIMIT 1000', [after]);
      if (!rows.length) break;
      const updates = rows.map((r) => ({ domain: r.domain, before: JSON.stringify(r.row), row: r.row })).filter((r) => this.scorer!(r.row));
      if (updates.length) {
        // Only rows nobody changed meanwhile (a run may store a new result for the domain right now).
        const res = await this.pool.query(
          `UPDATE scan_results r SET row = u.row FROM unnest($1::text[], $2::jsonb[], $3::jsonb[]) AS u(domain, row, before)
           WHERE r.domain = u.domain AND r.row = u.before`,
          [updates.map((u) => u.domain), updates.map((u) => JSON.stringify(u.row)), updates.map((u) => u.before)],
        );
        changed += res.rowCount ?? 0;
      }
      after = rows[rows.length - 1].domain;
    }
    return changed;
  }
  /**
   * Runs `fn` with a query function and a scope: with `depth`, only each country's best ranked
   * `depth` known domains (by `country_rank`, which rankCountries() keeps up to date).
   */
  private async withDepth<T>(depth: number | undefined, fn: (run: <R extends pg.QueryResultRow>(sql: string, params?: unknown[]) => Promise<R[]>, scope: (col: string) => string) => Promise<T>): Promise<T> {
    const run = <R extends pg.QueryResultRow>(sql: string, params?: unknown[]) => this.reportQuery<R>(sql, params);
    if (!depth) return fn(run, () => '');
    // A literal whole number (clamped), so every query keeps its own parameters.
    const n = Math.max(1, Math.min(1_000_000, Math.floor(depth)));
    return fn(run, (col) => ` AND ${col} IN (SELECT domain FROM scan_domains WHERE country_rank <= ${n})`);
  }
  /**
   * A report query. Postgres runs the big ones with parallel workers, which share memory through
   * /dev/shm; in Railway's container that is small, and a worker that can't grow its segment fails
   * the query ("could not resize shared memory segment … No space left on device", 18 Nov 2026 at
   * depth 5,000). Then the query runs again without parallel workers: slower, but it answers.
   */
  private async reportQuery<R extends pg.QueryResultRow>(sql: string, params?: unknown[]): Promise<R[]> {
    try {
      return (await this.pool.query<R>(sql, params)).rows;
    } catch (err) {
      if (!isSharedMemoryFull(err)) throw err;
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL max_parallel_workers_per_gather = 0');
        const rows = (await client.query<R>(sql, params)).rows;
        await client.query('COMMIT');
        return rows;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    }
  }
  async rankCountries() {
    // Each domain's place within its country, in the list's order (Tranco, Common Crawl, name).
    // Only changed rows are written; after an import that's mostly the new ones and what moved.
    const res = await this.pool.query(
      `UPDATE scan_domains d SET country_rank = r.cpos
       FROM (SELECT domain, row_number() OVER (PARTITION BY ${TLD_SQL('domain')} ORDER BY ${KNOWN_ORDER}) AS cpos FROM scan_domains) r
       WHERE d.domain = r.domain AND d.country_rank IS DISTINCT FROM r.cpos`,
    );
    return res.rowCount ?? 0;
  }
  async report(countries?: string[], depth?: number) {
    return this.withDepth(depth, (run, scope) => this.reportOn(run, scope, countries));
  }
  async countryReport(depth?: number) {
    return this.withDepth(depth, (run, scope) => this.countryReportOn(run, scope));
  }
  async fullReport(countries?: string[], depth?: number) {
    return this.withDepth(depth, async (run, scope) => ({ data: await this.reportOn(run, scope, countries), byCountry: await this.countryReportOn(run, scope) }));
  }
  private async reportOn(run: <R extends pg.QueryResultRow>(sql: string, params?: unknown[]) => Promise<R[]>, scope: (col: string) => string, countries?: string[]): Promise<ReportData> {
    const where = `($1::text[] IS NULL OR ${TLD_SQL('domain')} = ANY($1))${scope('domain')}`;
    const every = `TRUE${scope('domain')}`;
    const p = [countries?.length ? countries : null];
    const q = <T extends pg.QueryResultRow>(sql: string) => run<T>(sql, p);
    const LANGS = `unnest(string_to_array(NULLIF(row->>'languages', ''), ' '))`;
    const [found, tools, bands, counts, langs, days, agencies, byCountry, langCountry, langTool] = await Promise.all([
      q<{ n: string }>(`SELECT count(*) AS n FROM scan_results WHERE ${where}`),
      q<{ t: string; n: string }>(`SELECT t, count(*) AS n FROM scan_results, unnest(tools) AS t WHERE ${where} GROUP BY t`),
      q<{ b: number; n: string }>(`SELECT LEAST(9, ${SCORE_SQL} / 10) AS b, count(*) AS n FROM scan_results WHERE ${where} GROUP BY 1`),
      q<{ c: number; n: string }>(`SELECT LEAST(4, ${LANG_COUNT_SQL('')}) AS c, count(*) AS n FROM scan_results WHERE ${where} GROUP BY 1`),
      q<{ l: string; n: string }>(`SELECT l, count(*) AS n FROM scan_results, ${LANGS} AS l WHERE ${where} GROUP BY l ORDER BY 2 DESC, 1 LIMIT 15`),
      q<{ d: string; n: string }>(`SELECT to_char(scanned_at AT TIME ZONE 'Europe/Zurich', 'YYYY-MM-DD') AS d, count(*) AS n FROM scan_results
         WHERE ${where} AND scanned_at > now() - interval '60 days' GROUP BY 1 ORDER BY 1`),
      q<{ n: string }>(`SELECT count(DISTINCT ${AGENCY_KEY_SQL}) AS n FROM scan_results WHERE ${where} AND COALESCE(row->>'agency', '') <> ''`),
      // Every country, whatever the filter: the CMS-by-country chart compares them.
      run<{ c: string; t: string; n: string }>(`SELECT ${TLD_SQL('domain')} AS c, t, count(*) AS n FROM scan_results, unnest(tools) AS t WHERE ${every} GROUP BY 1, 2`),
      run<{ c: string; l: string; n: string }>(`SELECT ${TLD_SQL('domain')} AS c, l, count(*) AS n FROM scan_results, ${LANGS} AS l WHERE ${every} GROUP BY 1, 2`),
      q<{ t: string; l: string; n: string }>(`SELECT t, l, count(*) AS n FROM scan_results, unnest(tools) AS t, ${LANGS} AS l WHERE ${where} GROUP BY 1, 2`),
    ]);
    const langsByCountry: Record<string, Record<string, number>> = {};
    for (const r of langCountry) (langsByCountry[r.c] ??= {})[r.l] = Number(r.n);
    const langsByTool: Record<string, Record<string, number>> = {};
    for (const r of langTool) (langsByTool[r.t] ??= {})[r.l] = Number(r.n);
    const toolsByCountry: Record<string, Record<string, number>> = {};
    for (const r of byCountry) (toolsByCountry[r.c] ??= {})[r.t] = Number(r.n);
    const leadBands = Array(10).fill(0);
    for (const r of bands) leadBands[Number(r.b)] = Number(r.n);
    const langCounts = Array(5).fill(0);
    for (const r of counts) langCounts[Number(r.c)] = Number(r.n);
    return {
      found: Number(found[0]?.n ?? 0),
      tools: Object.fromEntries(tools.map((r) => [r.t, Number(r.n)])),
      leadBands, langCounts,
      languages: langs.map((r) => ({ lang: r.l, n: Number(r.n) })),
      perDay: days.map((r) => ({ day: r.d, n: Number(r.n) })),
      agencies: Number(agencies[0]?.n ?? 0),
      toolsByCountry,
      langsByCountry,
      langsByTool,
    };
  }
  private async countryReportOn(run: <R extends pg.QueryResultRow>(sql: string, params?: unknown[]) => Promise<R[]>, scope: (col: string) => string) {
    const [known, found] = await Promise.all([
      run<{ t: string; known: string; scanned: string }>(
        `SELECT ${TLD_SQL('d.domain')} AS t, count(*) AS known,
                count(*) FILTER (WHERE d.last_scanned_at IS NOT NULL OR EXISTS (SELECT 1 FROM scan_results r WHERE r.domain = d.domain)) AS scanned
         FROM scan_domains d WHERE TRUE${scope('d.domain')} GROUP BY 1`,
      ),
      run<{ t: string; found: string; multi: string; leads: string }>(
        `SELECT ${TLD_SQL('domain')} AS t, count(*) AS found, count(*) FILTER (WHERE ${LANG_COUNT_SQL('')} >= 2) AS multi,
                count(*) FILTER (WHERE ${SCORE_SQL} >= 60) AS leads
         FROM scan_results WHERE TRUE${scope('domain')} GROUP BY 1`,
      ),
    ]);
    const by = new Map<string, CountryReportRow>();
    const get = (tld: string) => by.get(tld) ?? by.set(tld, { tld, known: 0, scanned: 0, found: 0, multilingual: 0, leads60: 0 }).get(tld)!;
    for (const r of known) Object.assign(get(r.t), { known: Number(r.known), scanned: Number(r.scanned) });
    for (const r of found) Object.assign(get(r.t), { found: Number(r.found), multilingual: Number(r.multi), leads60: Number(r.leads) });
    return [...by.values()].sort((a, b) => b.known - a.known || a.tld.localeCompare(b.tld));
  }
  async knownDomains(countries: string[]) {
    const { rows } = await this.pool.query<{ domain: string }>(`SELECT domain FROM scan_domains WHERE ${TLD_SQL('domain')} = ANY($1)`, [countries]);
    return new Set(rows.map((r) => r.domain));
  }
  async agencies(options: { q?: string; countries?: string[]; tool?: string; offset: number; limit: number }) {
    const like = likeOf(options.q?.trim().toLowerCase());
    // Only literal top-level domains and tool ids from the fixed lists reach this SQL (checked in index.ts, and here).
    const tlds = (options.countries ?? []).filter((t) => /^[a-z]{2}$/.test(t));
    const tool = options.tool && /^[a-z0-9-]{1,60}$/.test(options.tool) ? options.tool : '';
    const base = `SELECT ${AGENCY_KEY_SQL} AS key, row, tools, ${SCORE_SQL} AS score FROM scan_results WHERE COALESCE(row->>'agency', '') <> ''${tlds.length ? ` AND ${TLD_SQL('domain')} IN (${tlds.map((t) => `'${t}'`).join(', ')})` : ''}${tool ? ` AND '${tool}' = ANY(tools)` : ''}`;
    const match = `($1::text IS NULL OR key LIKE $1 OR lower(row->>'agency') LIKE $1)`;
    const [{ rows }, count] = await Promise.all([
      this.pool.query<{ key: string; name: string; url: string; sites: string; multilingual: string; top: number; avg: string; examples: string[] }>(
        `WITH a AS (${base})
         SELECT key, mode() WITHIN GROUP (ORDER BY row->>'agency') AS name, max(row->>'agency_url') AS url, count(*) AS sites,
                count(*) FILTER (WHERE ${LANG_COUNT_SQL('')} >= 2) AS multilingual, max(score) AS top, round(avg(score)) AS avg,
                (array_agg(row->>'domain' ORDER BY score DESC, row->>'domain'))[1:5] AS examples
         FROM a WHERE ${match} GROUP BY key ORDER BY count(*) DESC, max(score) DESC, key OFFSET $2 LIMIT $3`,
        [like, options.offset, options.limit],
      ),
      this.pool.query<{ n: string }>(`WITH a AS (${base}) SELECT count(DISTINCT key) AS n FROM a WHERE ${match}`, [like]),
    ]);
    const keys = rows.map((r) => r.key);
    const tools = keys.length
      ? (await this.pool.query<{ key: string; t: string; n: string }>(
          `WITH a AS (${base}) SELECT key, t, count(*) AS n FROM a, unnest(tools) AS t WHERE key = ANY($1) GROUP BY key, t`,
          [keys],
        )).rows
      : [];
    return {
      total: Number(count.rows[0]?.n ?? 0),
      rows: rows.map((r): AgencyRow => ({
        key: r.key, name: r.name, url: r.url ?? '', sites: Number(r.sites), multilingual: Number(r.multilingual),
        topScore: Number(r.top), avgScore: Number(r.avg), examples: r.examples,
        tools: Object.fromEntries(tools.filter((t) => t.key === r.key && !CONTEXT_TOOLS.has(t.t)).map((t) => [t.t, Number(t.n)])),
      })),
    };
  }

  constructor(databaseUrl: string) {
    this.pool = new pg.Pool({ connectionString: databaseUrl, max: 4 });
    // See src/store/postgres.ts: a dropped connection must not end the process.
    this.pool.on('error', () => undefined);
  }

  async migrate() {
    await this.pool.query(SCHEMA);
    await this.onePerDomain();
    await this.pool.query('CREATE INDEX IF NOT EXISTS scan_results_rank ON scan_results (job_id, rank)');
    // Once, when the permanent list is new: fill it from the lists already downloaded or uploaded
    // (their numbers beyond the rank come with the next import).
    const { rows } = await this.pool.query<{ empty: boolean }>('SELECT NOT EXISTS (SELECT 1 FROM scan_domains) AS empty');
    if (rows[0]?.empty) {
      await this.pool.query(
        `INSERT INTO scan_domains (domain, sources, tranco_rank, cc_rank)
         SELECT domain, array_agg(DISTINCT list_id ORDER BY list_id),
                min(rank) FILTER (WHERE list_id = 'tranco'), min(rank) FILTER (WHERE list_id = 'commoncrawl')
         FROM scan_list_domains WHERE list_id NOT LIKE '%~loading' GROUP BY domain
         ON CONFLICT (domain) DO NOTHING`,
      );
    }
  }

  /**
   * Until 12 November 2026 every scan kept its own results (key job + domain). Now a domain has
   * one result, its latest: keep the one from the newest scan that covered the domain, and none
   * when that scan found nothing there. Runs once; the key tells.
   */
  private async onePerDomain() {
    const { rows } = await this.pool.query<{ n: number }>(
      `SELECT array_length(i.indkey::int2[], 1) AS n FROM pg_index i
       WHERE i.indrelid = 'scan_results'::regclass AND i.indisprimary`,
    );
    if (Number(rows[0]?.n ?? 1) === 1) return;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE scan_results ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ');
      // When the scan ran (its start; results of deleted scans count as oldest).
      await client.query(
        `UPDATE scan_results r SET scanned_at = COALESCE((j.data->>'startedAt')::timestamptz, j.created_at)
         FROM scan_jobs j WHERE j.id = r.job_id`,
      );
      await client.query("UPDATE scan_results SET scanned_at = '1970-01-01' WHERE scanned_at IS NULL");
      // The newest per domain.
      await client.query(
        `DELETE FROM scan_results r USING scan_results n
         WHERE n.domain = r.domain AND (n.scanned_at, n.job_id) > (r.scanned_at, r.job_id)`,
      );
      // A later scan found nothing on the domain: that's its latest result.
      await client.query(
        `DELETE FROM scan_results r USING scan_domains d, scan_jobs j
         WHERE d.domain = r.domain AND d.last_scan IS NOT NULL AND d.last_scan <> r.job_id AND j.id = d.last_scan
           AND COALESCE((j.data->>'startedAt')::timestamptz, j.created_at) > r.scanned_at
           AND COALESCE(cardinality(d.last_tools), 0) = 0`,
      );
      // Domains scanned before the permanent list recorded scans: their date, scan and tools from the result.
      await client.query(
        `UPDATE scan_domains d SET last_scanned_at = r.scanned_at, last_scan = r.job_id, last_tools = r.tools
         FROM scan_results r WHERE r.domain = d.domain AND r.scanned_at > '1970-01-02' AND (d.last_scanned_at IS NULL OR d.last_scanned_at < r.scanned_at)`,
      );
      await client.query('ALTER TABLE scan_results ALTER COLUMN scanned_at SET DEFAULT now(), ALTER COLUMN scanned_at SET NOT NULL');
      await client.query('ALTER TABLE scan_results DROP CONSTRAINT scan_results_pkey');
      await client.query('ALTER TABLE scan_results ADD PRIMARY KEY (domain)');
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async lists() {
    const { rows } = await this.pool.query<{ data: DomainList }>('SELECT data FROM scan_lists ORDER BY id');
    return rows.map((r) => r.data);
  }
  async list(id: string) {
    const { rows } = await this.pool.query<{ data: DomainList }>('SELECT data FROM scan_lists WHERE id = $1', [id]);
    return rows[0]?.data;
  }
  async saveList(list: DomainList) {
    await this.pool.query('INSERT INTO scan_lists (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = $2', [list.id, list]);
  }
  async replaceDomains(listId: string, batches: AsyncIterable<ListDomain[]>) {
    // Loaded into a staging list id first, then swapped in one transaction: a failed
    // download leaves the old list intact.
    const staging = `${listId}~loading`;
    await this.pool.query('DELETE FROM scan_list_domains WHERE list_id = $1', [staging]);
    let count = 0;
    for await (const batch of batches) {
      if (!batch.length) continue;
      await this.pool.query(
        `INSERT INTO scan_list_domains (list_id, rank, domain)
         SELECT $1, r, d FROM unnest($2::int[], $3::text[]) AS t(r, d) ON CONFLICT DO NOTHING`,
        [staging, batch.map((b) => b.rank), batch.map((b) => b.domain)],
      );
      count += batch.length;
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM scan_list_domains WHERE list_id = $1', [listId]);
      await client.query('UPDATE scan_list_domains SET list_id = $1 WHERE list_id = $2', [listId, staging]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    const { rows } = await this.pool.query<{ n: string }>('SELECT count(*) AS n FROM scan_list_domains WHERE list_id = $1', [listId]);
    return Number(rows[0]?.n ?? count);
  }
  async dropStaging() {
    await this.pool.query("DELETE FROM scan_list_domains WHERE list_id LIKE '%~loading'");
    await this.pool.query('DROP TABLE IF EXISTS scan_hosts_loading');
  }
  async deleteList(id: string) {
    await this.pool.query('DELETE FROM scan_list_domains WHERE list_id = $1', [id]);
    await this.pool.query('DELETE FROM scan_lists WHERE id = $1', [id]);
  }

  async mergeDomains(source: string, domains: ListDomain[]) {
    if (!domains.length) return;
    const col = <K extends keyof DomainInfo>(k: K) => domains.map((d) => d.info?.[k] ?? null);
    // New domains are added; known ones get the source, the newest numbers (an import that
    // doesn't know a number keeps the old one) and their tags merged. Nothing is removed.
    await this.pool.query(
      `INSERT INTO scan_domains AS s (domain, sources, tranco_rank, cc_rank, cc_hc, cc_pr_rank, cc_pr, cc_hosts, tags)
       SELECT d, ARRAY[$1::text], tr, cr, ch, cpr, cp, hs, COALESCE(tg, '{}'::jsonb)
       FROM unnest($2::text[], $3::int[], $4::int[], $5::real[], $6::int[], $7::float8[], $8::int[], $9::jsonb[])
         AS t(d, tr, cr, ch, cpr, cp, hs, tg)
       ON CONFLICT (domain) DO UPDATE SET
         last_seen = now(),
         sources = CASE WHEN $1 = ANY(s.sources) THEN s.sources ELSE s.sources || $1::text END,
         tranco_rank = COALESCE(EXCLUDED.tranco_rank, s.tranco_rank),
         cc_rank = COALESCE(EXCLUDED.cc_rank, s.cc_rank),
         cc_hc = COALESCE(EXCLUDED.cc_hc, s.cc_hc),
         cc_pr_rank = COALESCE(EXCLUDED.cc_pr_rank, s.cc_pr_rank),
         cc_pr = COALESCE(EXCLUDED.cc_pr, s.cc_pr),
         cc_hosts = COALESCE(EXCLUDED.cc_hosts, s.cc_hosts),
         tags = s.tags || EXCLUDED.tags`,
      [
        source, domains.map((d) => d.domain), col('tranco_rank'), col('cc_rank'), col('cc_hc'), col('cc_pr_rank'), col('cc_pr'), col('cc_hosts'),
        domains.map((d) => (d.info?.tags && Object.keys(d.info.tags).length ? JSON.stringify(d.info.tags) : null)),
      ],
    );
  }
  async knownDomain(domain: string) {
    const { rows } = await this.pool.query(
      `SELECT domain, first_seen, last_seen, sources, tranco_rank, cc_rank, cc_hc, cc_pr_rank, cc_pr, cc_hosts, tags, last_scanned_at, last_scan, last_tools
       FROM scan_domains WHERE domain = $1`,
      [domain],
    );
    return rows[0] ? knownFromRow(rows[0]) : undefined;
  }
  async registryStats() {
    const [total, bySource, hosts, byCountry, found] = await Promise.all([
      this.pool.query<{ n: string; scanned: string }>('SELECT count(*) AS n, count(last_scanned_at) AS scanned FROM scan_domains'),
      this.pool.query<{ s: string; n: string }>('SELECT s, count(*) AS n FROM scan_domains, unnest(sources) AS s GROUP BY s'),
      this.pool.query<{ n: string; d: string }>('SELECT count(*) AS n, count(DISTINCT domain) AS d FROM scan_hosts'),
      this.pool.query<{ t: string; n: string }>(`SELECT ${TLD_SQL('domain')} AS t, count(*) AS n FROM scan_domains GROUP BY 1`),
      this.pool.query<{ t: string; n: string }>(`SELECT ${TLD_SQL('domain')} AS t, count(*) AS n FROM scan_results GROUP BY 1`),
    ]);
    return {
      total: Number(total.rows[0]?.n ?? 0),
      scanned: Number(total.rows[0]?.scanned ?? 0),
      bySource: Object.fromEntries(bySource.rows.map((r) => [r.s, Number(r.n)])),
      byCountry: Object.fromEntries(byCountry.rows.map((r) => [r.t, Number(r.n)])),
      foundByCountry: Object.fromEntries(found.rows.map((r) => [r.t, Number(r.n)])),
      hosts: Number(hosts.rows[0]?.n ?? 0),
      hostDomains: Number(hosts.rows[0]?.d ?? 0),
    };
  }
  async markScanned(jobId: string, entries: { domain: string; tools: string[] }[]) {
    if (!entries.length) return;
    await this.pool.query(
      `UPDATE scan_domains AS s SET last_scanned_at = now(), last_scan = $1, last_tools = COALESCE(string_to_array(NULLIF(t.tools, ''), ' '), '{}')
       FROM unnest($2::text[], $3::text[]) AS t(d, tools) WHERE s.domain = t.d`,
      [jobId, entries.map((e) => e.domain), entries.map((e) => e.tools.join(' '))],
    );
  }
  async markJobScanned(jobId: string, before: number | null) {
    const { rows } = await this.pool.query<{ picked: string; repaired: string }>(
      `WITH j AS (SELECT domain FROM scan_job_domains WHERE job_id = $1 AND ($2::int IS NULL OR idx < $2)),
            upd AS (UPDATE scan_domains d SET last_scanned_at = now(), last_scan = $1
                    FROM j WHERE d.domain = j.domain AND d.last_scanned_at IS NULL RETURNING 1)
       SELECT (SELECT count(*) FROM j) AS picked, (SELECT count(*) FROM upd) AS repaired`,
      [jobId, before],
    );
    return { picked: Number(rows[0]?.picked ?? 0), repaired: Number(rows[0]?.repaired ?? 0) };
  }
  async replaceHosts(batches: AsyncIterable<{ domain: string; sub: string }[]>) {
    // Same staging approach as the lists: a failed download keeps the old hosts.
    await this.pool.query('CREATE TABLE IF NOT EXISTS scan_hosts_loading (LIKE scan_hosts INCLUDING ALL)');
    await this.pool.query('TRUNCATE scan_hosts_loading');
    for await (const batch of batches) {
      if (!batch.length) continue;
      await this.pool.query(
        'INSERT INTO scan_hosts_loading (domain, sub) SELECT d, s FROM unnest($1::text[], $2::text[]) AS t(d, s) ON CONFLICT DO NOTHING',
        [batch.map((b) => b.domain), batch.map((b) => b.sub)],
      );
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('TRUNCATE scan_hosts');
      await client.query('INSERT INTO scan_hosts SELECT * FROM scan_hosts_loading');
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    await this.pool.query('TRUNCATE scan_hosts_loading');
    const { rows } = await this.pool.query<{ n: string }>('SELECT count(*) AS n FROM scan_hosts');
    return Number(rows[0]?.n ?? 0);
  }
  async hostsOf(domain: string) {
    const { rows } = await this.pool.query<{ sub: string }>('SELECT sub FROM scan_hosts WHERE domain = $1 ORDER BY sub', [domain]);
    return rows.map((r) => r.sub);
  }

  async jobs() {
    const { rows } = await this.pool.query<{ data: Job }>('SELECT data FROM scan_jobs ORDER BY created_at DESC');
    return rows.map((r) => r.data);
  }
  async job(id: string) {
    const { rows } = await this.pool.query<{ data: Job }>('SELECT data FROM scan_jobs WHERE id = $1', [id]);
    return rows[0]?.data;
  }
  async saveJob(job: Job) {
    await this.pool.query('INSERT INTO scan_jobs (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = $2', [job.id, job]);
  }
  async deleteJob(id: string) {
    // The results stay: they are the domains' latest results now.
    await this.pool.query('DELETE FROM scan_job_domains WHERE job_id = $1', [id]);
    await this.pool.query('DELETE FROM scan_jobs WHERE id = $1', [id]);
  }
  async materialize(jobId: string, listId: string, pick: 'top' | 'random', limit: number | null, filter?: AllFilter) {
    await this.pool.query('DELETE FROM scan_job_domains WHERE job_id = $1', [jobId]);
    if (listId === 'all') {
      // Rank in the job = position in the permanent list's order (Tranco, then Common Crawl, then the rest).
      const order = '(tranco_rank IS NULL), tranco_rank, (cc_rank IS NULL), cc_rank, domain';
      if (filter?.perCountry) {
        // Each country's best ranked N (of the source), then what of them isn't scanned yet (or has a result).
        const result = await this.pool.query(
          `INSERT INTO scan_job_domains (job_id, idx, domain, rank)
           SELECT $1, (row_number() OVER (ORDER BY pos)) - 1, domain, pos
           FROM (
             SELECT domain, row_number() OVER (ORDER BY ${order}) AS pos,
                    row_number() OVER (PARTITION BY ${TLD_SQL('domain')} ORDER BY ${order}) AS cpos, last_scanned_at
             FROM scan_domains
             WHERE ($2::text IS NULL OR ($2 = 'upload' AND EXISTS (SELECT 1 FROM unnest(sources) s WHERE s LIKE 'upload-%')) OR $2 = ANY(sources))
               AND ($6::text[] IS NULL OR ${TLD_SQL('domain')} = ANY($6))
           ) ranked
           WHERE cpos <= $4
             AND (NOT $3 OR (last_scanned_at IS NULL AND NOT EXISTS (SELECT 1 FROM scan_results r WHERE r.domain = ranked.domain)))
             AND (NOT $5 OR EXISTS (SELECT 1 FROM scan_results r WHERE r.domain = ranked.domain))
             AND (NOT $7 OR (last_scanned_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM scan_results r WHERE r.domain = ranked.domain)))`,
          [jobId, filter.source ?? null, filter.unscanned ?? false, filter.perCountry, filter.found ?? false, filter.countries?.length ? filter.countries : null, filter.nothing ?? false],
        );
        return result.rowCount ?? 0;
      }
      // Pick first (the best ranked, or a random sample), then number the picked ones in list order.
      const result = await this.pool.query(
        `INSERT INTO scan_job_domains (job_id, idx, domain, rank)
         SELECT $1, (row_number() OVER (ORDER BY pos)) - 1, domain, pos
         FROM (
           SELECT domain, pos FROM (
             SELECT domain, row_number() OVER (ORDER BY ${order}) AS pos
             FROM scan_domains
             WHERE ($2::text IS NULL OR ($2 = 'upload' AND EXISTS (SELECT 1 FROM unnest(sources) s WHERE s LIKE 'upload-%')) OR $2 = ANY(sources))
               AND (NOT $3 OR (last_scanned_at IS NULL AND NOT EXISTS (SELECT 1 FROM scan_results r WHERE r.domain = scan_domains.domain)))
               AND (NOT $5 OR EXISTS (SELECT 1 FROM scan_results r WHERE r.domain = scan_domains.domain))
               AND (NOT $7 OR (last_scanned_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM scan_results r WHERE r.domain = scan_domains.domain)))
               AND ($6::text[] IS NULL OR ${TLD_SQL('domain')} = ANY($6))
           ) ranked
           ORDER BY ${pick === 'random' ? 'random()' : 'pos'} LIMIT $4
         ) picked`,
        [jobId, filter?.source ?? null, filter?.unscanned ?? false, limit, filter?.found ?? false, filter?.countries?.length ? filter.countries : null, filter?.nothing ?? false],
      );
      return result.rowCount ?? 0;
    }
    // `o` is the order: the rank, or a random number for a sample. idx follows it.
    const o = pick === 'random' ? 'random()' : 'rank::float8';
    const result = await this.pool.query(
      `INSERT INTO scan_job_domains (job_id, idx, domain, rank)
       SELECT $1, (row_number() OVER (ORDER BY o, domain)) - 1, domain, rank
       FROM (SELECT domain, rank, ${o} AS o FROM scan_list_domains WHERE list_id = $2 ORDER BY o, domain LIMIT $3) picked`,
      [jobId, listId, limit],
    );
    return result.rowCount ?? 0;
  }
  async jobDomains(jobId: string, fromIdx: number, count: number) {
    const { rows } = await this.pool.query<{ idx: number; domain: string; rank: number }>(
      'SELECT idx, domain, rank FROM scan_job_domains WHERE job_id = $1 AND idx >= $2 ORDER BY idx LIMIT $3',
      [jobId, fromIdx, count],
    );
    return rows;
  }

  async putResult(jobId: string, r: StoredResult, options: { sameJobOnly?: boolean } = {}) {
    this.scorer?.(r.row);
    const values = [jobId, r.row.domain, r.rank, r.row.tools.split(' ').filter(Boolean), r.enriched, r.row];
    if (options.sameJobOnly) {
      await this.pool.query('UPDATE scan_results SET rank = $3, tools = $4, enriched = $5, row = $6 WHERE domain = $2 AND job_id = $1', values);
      return;
    }
    await this.pool.query(
      `INSERT INTO scan_results (job_id, domain, rank, tools, enriched, row, scanned_at) VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (domain) DO UPDATE SET job_id = $1, rank = $3, tools = $4, enriched = $5, row = $6, scanned_at = now()`,
      values,
    );
  }
  async clearResult(domain: string) {
    await this.pool.query('DELETE FROM scan_results WHERE domain = $1', [domain]);
  }
  async latestResult(domain: string) {
    const { rows } = await this.pool.query<{ rank: number; row: Row; enriched: boolean; job_id: string }>(
      'SELECT rank, row, enriched, job_id FROM scan_results WHERE domain = $1',
      [domain],
    );
    const r = rows[0];
    return r && { rank: r.rank, row: r.row, enriched: r.enriched, jobId: r.job_id };
  }
  async domains(query: DomainQuery) {
    // Every value is a parameter; the ORDER BY comes from a fixed list chosen by key.
    const like = query.q?.trim() ? `%${query.q.trim().toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`)}%` : null;
    const where = `
      ($1::text IS NULL OR d.domain LIKE $1${query.domainOnly ? '' : " OR lower(d.tags::text) LIKE $1 OR lower(r.row->>'company') LIKE $1"})
      AND ($2::text IS NULL OR ($2 = 'upload' AND EXISTS (SELECT 1 FROM unnest(d.sources) s WHERE s LIKE 'upload-%')) OR $2 = ANY(d.sources))
      AND ($3::text IS NULL
        OR ($3 = 'found' AND r.domain IS NOT NULL)
        OR ($3 = 'nothing' AND r.domain IS NULL AND d.last_scanned_at IS NOT NULL)
        OR ($3 = 'yes' AND (d.last_scanned_at IS NOT NULL OR r.domain IS NOT NULL))
        OR ($3 = 'no' AND d.last_scanned_at IS NULL AND r.domain IS NULL))
      AND ($4::text IS NULL OR $4 = ANY(r.tools))
      AND ($5::text[] IS NULL OR r.tools && $5::text[])
      AND ($6::text[] IS NULL OR string_to_array(r.row->>'languages', ' ') && $6::text[])
      AND ($7::int IS NULL OR ${LANG_COUNT_SQL('r.')} >= $7)
      AND ($8::text[] IS NULL OR ${TLD_SQL('d.domain')} = ANY($8))`;
    const params = [like, query.source ?? null, query.scanned ?? null, query.tool ?? null, query.anyOf ?? null, query.lang?.length ? query.lang : null, query.minLangs ?? null, query.countries?.length ? query.countries : null];
    // The counts per status, with every other filter ($3 left out): the total is the chosen one's.
    const [count, page] = await Promise.all([
      this.pool.query<Record<keyof StatusCounts, string>>(
        `SELECT count(*) AS all,
                count(*) FILTER (WHERE r.domain IS NOT NULL) AS found,
                count(*) FILTER (WHERE r.domain IS NULL AND d.last_scanned_at IS NOT NULL) AS nothing,
                -- A domain with a result was scanned, recorded or not.
                count(*) FILTER (WHERE d.last_scanned_at IS NOT NULL OR r.domain IS NOT NULL) AS yes,
                count(*) FILTER (WHERE d.last_scanned_at IS NULL AND r.domain IS NULL) AS no
         FROM scan_domains d LEFT JOIN scan_results r ON r.domain = d.domain WHERE ${where}`,
        params.map((v, i) => (i === 2 ? null : v)),
      ),
      this.pool.query(
        `SELECT d.domain, d.first_seen, d.last_seen, d.sources, d.tranco_rank, d.cc_rank, d.cc_hc, d.cc_pr_rank, d.cc_pr, d.cc_hosts, d.tags,
                d.last_scanned_at, d.last_scan, d.last_tools, r.row AS result, r.job_id AS result_job
         FROM scan_domains d LEFT JOIN scan_results r ON r.domain = d.domain
         WHERE ${where}
         ORDER BY ${domainOrderBy(query.sort)} OFFSET $9 LIMIT $10`,
        [...params, query.offset, query.limit],
      ),
    ]);
    const c = count.rows[0];
    const statusCounts: StatusCounts = { all: Number(c?.all ?? 0), found: Number(c?.found ?? 0), nothing: Number(c?.nothing ?? 0), yes: Number(c?.yes ?? 0), no: Number(c?.no ?? 0) };
    return {
      total: query.scanned ? statusCounts[query.scanned] : statusCounts.all,
      rows: page.rows.map((r) => ({ ...knownFromRow(r), result: r.result ?? null, resultJob: r.result_job ?? null })),
      statusCounts,
    };
  }
  async results(jobId: string | null, options: { tool?: string; anyOf?: string[]; offset: number; limit: number; sort?: Sort } & LangFilter) {
    // orderBy() only returns fixed expressions chosen by key, never text from the request.
    const { rows } = await this.pool.query<{ rank: number; row: Row; enriched: boolean }>(
      `SELECT rank, row, enriched FROM ${jobId === null ? RESULTS_ALL : 'scan_results'} WHERE ($1::text IS NULL OR job_id = $1) AND ${RESULT_FILTER}
       ORDER BY ${orderBy(options.sort ?? { key: 'rank', dir: 'asc' })} OFFSET $10 LIMIT $11`,
      [jobId, ...filterParams(options.tool, options.anyOf, options), options.offset, options.limit],
    );
    return rows.map((r) => ({ ...r, rank: Number(r.rank) }));
  }
  async resultCount(jobId: string | null, tool?: string, anyOf?: string[], langs: LangFilter = {}) {
    const { rows } = await this.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM scan_results WHERE ($1::text IS NULL OR job_id = $1) AND ${RESULT_FILTER}`,
      [jobId, ...filterParams(tool, anyOf, langs)],
    );
    return Number(rows[0]?.n ?? 0);
  }
  async languageCounts(jobId?: string) {
    const { rows } = await this.pool.query<{ l: string; n: string }>(
      `SELECT l, count(*) AS n FROM scan_results, unnest(string_to_array(NULLIF(row->>'languages', ''), ' ')) AS l
       WHERE $1::text IS NULL OR job_id = $1 GROUP BY l`,
      [jobId ?? null],
    );
    return Object.fromEntries(rows.map((r) => [r.l, Number(r.n)]));
  }
  async summary() {
    const { rows } = await this.pool.query<{ found: string; companies: string; scanned: string }>(
      `SELECT (SELECT count(*) FROM scan_results) AS found,
              (SELECT count(*) FROM scan_results WHERE COALESCE(row->>'company', '') <> '' OR COALESCE(row->>'uid', '') <> '') AS companies,
              (SELECT count(*) FROM scan_domains WHERE last_scanned_at IS NOT NULL)
              -- A domain with a result was scanned, recorded or not.
              + (SELECT count(*) FROM scan_results r LEFT JOIN scan_domains d ON d.domain = r.domain WHERE d.last_scanned_at IS NULL) AS scanned`,
    );
    const r = rows[0];
    return { found: Number(r?.found ?? 0), companies: Number(r?.companies ?? 0), scanned: Number(r?.scanned ?? 0) };
  }
  async toolCounts(jobId: string | null, anyOf?: string[]) {
    const { rows } = await this.pool.query<{ t: string; n: string }>(
      'SELECT t, count(*) AS n FROM scan_results, unnest(tools) AS t WHERE ($1::text IS NULL OR job_id = $1) AND ($2::text[] IS NULL OR tools && $2::text[]) GROUP BY t',
      [jobId, anyOf ?? null],
    );
    return Object.fromEntries(rows.map((r) => [r.t, Number(r.n)]));
  }
  async unenriched(jobId: string, limit: number) {
    const { rows } = await this.pool.query<{ rank: number; row: Row; enriched: boolean }>(
      'SELECT rank, row, enriched FROM scan_results WHERE job_id = $1 AND NOT enriched ORDER BY rank, domain LIMIT $2',
      [jobId, limit],
    );
    return rows;
  }

  async cacheGet(key: string) {
    const { rows } = await this.pool.query<{ value: unknown }>('SELECT value FROM scan_cache WHERE key = $1', [key]);
    return rows[0]?.value;
  }
  async cachePut(key: string, value: unknown) {
    await this.pool.query(
      'INSERT INTO scan_cache (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()',
      [key, JSON.stringify(value)],
    );
  }
  async close() {
    await this.pool.end();
  }
}
