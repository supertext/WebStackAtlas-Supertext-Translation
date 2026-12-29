/**
 * The countries the stack scan covers, by their country-code top-level domain. Which ones are
 * imported is a setting (SuperAdmins tick them on the Lists panel; stored in scan_cache under
 * COUNTRY_SETTINGS). Switzerland and Liechtenstein are the original scope; the company register
 * (Zefix) only exists for them, so the other countries get no company data.
 *
 * A site's country is its top-level domain: a German company on .com isn't covered.
 */

export interface Country {
  /** Top-level domain, also the code used in filters (`uk` for the United Kingdom). */
  tld: string;
  name: string;
  /** Ticked until a SuperAdmin changes the choice (all of them, Remy's decision of 14 November 2026). */
  initial: boolean;
}

export const COUNTRIES: Country[] = [
  { tld: 'ch', name: 'Switzerland', initial: true },
  { tld: 'li', name: 'Liechtenstein', initial: true },
  { tld: 'de', name: 'Germany', initial: true },
  { tld: 'at', name: 'Austria', initial: true },
  { tld: 'it', name: 'Italy', initial: true },
  { tld: 'fr', name: 'France', initial: true },
  { tld: 'es', name: 'Spain', initial: true },
  { tld: 'pt', name: 'Portugal', initial: true },
  { tld: 'be', name: 'Belgium', initial: true },
  { tld: 'nl', name: 'Netherlands', initial: true },
  { tld: 'lu', name: 'Luxembourg', initial: true },
  { tld: 'dk', name: 'Denmark', initial: true },
  { tld: 'se', name: 'Sweden', initial: true },
  { tld: 'no', name: 'Norway', initial: true },
  { tld: 'fi', name: 'Finland', initial: true },
  { tld: 'is', name: 'Iceland', initial: true },
  { tld: 'pl', name: 'Poland', initial: true },
  { tld: 'cz', name: 'Czechia', initial: true },
  { tld: 'sk', name: 'Slovakia', initial: true },
  { tld: 'hu', name: 'Hungary', initial: true },
  { tld: 'si', name: 'Slovenia', initial: true },
  { tld: 'hr', name: 'Croatia', initial: true },
  { tld: 'ro', name: 'Romania', initial: true },
  { tld: 'bg', name: 'Bulgaria', initial: true },
  { tld: 'gr', name: 'Greece', initial: true },
  { tld: 'cy', name: 'Cyprus', initial: true },
  { tld: 'mt', name: 'Malta', initial: true },
  { tld: 'ee', name: 'Estonia', initial: true },
  { tld: 'lv', name: 'Latvia', initial: true },
  { tld: 'lt', name: 'Lithuania', initial: true },
  { tld: 'ie', name: 'Ireland', initial: true },
  { tld: 'uk', name: 'United Kingdom', initial: true },
];

export const COUNTRY_TLDS = COUNTRIES.map((c) => c.tld);
export const COUNTRY_NAME = new Map(COUNTRIES.map((c) => [c.tld, c.name]));
/** The countries of the Swiss company register (Zefix). */
export const SWISS = new Set(['ch', 'li']);
export const isSwiss = (domain: string) => SWISS.has(tldOf(domain));
export const tldOf = (domain: string) => domain.slice(domain.lastIndexOf('.') + 1);

/**
 * Second-level labels under which companies register (example.co.uk, example.com.pl): the
 * registrable domain then has three labels. The generic ones of each registry (Public Suffix List);
 * Poland's and Norway's many regional ones aren't listed: those domains are rare for companies.
 */
