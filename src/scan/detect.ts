import { findAgency } from './agency.js';
import { COUNTRY_TLDS, splitHost } from './countries.js';
import { detectLanguages, findIdentity, formatCandidate, formatUid, hostOf, pageTitle, type Company } from './company.js';
import type { Dns } from './dns.js';
import { withinTime } from './guard.js';
import { CATEGORIES, CATEGORY, Evidence, HUBSPOT_PRODUCTS, HubSpot, READS_NS, READS_PTR, TXT_AT_LABELS, matchCname, matchNs, matchPage, matchPtr, matchSubdomain, matchTxt, matchTxtAt, type Category, type Page } from './fingerprints.js';
import type { SiteFetcher } from './http.js';

/** The CSV columns, in order. */
export const COLUMNS = [
  'domain', 'rank', 'sources', 'tranco_rank', 'cc_rank', 'cc_hosts', 'tags', 'tools', 'cms', 'translation', 'ecommerce', 'pim', 'email', 'marketing', 'support',
  'docs', 'design', 'collaboration', 'developer', 'data', 'ai', 'automation', 'workplace', 'ssg', 'frontend', 'server', 'hosting', 'evidence', 'details', 'generator',
  'hubspot_portal', 'hubspot_region', 'hubspot_products',
  'lang', 'languages', 'multilingual', 'title', 'final_url', 'offsite',
  'uid', 'match', 'imprint_names', 'company', 'legal_form', 'seat', 'zip', 'reg_status', 'size_hint', 'founded', 'capital', 'auditor', 'branches',
  'taken_over', 'purpose', 'register_url',
  'dns_error',
  'lead_score', 'lead_reasons', 'agency', 'agency_url', 'agency_detail',
] as const;

export type Column = (typeof COLUMNS)[number];
export type Row = Record<Column, string>;

export const emptyRow = (): Row => Object.fromEntries(COLUMNS.map((c) => [c, ''])) as Row;
export const COMPANY_COLUMNS: (keyof Company)[] = [
  'company', 'legal_form', 'seat', 'zip', 'reg_status', 'size_hint', 'founded', 'capital', 'auditor', 'branches', 'taken_over', 'purpose', 'register_url',
];

/** Probed with DNS and HTTP (headless CMS, PIM, documentation, self-hosted Jira and Confluence). */
export const DEFAULT_SUBDOMAINS = ['pim', 'akeneo', 'cms', 'api', 'strapi', 'directus', 'pimcore', 'docs', 'help', 'jira', 'confluence', 'wiki', 'n8n'];
/** Only their CNAME is read (help desks and knowledge bases point there: *.zendesk.com, *.freshdesk.com, …). */
// Subdomain names that suggest a CMS, PIM, shop, docs or help desk: probed first among the ones Common Crawl saw.
const PROMISING_SUB = /pim|produkt|product|katalog|catalog|akeneo|pimcore|cms|redaktion|editor|admin|backend|content|strapi|directus|sanity|contentful|headless|api|shop|store|b2b|portal|kunden|customer|partner|docs?|doku|help|hilfe|support|service|kb|wiki|faq|jira|confluence|intranet|extranet|translate|i18n|n8n|community|forum/i;
/** At most this many subdomains Common Crawl saw are probed per domain, on top of the defaults. */
export const MAX_KNOWN_SUBDOMAINS = 8;

/** The subdomains Common Crawl saw that are worth probing: promising names first, defaults left out. */
export function pickKnownSubdomains(known: string[]): string[] {
  const fresh = known.filter((s) => !DEFAULT_SUBDOMAINS.includes(s) && !CNAME_SUBDOMAINS.includes(s) && !LANG_SUBDOMAINS.includes(s) && /^[a-z0-9-]+$/.test(s));
  const promising = fresh.filter((s) => PROMISING_SUB.test(s));
  return [...promising, ...fresh.filter((s) => !PROMISING_SUB.test(s))].slice(0, MAX_KNOWN_SUBDOMAINS);
}

export const CNAME_SUBDOMAINS = ['support', 'hilfe', 'kb', 'faq', 'community', 'service', 'aide'];
/** Language subdomains: a translation proxy (Weglot, Smartling) serves them through a CNAME. */
export const LANG_SUBDOMAINS = ['en', 'fr', 'de', 'it'];

