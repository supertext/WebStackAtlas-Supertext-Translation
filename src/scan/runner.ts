import type { Activity } from '../activity.js';
import type { ScanSettings } from '../config.js';
import { isSwiss } from './countries.js';
import { Zefix, formatUid, parseCandidates, type Company } from './company.js';
import { COMPANY_COLUMNS, loadAkeneoCt, scanDomain, DEFAULT_SUBDOMAINS, pickKnownSubdomains, type Row } from './detect.js';
import { chooseDns, type Dns } from './dns.js';
import { CONTEXT_TOOLS } from './fingerprints.js';
import type { SiteFetcher } from './http.js';
import type { Job, ScanStore } from './store.js';
import { keepSkipped } from './keep.js';
import { TooSlow } from './guard.js';

/**
 * Runs scan jobs one at a time, in the order they were queued. Progress is saved every few
 * seconds (checkpoint = every domain before it is done), so after a redeploy a running job
 * goes back to the queue and continues from its checkpoint. Results are upserted, so the few
 * domains scanned twice after a restart don't count twice.
 */

export interface RunnerDeps {
  store: ScanStore;
  settings: ScanSettings;
  fetch: typeof fetch;
  fetchSite: SiteFetcher;
  /** Tests inject a fake DNS; production picks UDP or DNS over HTTPS. */
  dns?: Dns;
  /** For tests: how often progress is saved. */
  saveEveryMs?: number;
  /** Waits before the 2nd and 3rd try of a database write (tests: shorter). */
  retryWaitsMs?: number[];
  /** The activity log (start, finish, failures of jobs). */
  activity?: Activity;
}

const n = (v: number) => v.toLocaleString('de-CH');

/** A scan's "only" tools as a filter for its results (undefined: every tool). */
/** The "run" a single-domain scan is recorded under (not a run in the list). */
export const SINGLE_SCAN = 'single';

export const onlyList = (job: Pick<Job, 'only'>) => (job.only.length ? job.only : undefined);

type Control = 'run' | 'pause' | 'cancel';

export class Runner {
  private running: Job | null = null;
  private control: Control = 'run';
  private loop: Promise<void> | null = null;
  readonly zefix: Zefix;

  constructor(private readonly deps: RunnerDeps) {
    this.zefix = new Zefix(deps.settings.endpoints.zefix, deps.settings.zefixRps, deps.fetch);
  }

  /** At start-up: jobs that were running go back to the queue. */
  async resume() {
    for (const job of await this.deps.store.jobs()) {
      // A finished run scanned all its domains, a stopped one those before its checkpoint: all of them must be marked.
      if (job.status === 'done') await this.checkMarks(job, null);
      else if (job.checkpoint > 0) await this.checkMarks(job, job.checkpoint);
      if (job.status === 'running' || job.status === 'enriching') {
        job.status = 'queued';
        await this.deps.store.saveJob(job);
        this.deps.activity?.info('web-stack-atlas', `"${job.name}" continues after the restart, from ${n(job.checkpoint)} of ${n(job.total)} domains.`);
      }
    }
    this.kick();
  }

  /** The job being worked on right now (with live counters). */
  get current(): Job | null {
    return this.running;
  }

  kick() {
    if (this.loop) return;
    this.loop = this.drain().finally(() => {
      this.loop = null;
    });
  }

  /** Waits until the queue is empty (tests). */
  async idle() {
    while (this.loop) await this.loop;
  }

  pause(id: string): boolean {
    if (this.running?.id !== id) return false;
    this.control = 'pause';
    return true;
  }

  cancel(id: string): boolean {
    if (this.running?.id !== id) return false;
    this.control = 'cancel';
    return true;
  }

  private async drain() {
    for (;;) {
      const queued = (await this.deps.store.jobs()).filter((j) => j.status === 'queued').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const job = queued[0];
      if (!job) return;
      this.control = 'run';
      this.running = job;
      try {
        await this.run(job);
      } catch (error) {
        job.status = 'failed';
        job.error = error instanceof Error ? error.message.slice(0, 300) : 'The job failed.';
        job.finishedAt = new Date().toISOString();
        await this.deps.store.saveJob(job).catch(() => undefined);
        this.deps.activity?.error('web-stack-atlas', `"${job.name}" failed after ${n(job.processed)} of ${n(job.total)} domains: ${job.error}`);
      } finally {
        this.running = null;
      }
    }
  }