const SECOND_LEVEL: Record<string, string[]> = {
  uk: ['co', 'org', 'me', 'ltd', 'plc', 'net', 'ac', 'gov', 'sch', 'nhs', 'police'],
  at: ['co', 'or', 'gv', 'ac'],
  pl: ['com', 'net', 'org', 'info', 'biz', 'edu', 'gov'],
  pt: ['com', 'org', 'gov', 'edu', 'nome', 'publ', 'net', 'int'],
  es: ['com', 'org', 'nom', 'gob', 'edu'],
  hu: ['co', 'org', 'info', 'priv', 'sport', 'tm'],
  gr: ['com', 'org', 'net', 'edu', 'gov'],
  cy: ['com', 'org', 'net', 'ac', 'gov', 'biz', 'info'],
  mt: ['com', 'org', 'net', 'edu', 'gov'],
  ro: ['com', 'org', 'info', 'nom', 'firm', 'store', 'www'],
  hr: ['com', 'from', 'iz', 'name'],
  ee: ['com', 'org', 'pri', 'med', 'fie', 'edu', 'gov'],
  lv: ['com', 'org', 'net', 'edu', 'gov', 'id'],
  be: ['ac'],
  fr: ['gouv', 'asso', 'com'],
  it: ['gov', 'edu'],
  no: ['priv', 'co'],
  ie: ['gov'],
  se: ['org', 'pp', 'com'],
};
const SECOND = new Map(Object.entries(SECOND_LEVEL).map(([tld, labels]) => [tld, new Set(labels)]));

const LABEL = /^(?:xn--)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Splits a host into its registrable domain and the subdomain in front of it, or null when the
 * host isn't under one of `tlds` ("shop.example.co.uk" → example.co.uk + "shop").
 */
/** `tlds` for "any ending" (single-site checks): every well-formed top-level domain except the reserved ones. */
export const ANY_TLD: readonly string[] = Object.freeze(['*']);
const TLD_SHAPE = /^(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59})$/;
// Reserved for local networks, tests and documentation (RFC 2606, 6761, 6762, 7686, 8375; ICANN's .internal): never a public website.
const RESERVED_TLDS = new Set(['local', 'localhost', 'internal', 'test', 'example', 'invalid', 'onion', 'arpa', 'lan', 'home', 'corp', 'intranet', 'private', 'localdomain']);
// Under country endings we don't know the registry's rules for: the usual second-level names (co.za, com.au, org.nz).
const GENERIC_SECOND = new Set(['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'or', 'ne', 'go']);

export function splitHost(host: string, tlds: readonly string[]): { domain: string; sub: string } | null {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.');
  if (labels.length < 2) return null;
  const tld = labels[labels.length - 1];
  const any = tlds === ANY_TLD;
  if (any ? !TLD_SHAPE.test(tld) || RESERVED_TLDS.has(tld) : !tlds.includes(tld)) return null;
  const second = labels[labels.length - 2];
  const three = SECOND.has(tld) ? SECOND.get(tld)!.has(second) : any && tld.length === 2 && !COUNTRY_TLDS.includes(tld) && GENERIC_SECOND.has(second);
  if (three && labels.length < 3) return null; // "co.uk" itself
  const size = three ? 3 : 2;
  const name = labels[labels.length - size];
  if (!LABEL.test(name)) return null;
  return { domain: labels.slice(-size).join('.'), sub: labels.slice(0, -size).join('.') };
}

/** Which countries the imports keep, and how many Common Crawl domains per country outside Switzerland. */
export interface CountrySettings {
  countries: string[];
  perCountry: number;
}

export const COUNTRY_SETTINGS_KEY = 'settings:countries';
/** Common Crawl knows millions of .de domains; the database disk is shared with the CMS demos. */
export const PER_COUNTRY_DEFAULT = 50_000;
export const PER_COUNTRY_MAX = 1_000_000;

/** The stored choice, or the initial one. */
export async function readCountrySettings(store: { cacheGet(key: string): Promise<unknown> }): Promise<CountrySettings> {
  const saved = (await store.cacheGet(COUNTRY_SETTINGS_KEY).catch(() => undefined)) as Partial<CountrySettings> | undefined;
  const countries = Array.isArray(saved?.countries) ? saved.countries.filter((t) => COUNTRY_TLDS.includes(t)) : COUNTRIES.filter((c) => c.initial).map((c) => c.tld);
  const per = Number(saved?.perCountry);
  return { countries, perCountry: Number.isInteger(per) && per >= 0 && per <= PER_COUNTRY_MAX ? per : PER_COUNTRY_DEFAULT };
}