export interface DetectDeps {
  dns: Dns;
  fetchSite: SiteFetcher;
  /** Akeneo Cloud instance names from certificate logs: domain label → instance. */
  akeneoCt: Map<string, string>;
  /** Subdomains probed for headless CMS and PIM (empty: none). */
  subdomains: string[];
  /** Look for the CHE number on the site. */
  findUid: boolean;
}

/** Scans one registrable domain. Null when nothing was found (or the domain doesn't exist). */
export async function scanDomain(domain: string, deps: DetectDeps): Promise<Row | null> {
  const { dns } = deps;
  const ev = new Evidence();
  const hs = new HubSpot();
  const label = domain.split('.')[0];

  // ---- DNS: Mailchimp, HubSpot email, www CNAME ----
  const apex = await dns.txt(domain);
  if (apex.nx) return null;
  const spf = apex.records.find((t) => t.toLowerCase().startsWith('v=spf1')) ?? '';
  if (/servers\.mcsv\.net/i.test(spf)) ev.add('mailchimp', 'spf', "The domain's mail settings (SPF record) allow include:servers.mcsv.net (Mailchimp; can be left over from earlier use)");
  if (/spf\.mandrillapp\.com/i.test(spf)) ev.add('mailchimp', 'mandrill-spf', "The domain's mail settings (SPF record) allow include:spf.mandrillapp.com (Mailchimp Transactional)");
  hs.spf(spf, ev);
  matchTxt(apex.records, spf, ev);
  // Hosts' domain verification records at _lovable.<domain>, _vercel.<domain>.
  await Promise.all(TXT_AT_LABELS.map(async (label) => {
    const r = await dns.txt(`${label}.${domain}`);
    if (!r.nx && r.records.length) matchTxtAt(label, r.records, domain, ev);
  }));
  const [k1, k2, k3, mte1, mte2, www, hs1, hs2] = await Promise.all(
    ['k1._domainkey.', 'k2._domainkey.', 'k3._domainkey.', 'mte1._domainkey.', 'mte2._domainkey.', 'www.', 'hs1._domainkey.', 'hs2._domainkey.'].map(
      (p) => dns.cname(p + domain),
    ),
  );
  const mcKey = ([['k1', k1], ['k2', k2], ['k3', k3]] as const).find(([, c]) => c?.endsWith('mcsv.net'));
  if (mcKey) ev.add('mailchimp', 'dkim', `The e-mail signing key ${mcKey[0]}._domainkey.${domain} points to ${mcKey[1]}: it sends through Mailchimp now`);
  const mdKey = ([['mte1', mte1], ['mte2', mte2]] as const).find(([, c]) => c?.endsWith('mandrillapp.com'));
  if (mdKey) ev.add('mailchimp', 'mandrill-dkim', `The e-mail signing key ${mdKey[0]}._domainkey.${domain} points to ${mdKey[1]} (Mailchimp Transactional)`);
  hs.dkim([hs1, hs2], ev);
  if (www) {
    matchCname(www, 'www', ev, domain);
    hs.wwwCname(www);
  }

  // ---- Subdomains (help desks: CNAME only) ----
  if (deps.subdomains.length) {
    const names = [...CNAME_SUBDOMAINS, ...LANG_SUBDOMAINS];
    const targets = await Promise.all(names.map((sub) => dns.cname(`${sub}.${domain}`)));
    targets.forEach((t, i) => t && matchCname(t, names[i], ev, domain));
  }

  // ---- Subdomains (headless CMS, PIM, docs, Jira, Confluence) ----
  if (deps.subdomains.length) {
    // Wildcard DNS makes every subdomain answer with the main site: skip those domains.
    const wildcard = await dns.resolves(`zz-${Math.random().toString(36).slice(2, 10)}.${domain}`);
    if (!wildcard) {
      await Promise.all(
        deps.subdomains.map(async (sub) => {
          const host = `${sub}.${domain}`;
          const target = await dns.cname(host);
          if (target) matchCname(target, sub, ev, domain);
          if (!target && !(await dns.resolves(host))) return;
          // /_health: every Strapi server answers it (header "strapi: You are so French!"), even without X-Powered-By.
          for (const path of ['/', '/admin', '/_health', '/user/login']) {
            const page = await deps.fetchSite(`https://${host}${path}`, { anyType: true, anyStatus: true });
            if (!page) break;
            const before = ev.tools.length;
            withinTime(`${host}${path}`, () => {
              matchSubdomain(page, host, ev);
              // A subdomain Common Crawl saw (shop., blog., produkte.) is often a whole site: check its start page like a homepage.
              if (path === '/' && !DEFAULT_SUBDOMAINS.includes(sub) && page.status >= 200 && page.status < 300) matchPage(page, ev);
            });
            if (ev.tools.length > before) break;
          }
        }),
      );
    }
  }

  const ct = deps.akeneoCt.get(label);
  if (ct) ev.add('akeneo-pim', `ct(${ct}.cloud.akeneo.com)`, `An Akeneo Cloud instance is named like the domain: ${ct}.cloud.akeneo.com (public certificate logs; can be the parent group)`);

  // ---- Homepage ----
  let home: Page | null = null;
  for (const url of [`https://${domain}/`, `https://www.${domain}/`, `http://www.${domain}/`]) {
    const answer = await deps.fetchSite(url, { anyStatus: true });
    if (!answer) continue;
    if (answer.status < 400) {
      home = answer;
      break;
    }
    // Cloudflare's bot check (its Challenge Page always sends cf-mitigated: challenge): note it and stop, the other addresses get the same.
    if (answer.headers['cf-mitigated'] === 'challenge') {
      ev.add('cloudflare-bot-check', 'cf-mitigated', `${url} answered ${answer.status} with Cloudflare's bot check (cf-mitigated: challenge) instead of the page, so the scanner couldn't read it`);
      if (/^cloudflare$/i.test(answer.headers.server ?? '')) ev.add('cloudflare', 'header(server)', `The response header server is ${answer.headers.server}`);
      break;
    }
  }
  let gens: string[] = [];
  if (home) {
    const page = home;
    gens = withinTime('homepage', () => {
      const found = matchPage(page, ev);
      hs.scanHtml(page.html, ev);
      return found;
    });
    const portal = home.headers['x-hs-portal-id'];
    if (portal || ev.has('hubspot-cms')) {
      hs.products.add('cms');
      hs.portal(portal);
    }
  }
  // ---- Hosts from DNS: nameservers and the reverse DNS name of the site's server ----
  // With a homepage: both. Without one (blocked by a bot check, as Cloudflare does for Lovable's
  // sites, or down): only the reverse name of the domain's address, which still names the host.
  {
    let host = domain;
    if (home) {
      try {
        host = new URL(home.url).hostname;
      } catch { /* keep the domain */ }
    }
    // www. pointing elsewhere (CNAME) is a platform or CDN, read from the CNAME already.
    const viaCname = host === `www.${domain}` && Boolean(www);
    const [servers, ips] = await Promise.all([READS_NS && home ? dns.ns(domain) : [], READS_PTR && !viaCname ? dns.a(host) : []]);
    matchNs(servers, domain, ev);
    if (ips[0]) {
      const name = await dns.ptr(ips[0]);
      if (name) matchPtr(name, ips[0], host, ev);
    }
  }
  // Newer HubSpot DKIM selectors carry the portal id: hs1-<portal>._domainkey
  if (hs.mainPortal && !hs.products.has('email')) hs.dkim([await dns.cname(`hs1-${hs.mainPortal}._domainkey.${domain}`)], ev);
  if (hs.products.has('cms')) ev.add('hubspot', 'cms', www && /hscoscdn|hs-sites/.test(www) ? `www.${domain} points to ${www}: the site is hosted on HubSpot` : 'The site is hosted on HubSpot (see HubSpot CMS)');

  const tools = ev.tools;
  if (!tools.length) return null;

  const row = emptyRow();
  const byCategory = (c: Category) => tools.filter((t) => CATEGORY.get(t) === c).join(' ');
  Object.assign(row, {
    domain,
    tools: tools.join(' '),
    ...Object.fromEntries(CATEGORIES.map((c) => [c, byCategory(c)])),
    evidence: ev.toString(),
    details: ev.detailString(),
    generator: gens.join(' | ').slice(0, 120),
    hubspot_portal: hs.mainPortal,
    hubspot_region: hs.products.size ? hs.region : '',
    hubspot_products: HUBSPOT_PRODUCTS.filter((p) => hs.products.has(p)).join(' '),
    dns_error: apex.error ?? '',
  } satisfies Partial<Row>);

  if (home) {
    const page = home;
    const { primary, all } = withinTime('languages', () => detectLanguages(page));
    row.lang = primary;
    row.languages = all.join(' ');
    row.multilingual = all.length >= 2 ? 'yes' : 'no';
    row.title = withinTime('title', () => pageTitle(page.html));
    row.final_url = home.url;
    // Redirected to an unrelated site (parked domain, marketplace)? supertext.ch → supertext.com is fine.
    const finalLabel = hostOf(home.url).split('.').slice(-2)[0];
    row.offsite = finalLabel && finalLabel !== label ? hostOf(home.url) : '';
    const read: { html: string; url: string; where: 'home' | 'imprint' }[] = [{ html: home.html, url: home.url, where: 'home' }];
    if (deps.findUid) {
      const id = await findIdentity(home, deps.fetchSite, domain);
      if (id.uid) {
        row.uid = formatUid(id.uid);
        row.match = 'uid';
      }
      row.imprint_names = id.names.map(formatCandidate).join('; ');
      read.push(...id.pages.map((p) => ({ ...p, where: 'imprint' as const })));
    }
    // Redirected to another site: its credits aren't this domain's.
    const agency = row.offsite ? null : withinTime('agency credits', () => findAgency(domain, read));
    if (agency) {
      row.agency = agency.name;
      row.agency_url = agency.url;
      row.agency_detail = agency.detail;
    }
  }
  return row;
}