  /** Single-domain scans running right now (the Scan now button on the Domains tab). */
  private singles = 0;
  private singleDns: Dns | null = null;

  /**
   * Scans one known domain now, outside any run: every detection with the default and known subdomains,
   * company data for a site found, its result stored (or removed) and the domain marked as scanned.
   * At most three at a time; null when busy.
   */
  async scanOne(domain: string): Promise<{ tools: string[]; found: boolean } | null> {
    if (this.singles >= 3) return null;
    this.singles++;
    try {
      const { store } = this.deps;
      const k = await store.knownDomain(domain);
      if (!k) throw new Error('not a known domain');
      this.singleDns ??= this.deps.dns ?? (await chooseDns(this.deps.settings, this.deps.fetch));
      const known = pickKnownSubdomains(await store.hostsOf(domain));
      const row = await scanDomain(domain, {
        dns: this.singleDns,
        fetchSite: this.deps.fetchSite,
        akeneoCt: new Map(),
        subdomains: [...DEFAULT_SUBDOMAINS, ...known],
        findUid: true,
      });
      const tools = row ? row.tools.split(' ').filter(Boolean) : [];
      const found = tools.some((t) => !CONTEXT_TOOLS.has(t));
      if (row && found) {
        // The list rank, as in a run of all known domains: Tranco first, then Common Crawl.
        const rank = k.tranco_rank ?? 1e9 + (k.cc_rank ?? 0);
        row.rank = String(rank);
        await this.addKnown(row);
        await this.enrichRow(row).catch(() => this.keepCompany(row));
        await store.putResult(SINGLE_SCAN, { rank, row, enriched: true });
      } else {
        await store.clearResult(domain);
      }
      await store.markScanned(SINGLE_SCAN, [{ domain, tools }]);
      this.deps.activity?.info('web-stack-atlas', `${domain} scanned on request: ${found ? tools.filter((t) => !CONTEXT_TOOLS.has(t)).length + ' integrations found' : 'nothing found'}.`);
      return { tools, found };
    } finally {
      this.singles--;
    }
  }

  /**
   * One domain for the public page (a visitor asked): the same detection as scanOne, but nothing
   * is stored and nothing is looked up in a register; the domain needn't be on a list. Shares
   * scanOne's limit of three at a time; null when that's reached.
   */
  async scanOnly(domain: string): Promise<Row | null | 'busy'> {
    if (this.singles >= 3) return 'busy';
    this.singles++;
    try {
      this.singleDns ??= this.deps.dns ?? (await chooseDns(this.deps.settings, this.deps.fetch));
      const row = await scanDomain(domain, {
        dns: this.singleDns,
        fetchSite: this.deps.fetchSite,
        akeneoCt: new Map(),
        subdomains: [...DEFAULT_SUBDOMAINS],
        findUid: false,
      });
      return row;
    } finally {
      this.singles--;
    }
  }

  /** Tries a database write three times (after 1 s and 3 s). False when it still fails. */
  private async retry(write: () => Promise<unknown>): Promise<boolean> {
    for (const wait of [0, ...(this.deps.retryWaitsMs ?? [1000, 3000])]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try {
        await write();
        return true;
      } catch {
        // tried again below
      }
    }
    return false;
  }

  /**
   * Makes sure every domain the run scanned (before \`before\`, or all) is marked as scanned, so a later
   * "not scanned yet" batch doesn't pick it again and the Scanned figure is right. Says so when some were missing.
   */
  async checkMarks(job: Job, before: number | null) {
    const result = await this.deps.store.markJobScanned(job.id, before).catch(() => null);
    if (!result) {
      this.deps.activity?.warn('web-stack-atlas', `"${job.name}": could not check which scanned domains are recorded; the Scanned figure may be low.`);
    } else if (result.repaired) {
      this.deps.activity?.warn('web-stack-atlas', `"${job.name}": ${n(result.repaired)} of ${n(result.picked)} scanned domains weren't recorded as scanned (a database write had failed); recorded them now.`);
    }
    return result;
  }

