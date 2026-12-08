import { Readable, pipeline } from 'node:stream';
import { createInterface } from 'node:readline';
import zlib from 'node:zlib';
import type { Activity } from '../activity.js';
import type { ScanSettings } from '../config.js';
import { ToolError } from '../errors.js';
import { DISK_STOP_SHARE, diskFullMessage, type DiskMeter } from '../store/disk.js';
import { COUNTRY_TLDS, SWISS, readCountrySettings, splitHost } from './countries.js';
import { normalizeDomain } from './detect.js';
import type { DomainList, ListDomain, ScanStore } from './store.js';

/**
 * Where the domains come from:
 * - Tranco: research list of the top 1M sites (combined from five rankings), the part in the
 *   countries ticked on the Lists panel (countries.ts; Switzerland and Liechtenstein at first).
 * - Common Crawl: the domain-level web graph, ranked by harmonic centrality; every .ch/.li
 *   domain it knows (several hundred thousand), and the best ranked `perCountry` of every other
 *   ticked country. A 2.2 GB download, streamed and filtered.
 * - Uploads: any list (one domain per line, CSV, URLs) of any supported country, e.g. a CRM export.
 * Not the SWITCH .ch zone file: SWITCH allows it only for fighting cybercrime and for
 * research (see docs/DEVELOPER.md → Detection → Sources).
 */

const BATCH = 5000;

/** Bytes of a download received so far (compressed), for the percentage. */
interface Received {
  bytes: number;
}

async function* lines(body: ReadableStream<Uint8Array>, gzip: boolean, received?: Received): AsyncGenerator<string> {
  const source = Readable.fromWeb(body as never);
  if (received) source.on('data', (chunk: Buffer) => (received.bytes += chunk.length));
  // pipeline() passes a dropped download on as an error of the last stream, which ends the
  // loop below with an exception (caught by the refresh) instead of an unhandled 'error'.
  const stream = gzip ? pipeline(source, zlib.createGunzip(), () => undefined) : source;
  let failure: Error | null = null;
  stream.on('error', (error: Error) => {
    failure = error;
  });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) yield line;
  if (failure) throw failure;
}

/** Batches of unique domains from lines; `rankOf` returns the rank or null to skip. */
async function* batches(
  source: AsyncIterable<string>,
  parse: (line: string, n: number) => ListDomain | null,
  progress: (read: number) => void,
): AsyncGenerator<ListDomain[]> {
  const seen = new Set<string>();
  let batch: ListDomain[] = [];
  let n = 0;
  for await (const line of source) {
    n++;
    if (n % 200000 === 0) progress(n);
    const d = parse(line, n);
    if (!d || seen.has(d.domain)) continue;
    seen.add(d.domain);
    batch.push(d);
    if (batch.length >= BATCH) {
      yield batch;
      batch = [];
    }
  }
  progress(n);
  if (batch.length) yield batch;
}

export const LIST_ORIGINS: Record<'tranco' | 'commoncrawl' | 'commoncrawl-hosts', string> = {
  tranco: 'Tranco top 1M (tranco-list.eu), the sites of the chosen countries',
  commoncrawl: 'Common Crawl web graph (domain level), domains of the chosen countries by harmonic centrality',
  'commoncrawl-hosts': 'Common Crawl web graph (host level): the subdomains seen under the known domains',
};
const countryText = (tlds: string[]) => tlds.map((t) => `.${t}`).join(' ');

/**
 * Passes batches through, but stops (throws) when the database disk gets close to full: the
 * Postgres volume is shared with the CMS demos, and a full volume stops Postgres for all of
 * them (it happened on 2026-11-12 with the Common Crawl import on a 500 MB volume).
 */
export async function* diskGuard<T>(batches: AsyncIterable<T>, disk: DiskMeter | null, everyMs = 20000): AsyncGenerator<T> {
  let last = 0;
  for await (const batch of batches) {
    if (disk && Date.now() - last >= everyMs) {
      last = Date.now();
      const u = await disk.measure(0);
      if (u.share !== null && u.share > DISK_STOP_SHARE) throw new Error(diskFullMessage(u));
    }
    yield batch;
  }
}