/** Akeneo Cloud instance names from certificate logs, keyed by the label a domain would have. */
export async function loadAkeneoCt(crtSh: string, fetchFn: typeof fetch): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const stop = new Set(['onboarder', 'onboard', 'supplier', 'suppliers', 'fournisseur', 'prod', 'production', 'dev', 'demo', 'test',
    'staging', 'sandbox', 'training', 'support', 'middleware', 'master', 'preprod', 'presales', 'cloud', 'akeneo', 'serenity', 'portal',
    'retailer', 'release', 'duplic']);
  try {
    const res = await fetchFn(`${crtSh}/?q=${encodeURIComponent('%.cloud.akeneo.com')}&output=json`, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) return map;
    const rows = (await res.json()) as { name_value: string }[];
    const names = new Set(rows.flatMap((r) => String(r.name_value).split('\n')).map((n) => n.trim().toLowerCase().replace(/^\*\./, '')));
    for (const name of names) {
      const parts = name.split('.');
      if (parts.length !== 4 || /demo|training|test|sandbox|support/.test(name)) continue;
      const instance = parts[0];
      for (const key of new Set([instance, instance.split('-')[0]])) {
        if (key.length >= 4 && !stop.has(key) && !map.has(key)) map.set(key, instance);
      }
    }
  } catch {
    // Certificate logs are a bonus signal; the scan goes on without them.
  }
  return map;
}

/**
 * Normalises one input line (a zone file line, a CSV row like "1,example.ch" or a URL) to a
 * registrable domain under one of `tlds` (example.ch, example.co.uk), or null. Subdomains are
 * reduced to the registrable domain (see countries.ts).
 */
export function normalizeDomain(line: string, tlds: readonly string[] = COUNTRY_TLDS): string | null {
  const text = line.trim();
  if (!text || text.startsWith(';') || text.startsWith('#') || text.startsWith('$')) return null;
  const token = text.split(/[\s,;\t]+/).find((t) => t.includes('.')) ?? '';
  let host = token.toLowerCase();
  try {
    if (/^[a-z]+:\/\//.test(host)) host = new URL(host).hostname;
  } catch {
    return null;
  }
  host = host.replace(/^\*\./, '').replace(/\.$/, '').replace(/\/.*$/, '');
  return splitHost(host, tlds)?.domain ?? null;
}