  private stopRequested(job: Job): boolean {
    if (this.control === 'run') return false;
    job.status = this.control === 'pause' ? 'paused' : 'cancelled';
    if (job.status === 'cancelled') job.finishedAt = new Date().toISOString();
    this.deps.activity?.info('web-stack-atlas', `"${job.name}" ${job.status} at ${n(job.processed)} of ${n(job.total)} domains.`);
    return true;
  }

  private async run(job: Job) {
    const { store } = this.deps;
    // A queued run of "All known domains" chooses its domains when it starts, not when it was queued:
    // otherwise a "not scanned yet" batch queued behind another picks the domains that one is about to scan.
    if (job.pickAtStart && !job.startedAt && job.checkpoint === 0 && job.listId === 'all' && job.filter) {
      const total = await store.materialize(job.id, 'all', job.pick, job.limit, job.filter);
      if (total !== job.total) {
        this.deps.activity?.info('web-stack-atlas', `"${job.name}" chose its domains when it started: ${n(total)} instead of ${n(job.total)} when it was queued.`);
        job.total = total;
      }
      if (!total) {
        job.status = 'done';
        job.startedAt = job.finishedAt = new Date().toISOString();
        await store.saveJob(job);
        this.deps.activity?.info('web-stack-atlas', `"${job.name}": no domain matches its choice any more; nothing to scan.`);
        return;
      }
    }
    job.status = job.checkpoint >= job.total && job.enrich ? 'enriching' : 'running';
    if (!job.startedAt) this.deps.activity?.info('web-stack-atlas', `"${job.name}" started: ${n(job.total)} domains.`);
    job.startedAt ??= new Date().toISOString();
    job.error = null;
    await store.saveJob(job);

    if (job.status === 'running') {
      const dns = this.deps.dns ?? (await chooseDns(this.deps.settings, this.deps.fetch));
      job.dns = dns.mode;
      const akeneoCt = job.ct ? await loadAkeneoCt(this.deps.settings.endpoints.crtSh, this.deps.fetch) : new Map<string, string>();
      if (!(await this.scan(job, dns, akeneoCt))) return;
      await this.checkMarks(job, null);
      if (job.enrich) {
        job.status = 'enriching';
        this.deps.activity?.info('web-stack-atlas', `"${job.name}": all ${n(job.total)} domains scanned (${n(job.matches)} sites found), now adding company data.`);
      }
    }
    if (job.status === 'enriching') {
      await store.saveJob(job);
      if (!(await this.enrich(job))) return;
    }
    job.status = 'done';
    job.finishedAt = new Date().toISOString();
    await store.saveJob(job);
    this.deps.activity?.info('web-stack-atlas', `"${job.name}" done: ${n(job.matches)} sites found in ${n(job.processed)} domains${job.errors ? `, ${n(job.errors)} errors` : ''}${job.enrich ? `, company data for ${n(job.companies)}` : ''}.`);
  }