/** Every batch also goes into the permanent list of known domains (with its source and numbers). */
async function* intoRegistry(store: ScanStore, source: string, batches: AsyncIterable<ListDomain[]>): AsyncGenerator<ListDomain[]> {
  for await (const batch of batches) {
    await store.mergeDomains(source, batch);
    yield batch;
  }
}

// Subdomains that every domain has or that never run a CMS, PIM or help desk: not worth keeping.
const NOISE_SUB = /^(?:www\d*|w3|m|mail\d*|smtp\d*|imap\d*|pop\d?|mx\d*|webmail|autodiscover|autoconfig|lyncdiscover|sip|enterpriseenrollment|enterpriseregistration|ftp|sftp|vpn\d*|remote|owa|exchange|ns\d*|dns\d*|cpanel|whm|webdisk|cpcalendars|cpcontacts|_dmarc|localhost|mta-sts|em\d*|email|links?|click|track(?:ing)?|url\d*|cdn\d*|static\d*|img\d*|images?|media\d*|assets?)$/;
/** Subdomains kept per domain at most (the first ones in rank order). */
const HOSTS_PER_DOMAIN = 50;

/** What a refresh needs besides the store. */
export interface RefreshDeps {
  settings: ScanSettings;
  fetch: typeof fetch;
  activity: Activity;
  disk: DiskMeter | null;
}

const LIST_NAMES: Record<'tranco' | 'commoncrawl' | 'commoncrawl-hosts', string> = {
  tranco: 'Tranco top sites',
  commoncrawl: 'Common Crawl',
  'commoncrawl-hosts': 'Common Crawl subdomains',
};

const fmt = (n: number) => n.toLocaleString('de-CH');
const mb = (b: number) => `${fmt(Math.round(b / 1024 / 1024))} MB`;