  /** Scans from the checkpoint to the end. False when paused or cancelled. */
  private async scan(job: Job, dns: Dns, akeneoCt: Map<string, string>): Promise<boolean> {
    const { store, settings } = this.deps;
    const only = new Set(job.only);
    const concurrency = settings.concurrency;
    const saveEvery = this.deps.saveEveryMs ?? 5000;
    const done = new Set<number>();
    let lastSave = Date.now();
    let rateMark = { at: Date.now(), processed: job.processed };

    const advance = () => {
      while (done.has(job.checkpoint)) done.delete(job.checkpoint++);
    };
    // What each domain gave, for the permanent list (written with every save).
    let scanned: { domain: string; tools: string[] }[] = [];
    let markWarned = false;
    const save = async (force = false) => {
      if (!force && Date.now() - lastSave < saveEvery) return;
      lastSave = Date.now();
      const flush = scanned;
      scanned = [];
      // Recording what was scanned: tried three times; on failure the domains wait for the next save
      // (and the check at the end of the scan marks whatever is still missing).
      if (flush.length && !(await this.retry(() => store.markScanned(job.id, flush)))) {
        scanned = flush.concat(scanned);
        if (!markWarned) {
          markWarned = true;
          this.deps.activity?.warn('web-stack-atlas', `"${job.name}": could not record ${n(flush.length)} scanned domains in the database; trying again with the next ones.`);
        }
      }
      const secs = (Date.now() - rateMark.at) / 1000;
      if (secs >= 1) {
        job.rate = Math.round(((job.processed - rateMark.processed) / secs) * 10) / 10;
        rateMark = { at: Date.now(), processed: job.processed };
      }
      await store.saveJob(job);
    };

    let next = job.checkpoint;
    while (next < job.total) {
      const batch = await store.jobDomains(job.id, next, 2000);
      if (!batch.length) break;
      next = batch[batch.length - 1].idx + 1;
      let i = 0;
      const worker = async () => {
        while (i < batch.length && this.control === 'run') {
          const item = batch[i++];
          try {
            // The default subdomains, plus the promising ones Common Crawl saw under this domain.
            const known = job.subdomains ? pickKnownSubdomains(await store.hostsOf(item.domain)) : [];
            let row = await scanDomain(item.domain, {
              dns,
              fetchSite: this.deps.fetchSite,
              akeneoCt,
              subdomains: job.subdomains ? [...DEFAULT_SUBDOMAINS, ...known] : [],
              findUid: job.enrich,
            });
            // Checks this run skips mustn't erase what earlier scans found with them (keep.ts).
            if (!job.subdomains || !job.ct) {
              const prev = await store.latestResult(item.domain).catch(() => undefined);
              if (prev) row = keepSkipped(prev.row, row, { subdomains: !job.subdomains, ct: !job.ct });
            }
            const tools = row ? row.tools.split(' ').filter(Boolean) : [];
            scanned.push({ domain: item.domain, tools });
            // One result per domain, its latest: stored when a tool beyond the context-only ones
            // was found, removed when not (any more). "Only" decides what counts for this scan:
            // its view, its count and which rows it enriches.
            const found = tools.some((t) => !CONTEXT_TOOLS.has(t));
            const forJob = only.size ? tools.some((t) => only.has(t)) : found;
            if (row && (found || forJob)) {
              row.rank = String(item.rank);
              await this.addKnown(row);
              const enrichHere = job.enrich && forJob;
              // Company data found earlier stays when this scan doesn't look it up again.
              if (!enrichHere) await this.keepCompany(row);
              await store.putResult(job.id, { rank: item.rank, row, enriched: !enrichHere });
              if (forJob) job.matches++;
            } else {
              await store.clearResult(item.domain);
            }
          } catch (err) {
            job.errors++;
            if (err instanceof TooSlow) this.deps.activity?.warn('web-stack-atlas', `"${job.name}": skipped ${item.domain}, ${err.message}.`);
          }
          job.processed++;
          done.add(item.idx);
          advance();
          await save();
          // A short break before the next domain, so 40 workers don't hit DNS and sites back to back.
          if (settings.pauseMs > 0 && this.control === 'run') await new Promise((r) => setTimeout(r, settings.pauseMs));
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, batch.length) }, worker));
      if (this.stopRequested(job)) {
        // Domains after the checkpoint that finished are scanned again on resume (upsert).
        job.processed = job.checkpoint;
        job.matches = await store.resultCount(job.id, undefined, onlyList(job));
        await save(true);
        return false;
      }
    }
    job.checkpoint = job.total;
    job.processed = job.total;
    job.matches = await store.resultCount(job.id, undefined, onlyList(job));
    await save(true);
    return true;
  }

  /** Copies the company columns from the domain's previous result into a new one that has none. */
  private async keepCompany(row: Row) {
    if (row.uid || row.company) return;
    const old = await this.deps.store.latestResult(row.domain).catch(() => undefined);
    if (!old || !(old.row.uid || old.row.company)) return;
    for (const col of ['uid', 'match', 'imprint_names', ...COMPANY_COLUMNS] as const) {
      if (!row[col] && old.row[col]) row[col] = old.row[col];
    }
  }

  /** What the permanent list knows about the domain: its sources, ranks, subdomain count and the tags of uploads. */
  private async addKnown(row: Row) {
    const k = await this.deps.store.knownDomain(row.domain).catch(() => undefined);
    if (!k) return;
    row.sources = k.sources.join(' ');
    row.tranco_rank = k.tranco_rank != null ? String(k.tranco_rank) : '';
    row.cc_rank = k.cc_rank != null ? String(k.cc_rank) : '';
    row.cc_hosts = k.cc_hosts != null ? String(k.cc_hosts) : '';
    row.tags = Object.entries(k.tags).map(([key, v]) => `${key}: ${v}`).join('; ');
  }

  /** Looks up every result in Zefix: CHE number from the site, else the legal name from its imprint, else a unique match on the domain name. */
  private async enrich(job: Job): Promise<boolean> {
    const { store } = this.deps;
    // The rows this scan enriches: those that count for it (see "only").
    job.enrichTotal = await store.resultCount(job.id, undefined, onlyList(job));
    const saveEvery = this.deps.saveEveryMs ?? 5000;
    let lastSave = Date.now();
    for (;;) {
      if (this.stopRequested(job)) {
        await store.saveJob(job);
        return false;
      }
      const batch = await store.unenriched(job.id, 50);
      if (!batch.length) break;
      // Zefix is throttled globally; a few workers keep its queue full.
      let i = 0;
      const worker = async () => {
        while (i < batch.length && this.control === 'run') {
          const result = batch[i++];
          await this.enrichRow(result.row);
          // Only while the result is still this scan's (a newer scan may have replaced it meanwhile).
          await store.putResult(job.id, { ...result, enriched: true }, { sameJobOnly: true });
          job.enriched++;
          if (result.row.company) job.companies++;
          if (Date.now() - lastSave > saveEvery) {
            lastSave = Date.now();
            await store.saveJob(job);
          }
        }
      };
      await Promise.all(Array.from({ length: 4 }, worker));
    }
    await store.saveJob(job);
    return true;
  }

  private async enrichRow(row: Row) {
    const { store } = this.deps;
    // Zefix is the Swiss register: a German or French site would only find a Swiss namesake.
    if (!isSwiss(row.domain)) return;
    let uid = row.uid ? row.uid.replace(/\D/g, '') : '';
    // The legal name from the imprint, checked against the register.
    for (const candidate of uid ? [] : parseCandidates(row.imprint_names ?? '')) {
      const key = `zefix:legal:${candidate.name.toLowerCase()}|${candidate.town.toLowerCase()}`;
      let cached = (await store.cacheGet(key)) as { uid: string | null } | undefined;
      if (!cached) {
        cached = { uid: await this.zefix.uidByLegalName(candidate) };
        await store.cachePut(key, cached);
      }
      if (cached.uid) {
        uid = cached.uid;
        row.uid = formatUid(uid);
        row.match = 'imprint';
        break;
      }
    }
    if (!uid) {
      const key = `zefix:name:${row.domain}`;
      let cached = (await store.cacheGet(key)) as { uid: string | null } | undefined;
      if (!cached) {
        cached = { uid: await this.zefix.uidByName(row.domain) };
        await store.cachePut(key, cached);
      }
      if (cached.uid) {
        uid = cached.uid;
        row.uid = formatUid(uid);
        row.match = 'name';
      }
    }
    if (!uid) return;
    // v2: with size hint, founding, capital and takeovers (older cache entries lack them).
    const key = `zefix:uid2:${uid}`;
    let company = (await store.cacheGet(key)) as Company | null | undefined;
    if (company === undefined) {
      company = await this.zefix.byUid(uid);
      await store.cachePut(key, company);
    }
    if (company) for (const c of COMPANY_COLUMNS) row[c] = company[c] ?? '';
  }
}