/** Downloads a built-in list and replaces its domains. Runs in the background; progress in the list record and the activity log. */
export async function refreshBuiltIn(kind: 'tranco' | 'commoncrawl' | 'commoncrawl-hosts', store: ScanStore, deps: RefreshDeps): Promise<void> {
  const { settings, activity, disk } = deps;
  const fetchFn = deps.fetch;
  const name = LIST_NAMES[kind];
  const existing = await store.list(kind);
  const list: DomainList = existing ?? {
    id: kind,
    name,
    kind: kind === 'commoncrawl-hosts' ? 'hosts' : kind,
    count: 0,
    refreshedAt: null,
    refresh: null,
    origin: LIST_ORIGINS[kind],
  };
  const started = Date.now();
  list.refresh = { running: true, read: 0, error: null, startedAt: new Date(started).toISOString(), bytes: 0, totalBytes: null, found: 0 };
  await store.saveList(list);
  const received: Received = { bytes: 0 };
  let found = 0;
  let lastSave = Date.now();
  let lastLogged = { at: Date.now(), tenth: 0 };
  /** Called with the lines read; saves the record every few seconds and logs every 10 % (or 5 minutes without a size). */
  const progress = (read: number) => {
    const r = list.refresh;
    if (!r) return;
    r.read = read;
    r.bytes = received.bytes;
    r.found = found;
    if (Date.now() - lastSave > 3000) {
      lastSave = Date.now();
      store.saveList(list).catch(() => undefined);
    }
    const tenth = r.totalBytes ? Math.floor((10 * r.bytes) / r.totalBytes) : 0;
    if ((r.totalBytes && tenth > lastLogged.tenth && tenth < 10) || (!r.totalBytes && Date.now() - lastLogged.at > 5 * 60 * 1000)) {
      lastLogged = { at: Date.now(), tenth };
      const share = r.totalBytes ? `${tenth * 10} % (${mb(r.bytes)} of ${mb(r.totalBytes)}), ` : '';
      activity.info('web-stack-atlas', `${name}: ${share}${fmt(read)} lines read, ${fmt(found)} ${kind === 'commoncrawl-hosts' ? 'subdomains' : 'domains'} kept so far.`);
    }
  };
  /** Counts what's kept, for the progress messages. */
  async function* counted<T>(batches: AsyncIterable<T[]>): AsyncGenerator<T[]> {
    for await (const b of batches) {
      found += b.length;
      yield b;
    }
  }
  const download = async (url: string, what: string) => {
    const res = await fetchFn(url);
    if (!res.ok || !res.body) throw new Error(`${what} answered ${res.status}.`);
    const size = Number(res.headers.get('content-length'));
    if (list.refresh) list.refresh.totalBytes = Number.isFinite(size) && size > 0 ? size : null;
    activity.info('web-stack-atlas', `${name}: download started${list.refresh?.totalBytes ? ` (${mb(list.refresh.totalBytes)})` : ''}.`);
    return res;
  };
  try {
    // Before anything else: is there room? (The volume is shared with the CMS demos.)
    if (disk) {
      const u = await disk.check();
      if (u.share !== null) activity.info('web-stack-atlas', `${name}: database disk ${Math.round(u.share * 100)} % full before the download (${mb(u.usedBytes)} of ${mb(u.volumeBytes ?? 0)}).`);
    }
    let source: AsyncIterable<string>;
    let parse: (line: string, n: number) => ListDomain | null;
    const { countries: tlds, perCountry } = await readCountrySettings(store);
    if (!tlds.length) throw new Error('No country is ticked: tick at least one on the Lists panel.');
    if (kind === 'commoncrawl-hosts') {
      const g = settings.commonCrawlGraph;
      // Outside Switzerland only the subdomains of domains already known (the best ranked per country).
      const others = tlds.filter((t) => !SWISS.has(t));
      const known = others.length ? await store.knownDomains(others) : new Set<string>();
      const res = await download(`${settings.endpoints.commonCrawlGraphs}/${g}/host/${g}-host-ranks.txt.gz`, 'Common Crawl');
      list.origin = `${LIST_ORIGINS['commoncrawl-hosts']} (${countryText(tlds)}), release ${g}`;
      list.count = await store.replaceHosts(diskGuard(counted(hostBatches(lines(res.body!, true, received), progress, tlds, known)), disk));
      list.refreshedAt = new Date().toISOString();
      list.refresh = null;
      activity.info('web-stack-atlas', `${name}: done, ${fmt(list.count)} subdomains in ${duration(started)}.`);
      await store.saveList(list);
      return;
    }
    if (kind === 'tranco') {
      const meta = await fetchFn(settings.endpoints.trancoLatest, { signal: AbortSignal.timeout(30000) });
      if (!meta.ok) throw new Error(`Tranco answered ${meta.status}.`);
      const info = (await meta.json()) as { list_id?: string; download?: string };
      const link = info.download ?? '';
      // Only follow a download link on Tranco's own host.
      if (new URL(link, settings.endpoints.trancoLatest).origin !== new URL(settings.endpoints.trancoLatest).origin) {
        throw new Error('Tranco sent a download link on another host.');
      }
      const res = await download(new URL(link, settings.endpoints.trancoLatest).toString(), 'Tranco download');
      source = lines(res.body!, false, received);
      list.origin = `${LIST_ORIGINS.tranco} (${countryText(tlds)}), list ${info.list_id ?? '?'}`;
      parse = (line) => {
        const [rank, host] = line.split(',');
        const domain = host ? normalizeDomain(host, tlds) : null;
        return domain ? { rank: Number(rank) || 0, domain, info: { tranco_rank: Number(rank) || undefined } } : null;
      };
    } else {
      const g = settings.commonCrawlGraph;
      const res = await download(`${settings.endpoints.commonCrawlGraphs}/${g}/domain/${g}-domain-ranks.txt.gz`, 'Common Crawl');
      source = lines(res.body!, true, received);
      list.origin = `${LIST_ORIGINS.commoncrawl} (${countryText(tlds)}${tlds.some((t) => !SWISS.has(t)) ? `; at most ${perCountry.toLocaleString('de-CH')} per country outside Switzerland` : ''}), release ${g}`;
      // The file is in rank order, so the first `perCountry` of a country are its best ranked.
      const perTld = new Map<string, number>();
      // Columns: #harmonicc_pos #harmonicc_val #pr_pos #pr_val #host_rev #n_hosts (reversed domain: ch.example, uk.co.example)
      parse = (line) => {
        if (line.startsWith('#')) return null;
        const cols = line.split('\t');
        const rev = cols[4] ?? '';
        const tld = rev.slice(0, rev.indexOf('.'));
        if (!tlds.includes(tld)) return null;
        const split = splitHost(rev.split('.').reverse().join('.'), tlds);
        // Only registrable domains (the domain graph has a few bare suffixes like uk.co).
        if (!split || split.sub) return null;
        const domain = split.domain;
        if (!SWISS.has(tld)) {
          const have = perTld.get(tld) ?? 0;
          if (have >= perCountry) return null;
          perTld.set(tld, have + 1);
        }
        const num = (v: string | undefined) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v));
        return domain
          ? {
              rank: Number(cols[0]) || 0,
              domain,
              info: { cc_rank: num(cols[0]), cc_hc: num(cols[1]), cc_pr_rank: num(cols[2]), cc_pr: num(cols[3]), cc_hosts: num(cols[5]) },
            }
          : null;
      };
    }
    list.count = await store.replaceDomains(kind, intoRegistry(store, kind, diskGuard(counted(batches(source, parse, progress)), disk)));
    // Each country's ranking changed (the Reports compare each country's top N).
    await store.rankCountries().catch(() => activity.warn('web-stack-atlas', `${name}: could not update the ranking per country; it's done again at the next start.`));
    list.refreshedAt = new Date().toISOString();
    list.refresh = null;
    activity.info('web-stack-atlas', `${name}: done, ${fmt(list.count)} domains in ${duration(started)}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Download failed.';
    const r = list.refresh;
    list.refresh = { running: false, read: r?.read ?? 0, error: message.slice(0, 300), startedAt: r?.startedAt ?? '', bytes: r?.bytes ?? 0, totalBytes: r?.totalBytes ?? null, found };
    activity.error('web-stack-atlas', `${name}: download failed after ${duration(started)} (${fmt(r?.read ?? 0)} lines read). ${message.slice(0, 300)}`);
    // What a stopped import left half-loaded is removed, so it doesn't take up space.
    await store.dropStaging().catch(() => undefined);
  }
  await store.saveList(list).catch(() => undefined);
}

function duration(since: number): string {
  const s = Math.round((Date.now() - since) / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/**
 * Host-graph lines (`#harmonicc_pos … #host_rev`, host reversed: ch.example.shop) → batches of
 * (domain, subdomain): every .ch/.li domain's, and outside Switzerland only those of `known` domains.
 */
async function* hostBatches(
  source: AsyncIterable<string>,
  progress: (read: number) => void,
  tlds: string[],
  known: Set<string>,
): AsyncGenerator<{ domain: string; sub: string }[]> {
  const perDomain = new Map<string, number>();
  let batch: { domain: string; sub: string }[] = [];
  let n = 0;
  for await (const line of source) {
    n++;
    if (n % 500000 === 0) progress(n);
    if (line.startsWith('#')) continue;
    const rev = line.split('\t')[4] ?? '';
    const tld = rev.slice(0, rev.indexOf('.'));
    if (!tlds.includes(tld) || !/^[a-z0-9.-]+$/.test(rev)) continue;
    const split = splitHost(rev.split('.').reverse().join('.'), tlds);
    if (!split || (!SWISS.has(tld) && !known.has(split.domain))) continue;
    const { domain, sub } = split;
    if (!sub || sub.length > 63 || NOISE_SUB.test(sub) || NOISE_SUB.test(sub.split('.')[0])) continue;
    const have = perDomain.get(domain) ?? 0;
    if (have >= HOSTS_PER_DOMAIN) continue;
    perDomain.set(domain, have + 1);
    batch.push({ domain, sub });
    if (batch.length >= BATCH) {
      yield batch;
      batch = [];
    }
  }
  progress(n);
  if (batch.length) yield batch;
}

export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

// Columns of an upload that describe a person, not a company: never stored.
const PERSONAL_COLUMN = /e-?mail|phone|telefon|\btel\b|mobile?|handy|natel|fax|first.?name|last.?name|full.?name|vorname|nachname|anrede|salutation|title|titel|ansprech|contact.?person|kontaktperson|person|geburt|birth|address|adresse|stra(?:ss|ß)e|street|linkedin|iban|password|passwort/i;
const PERSONAL_VALUE = /@|^\+?[\d\s()/.-]{7,}$/;
const MAX_TAGS = 10;

/** One CSV line into cells (quotes, doubled quotes). */
function cells(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur === '') quoted = true;
    else if (ch === delimiter) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/**
 * The columns of a CSV upload with a header: which one holds the domain, and which others are
 * kept as tags (company-level only: columns about a person, e-mail addresses and phone numbers
 * are dropped). Null for a plain list (one domain per line, or no header).
 */
export function uploadColumns(lines: string[]): { delimiter: string; domainCol: number; tagCols: { index: number; name: string }[] } | null {
  const head = lines.find((l) => l.trim()) ?? '';
  const delimiter = ['\t', ';', ','].find((d) => head.includes(d));
  if (!delimiter) return null;
  const header = cells(head, delimiter);
  if (header.length < 2 || header.some((h) => normalizeDomain(h, COUNTRY_TLDS))) return null;
  const sample = lines.slice(1, 201).map((l) => cells(l, delimiter));
  const hits = header.map((_, i) => sample.filter((r) => r[i] && normalizeDomain(r[i], COUNTRY_TLDS)).length);
  const domainCol = hits.indexOf(Math.max(...hits));
  if (hits[domainCol] === 0) return null;
  const tagCols = header
    .map((name, index) => ({ index, name: name.replace(/\s+/g, ' ').slice(0, 40) }))
    .filter((c) => c.index !== domainCol && c.name && !PERSONAL_COLUMN.test(c.name))
    .slice(0, MAX_TAGS);
  return { delimiter, domainCol, tagCols };
}

/** Stores an uploaded list (rank = position in the file) and adds it to the permanent list, with its extra columns as tags. */
export async function saveUpload(store: ScanStore, id: string, name: string, text: string): Promise<DomainList> {
  const parsed: ListDomain[] = [];
  const seen = new Set<string>();
  let n = 0;
  const all = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const csv = uploadColumns(all);
  for (const line of csv ? all.slice(all.findIndex((l) => l.trim()) + 1) : all) {
    let domain: string | null;
    let tags: Record<string, string> | undefined;
    if (csv) {
      const row = cells(line, csv.delimiter);
      domain = normalizeDomain(row[csv.domainCol] ?? '', COUNTRY_TLDS);
      tags = {};
      for (const c of csv.tagCols) {
        const v = (row[c.index] ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
        if (v && !PERSONAL_VALUE.test(v)) tags[c.name] = v;
      }
    } else domain = normalizeDomain(line, COUNTRY_TLDS);
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    parsed.push({ rank: ++n, domain, info: tags && Object.keys(tags).length ? { tags } : undefined });
  }
  if (!parsed.length) throw new ToolError(400, 'no_domains', 'The list has no domains of a supported country (.ch, .li, .de, .at, .fr, …; one per line, CSV or URLs).');
  async function* one() {
    for (let i = 0; i < parsed.length; i += BATCH) yield parsed.slice(i, i + BATCH);
  }
  const origin = csv && csv.tagCols.length ? `Uploaded list, kept columns: ${csv.tagCols.map((c) => c.name).join(', ')}` : 'Uploaded list';
  const list: DomainList = { id, name, kind: 'upload', count: 0, refreshedAt: new Date().toISOString(), refresh: null, origin };
  list.count = await store.replaceDomains(id, intoRegistry(store, id, one()));
  await store.rankCountries().catch(() => undefined);
  await store.saveList(list);
  return list;
}
