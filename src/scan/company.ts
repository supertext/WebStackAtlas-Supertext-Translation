import type { Page } from './fingerprints.js';
import type { SiteFetcher } from './http.js';
import { withinTime } from './guard.js';

// ---------------------------------------------------------------------------------
// Languages
// ---------------------------------------------------------------------------------

// Every ISO 639-1 language code (ISO 639-2 registration authority, Library of Congress): a site that declares one
// (<html lang>, hreflang, Content-Language) means it, so any of them counts there.
const ISO_639_1 = new Set(('aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu').split(' '));
// A link to /fr/ is only a guess: two-letter paths are often something else (/id/123, /hr/ for human resources,
// /uk/ or /ca/ for a country, /in/, /me/, /my/, /ms/, /pa/, /sa/, /se/, /tv/), so paths count only for these.
const PATH_LANGS = new Set(['de', 'fr', 'it', 'en', 'rm', 'es', 'pt', 'nl', 'pl', 'tr', 'ru', 'zh', 'ja', 'ar', 'ko', 'hi', 'sv', 'da', 'fi', 'nb', 'nn', 'cs', 'sk', 'sl', 'hu', 'ro', 'bg', 'el', 'lt', 'lv', 'et', 'ga', 'lb', 'he', 'th', 'vi', 'fa', 'zu']);
/** Languages a declaration may name (for tests and the docs). */
export const DECLARED_LANGS = ISO_639_1;

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const sameSite = (host: string, base: string) => {
  const h = host.replace(/^www\./, '');
  return h === base || h.endsWith(`.${base}`);
};

/** The declared language and every language the site links to: any ISO 639-1 code in hreflang or <html lang>, a shorter list for /fr/ style paths. */
export function detectLanguages(page: Page): { primary: string; all: string[] } {
  const { html } = page;
  const primary = (/<html[^>]*\blang=["']?([a-zA-Z]{2})/i.exec(html)?.[1] ?? (page.headers['content-language'] ?? '').slice(0, 2)).toLowerCase();
  const langs = new Set<string>();
  if (ISO_639_1.has(primary)) langs.add(primary);
  for (const m of html.matchAll(/hreflang=["']?([a-zA-Z]{2})(?:[-_][a-zA-Z]{2})?["'\s>]/gi)) {
    const l = m[1].toLowerCase();
    if (ISO_639_1.has(l)) langs.add(l);
  }
  const base = hostOf(page.url);
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    let u: URL;
    try {
      u = new URL(m[1], page.url);
    } catch {
      continue;
    }
    if (!sameSite(u.hostname, base)) continue;
    const seg = /^([a-z]{2})(?:[-_][a-z]{2})?$/.exec(u.pathname.split('/')[1]?.toLowerCase() ?? '')?.[1];
    if (seg && PATH_LANGS.has(seg)) langs.add(seg);
  }
  return { primary, all: [...langs].sort() };
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', ndash: '–', mdash: '—', raquo: '»', laquo: '«', copy: '©', reg: '®',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à',
  acirc: 'â', ccedil: 'ç', ocirc: 'ô', icirc: 'î', iuml: 'ï', ugrave: 'ù', ucirc: 'û', Eacute: 'É', Egrave: 'È', Agrave: 'À', rsquo: '’', lsquo: '‘',
};
export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m;
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  });
}

export function pageTitle(html: string): string {
  return decodeEntities(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 150);
}

// ---------------------------------------------------------------------------------
// UID (CHE number)
// ---------------------------------------------------------------------------------

/** UID check digit: weights 5,4,3,2,7,6,5,4 over the first 8 digits, mod 11 (10 is never issued). */
export function validUid(digits: string): boolean {
  if (!/^\d{9}$/.test(digits)) return false;
  const w = [5, 4, 3, 2, 7, 6, 5, 4];
  const check = (11 - (w.reduce((sum, wi, i) => sum + wi * Number(digits[i]), 0) % 11)) % 11;
  return check !== 10 && check === Number(digits[8]);
}

export const formatUid = (d: string) => `CHE-${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;

/** Valid CHE numbers in a page, most frequent first. */
export function findUids(html: string): string[] {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ');
  const counts = new Map<string, number>();
  for (const m of text.matchAll(/CHE[\s\-–.]*(\d{3})[\s.'’]*(\d{3})[\s.'’]*(\d{3})/gi)) {
    const d = m[1] + m[2] + m[3];
    if (validUid(d)) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d);
}

const IMPRINT = /impress|imprint|mentions[-_\s]*l[ée]gales|note[-_\s]*legali|colophon/i;
const LEGAL = /legal|rechtlich/i;
const CONTACT = /kontakt|contact|contatt|about|ueber[-_]uns|uber[-_]uns|über[-_\s]uns|a-propos|chi-siamo/i;
const PRIVACY = /datenschutz|privacy|confidentialit|protection[-_\s]des[-_\s]donn|protezione[-_\s]dei[-_\s]dati|agb|terms/i;

/** Same-site links that probably carry the imprint, best first (at most 3). */
export function legalLinks(page: Page): string[] {
  return typedLegalLinks(page).map((l) => l.href);
}

type LinkKind = 'legal' | 'contact' | 'privacy';

function typedLegalLinks(page: Page): { href: string; kind: LinkKind }[] {
  const base = hostOf(page.url);
  const legal: string[] = [];
  const contact: string[] = [];
  const privacy: string[] = [];
  for (const m of page.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    let u: URL;
    try {
      u = new URL(m[1], page.url);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u.hostname, base)) continue;
    const hay = `${u.pathname} ${m[2].replace(/<[^>]+>/g, ' ')}`;
    // "/legal/datenschutz" is the privacy page; "Impressum & Datenschutz" the imprint.
    if (IMPRINT.test(hay)) legal.push(u.href);
    else if (PRIVACY.test(hay)) privacy.push(u.href);
    else if (LEGAL.test(hay)) legal.push(u.href);
    else if (CONTACT.test(hay)) contact.push(u.href);
  }
  const seen = new Set<string>();
  const out: { href: string; kind: LinkKind }[] = [];
  for (const [list, kind] of [[legal, 'legal'], [contact, 'contact'], [privacy, 'privacy']] as const) {
    for (const href of list) if (!seen.has(href)) { seen.add(href); out.push({ href, kind }); }
  }
  return out.slice(0, 3);
}

// ---------------------------------------------------------------------------------
// Legal names from the imprint ("Muster Informatik AG, Bahnhofstrasse 1, 8001 Zürich")
// ---------------------------------------------------------------------------------

/** A company name with a Swiss legal form, as a site writes it, and the town that follows it. */
export interface NameCandidate {
  name: string;
  zip: string;
  town: string;
}

// Legal forms as sites write them (German, French, Italian, English).
const FORM = String.raw`(?:AG|SA|S\.A\.|GmbH|Sàrl|Sarl|SARL|S\.à\s?r\.l\.|S\.a\.r\.l\.|Sagl|Ltd\.?|Genossenschaft|Stiftung|Fondation|Fondazione|Verein|Association|Société coopérative|Società cooperativa|KlG|& Co\.? KG)`;
// Bounded, and the name starts where a word starts: on a page cut inside a long base64 blob (weyrich.lu,
// 18 Nov 2026: 572'000 characters without a space) an unbounded word made the search quadratic, hours of CPU.
const WORD = String.raw`[\p{Lu}0-9][\p{L}\p{N}&'’.+\-]{0,40}`;
const WORD_START = String.raw`(?<![\p{L}\p{N}&'’.+\-])`;
const JOIN = String.raw`(?:und|et|e|de|du|des|di|della|von|van|der|für|pour|per|la|le|les|&|\+|-)`;
const NAME_RE = new RegExp(String.raw`${WORD_START}(${WORD}(?:[ \t]+(?:${WORD}|${JOIN})){0,6})[ \t]*,?[ \t]+(${FORM})(?![\p{L}\p{N}])`, 'gu');
const NEXT_FORM_RE = new RegExp(String.raw`[ \t](?:${FORM})(?![\p{L}\p{N}])`, 'u');
const ADDRESS_RE = /\b([1-9]\d{3})[ \t]+(\p{Lu}[\p{L}.' -]{1,30}?)(?=[\n,;|·]|$| {2,}|(?<=\p{L}{3})\.(?=\s|$)|\s+(?:Tel|Phone|T\b|E-?Mail|Fax|www|Schweiz|Switzerland|Suisse|Svizzera))/u;
// Words that come before a name in footers and imprints, never part of it.
const NOISE = new Set(('copyright alle rechte vorbehalten all rights reserved tous droits réservés tutti i diritti riservati impressum imprint ' +
  'herausgeberin herausgeber betreiberin betreiber verantwortlich verantwortlich für den inhalt inhaber inhaberin firma firmenname name ' +
  'kontakt contact contatto adresse address anschrift editeur éditeur editore responsable mentions légales note legali powered by ' +
  'design made realisation realisierung webdesign website webseite site sitz siège sede eine ein die der das ist a is the une un by von').split(' '));

export function pageText(html: string): string {
  return decodeEntities(html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|td|th|tr|h[1-6]|address|dd|dt|section|footer|span)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n[ \n]*/g, '\n');
}

/** Drops leading words that aren't part of the name ("© 2026", "Herausgeber:"). */
function trimName(words: string[]): string[] {
  let i = 0;
  for (let j = 0; j < words.length; j++) {
    const w = words[j].toLowerCase().replace(/[:©®|]/g, '');
    if (!w || NOISE.has(w) || /^\d{4}(?:[-–]\d{2,4})?$/.test(w) || /:$/.test(words[j])) i = j + 1;
  }
  return words.slice(i);
}

// A role in front of a name, on its line or the line above: the web agency, the host, an auditor or a partner, not the owner.
const ROLE_RE = /\b(?:design|webdesign|gestaltung|layout|frontend|backend|navigation|realisation|realisierung|réalisation|realizzazione|umsetzung|programmierung|programmation|entwicklung|développement|sviluppo|conception|konzept|projektleitung|technische|technique|hosting|gehostet|hébergement|hébergeur|hosted|agentur|agence|agency|webagentur|powered|made|created|crafted|built|fotos?|fotografie|photos?|photographie|bilder|images?|illustrations?|sponsor(?:en|s)?|partner(?:in|innen|s)?|wirtschaftsprüfer|revisionsstelle|revisor|organe de révision|auditor|réviseur|newsletter|versand|zahlungs\w*|payment|paiement|in zusammenarbeit)\b/i;
// Sentences that introduce a third party ("Anbieter ist die Strato AG", "Wir nutzen …").
const THIRD_PARTY_RE = /\b(?:anbieter(?:in)?|dienstleister|auftragsverarbeiter|provider|fournisseur|prestataire|fornitore|wir (?:nutzen|verwenden|setzen)|nous utilisons|utilizziamo|we use)\b/i;
// Words that name the owner: "Herausgeberin", "propriété de", "Betreiberin der Website".
const OWNER_RE = /\b(?:herausgeber(?:in)?|betreiber(?:in)?|inhaber(?:in)?|verantwortlich|propriété de|propriétaire|éditeur|exploitant|editore|titolare|operator|owner|publisher)\b/i;
// Names right after these words are the web agency, the host or a partner, not the site's owner.
const CREDIT_RE = /(?:design|webdesign|gestaltung|realisation|realisierung|réalisation|realizzazione|umsetzung|programmierung|entwicklung|développement|conception|konzept|hosting|gehostet|hébergement|hébergeur|hosted|agentur|agence|agency|powered|made|created|crafted|built|fotos?|photos?|bilder|images?|illustrations?|text(?:e)?|sponsor(?:en|s)?|partner(?:in|s)?|in zusammenarbeit|with|mit|by|par|von|di)\s*[:\-–|/]?\s*$/i;
const COPYRIGHT_RE = /(?:©|\(c\)|copyright)\s*(?:\d{4}(?:\s*[-–]\s*\d{2,4})?)?\s*[,:]?\s*$/i;

export interface LegalNameOptions {
  /** Where the page came from: the imprint and contact pages name the owner; the homepage only in its © line; the privacy page only names related to the domain. */
  source?: 'legal' | 'contact' | 'privacy' | 'home';
  /** The domain's label ("muster-informatik" for muster-informatik.ch): a name that contains it is the owner. */
  label?: string;
  max?: number;
}

/** Does the name contain the domain label, or the label the name's main word ("Bindella" for bindella.ch)? */
export function nameRelatesToLabel(name: string, label: string): boolean {
  const want = label.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (want.length < 3) return false;
  const tokens = normalizeName(name).split(' ').filter((t) => t.length >= 3 && !/^(ag|sa|gmbh|sarl|sagl|ltd|und|des|der|die|von)$/.test(t));
  return normalizeName(name).replace(/ /g, '').includes(want) || tokens.some((t) => t.length >= 4 && want.includes(t));
}

/**
 * The site owner's company name in a page, best first. Kept: names related to the domain, names in
 * the © line, and on imprint and contact pages names followed by a Swiss postcode and town. Dropped:
 * names after "Design by", "Hosting", "Partner" and the like (agencies, hosts, sponsors). At most `max`.
 */
export function legalNames(html: string, options: LegalNameOptions | number = {}): NameCandidate[] {
  const opts = typeof options === 'number' ? { max: options } : options;
  const source = opts.source ?? 'legal';
  const max = opts.max ?? 3;
  const text = pageText(html);
  const scores = new Map<string, { c: NameCandidate; score: number; order: number }>();
  let order = 0;
  for (const m of text.matchAll(NAME_RE)) {
    const words = trimName(m[1].split(/[ \t]+/));
    if (!words.length || !/\p{Lu}/u.test(words[0][0] ?? '')) continue;
    if (words.length === 1 && words[0].length < 3) continue;
    const name = `${words.join(' ')} ${m[2]}`.replace(/\s+/g, ' ').trim();
    if (name.length > 80) continue;
    // Where the name starts once the dropped words are gone, and the text just before it.
    const dropped = m[1].split(/[ \t]+/).length - words.length;
    const offsets = [...m[1].matchAll(/\S+/g)].map((w) => w.index ?? 0);
    const nameStart = (m.index ?? 0) + (offsets[dropped] ?? 0);
    const before = text.slice(Math.max(0, nameStart - 60), nameStart);
    const copyright = COPYRIGHT_RE.test(before) || /(?:©|\(c\)|copyright)[^\n]{0,20}$/i.test(before);
    // The name's own line up to the name, and the line above it (a heading like "Design und Navigation").
    const lines = text.slice(Math.max(0, nameStart - 300), nameStart).split('\n');
    const sameLine = lines[lines.length - 1] ?? '';
    const prevLine = lines.length > 1 ? lines[lines.length - 2] : '';
    // The line above counts only as a heading: short, and not another company's entry.
    const heading = prevLine.length <= 90 && !NEXT_FORM_RE.test(` ${prevLine}`) ? prevLine : '';
    const owner = OWNER_RE.test(sameLine) || OWNER_RE.test(heading);
    const role = ROLE_RE.test(sameLine) || ROLE_RE.test(heading);
    const related = opts.label ? nameRelatesToLabel(name, opts.label) : false;
    // A role on the name's own line beats an owner word ("Verantwortlich für Corporate Design: Noord GmbH").
    if (!copyright && !related && (CREDIT_RE.test(before) || ROLE_RE.test(sameLine) || THIRD_PARTY_RE.test(sameLine) || (role && !owner))) continue;
    // Privacy policies name every service the site uses: only the site's own name counts there.
    if (source === 'privacy' && !related) continue;
    let after = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 160);
    // The address belongs to this name only if no other company name comes first.
    const next = after.search(NEXT_FORM_RE);
    if (next >= 0) after = after.slice(0, next);
    const addr = ADDRESS_RE.exec(after);
    if (!related && !copyright && !owner && !(source !== 'home' && addr)) continue;
    const key = normalizeName(name);
    const entry = scores.get(key) ?? { c: { name, zip: '', town: '' }, score: 0, order: order++ };
    entry.score += (related ? 10 : 0) + (owner ? 6 : 0) + (copyright ? 4 : 0) + (addr ? 3 : 0);
    if (addr && !entry.c.zip) entry.c = { name, zip: addr[1], town: addr[2].trim() };
    scores.set(key, entry);
  }
  return [...scores.values()].sort((a, b) => b.score - a.score || a.order - b.order).slice(0, max).map((e) => e.c);
}

/** For comparing names: lower case, no accents or punctuation, legal forms written one way. */
export function normalizeName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\bs\.\s?a\.\s?r\.\s?l\.?|\bs\.\s?a\s?r\.\s?l\.?/g, 'sarl')
    .replace(/\bs\.\s?a\.?(?=\s|$)/g, 'sa')
    .replace(/&/g, ' und ')
    .replace(/[^a-z0-9]+/g, ' ').trim()
    // "Die Schweizerische Post AG" is written "Schweizerische Post AG" just as often.
    .replace(/^(?:die|der|das|la|le|les|l|il|the) /, '');
}

/** "Muster AG (8001 Zürich)" for the CSV, and back. */
export const formatCandidate = (c: NameCandidate) => (c.zip ? `${c.name} (${c.zip} ${c.town})` : c.name);
export function parseCandidates(cell: string): NameCandidate[] {
  return cell.split('; ').filter(Boolean).map((part) => {
    const m = /^(.*?) \((\d{4}) ([^)]+)\)$/.exec(part);
    return m ? { name: m[1], zip: m[2], town: m[3] } : { name: part, zip: '', town: '' };
  });
}

/** What the site says about its company: the CHE number, or else the legal names on its pages. */
export interface Identity {
  uid: string | null;
  names: NameCandidate[];
  /** The imprint and contact pages read on the way (the agency credit is often there). */
  pages: { html: string; url: string }[];
}

/**
 * The CHE number from the homepage, or else from the imprint, contact or privacy page; otherwise the
 * owner's legal names from the imprint, the contact page and the homepage's © line (not the privacy
 * page: it names every third party the site uses).
 */
export async function findIdentity(home: Page, fetchSite: SiteFetcher, domain?: string): Promise<Identity> {
  const onHome = withinTime('CHE number', () => findUids(home.html))[0];
  if (onHome) return { uid: onHome, names: [], pages: [] };
  const label = (domain ?? hostOf(home.url)).split('.').slice(-2)[0] ?? '';
  // Redirected to another site (a parent brand, a school, a parked page): its names aren't this domain's.
  const finalLabel = hostOf(home.url).split('.').slice(-2)[0] ?? '';
  if (domain && !finalLabel.includes(label) && !label.includes(finalLabel)) return { uid: null, names: [], pages: [] };
  const pages: { html: string; source: 'legal' | 'contact' | 'privacy' | 'home' }[] = [];
  const read: { html: string; url: string }[] = [];
  for (const link of withinTime('legal links', () => typedLegalLinks(home))) {
    const page = await fetchSite(link.href);
    if (!page) continue;
    if (link.kind !== 'privacy') read.push({ html: page.html, url: page.url });
    const uid = withinTime('CHE number', () => findUids(page.html))[0];
    if (uid) return { uid, names: [], pages: read };
    pages.push({ html: page.html, source: link.kind });
  }
  const seen = new Set<string>();
  const names: NameCandidate[] = [];
  for (const { html, source } of [...pages, { html: home.html, source: 'home' as const }]) {
    for (const c of withinTime('legal names', () => legalNames(html, { source, label }))) {
      const key = normalizeName(c.name);
      if (!seen.has(key)) {
        seen.add(key);
        names.push(c);
      }
    }
  }
  return { uid: null, names: names.slice(0, 3), pages: read };
}

/** The CHE number only (see findIdentity). */
export async function findUid(home: Page, fetchSite: SiteFetcher): Promise<string | null> {
  return (await findIdentity(home, fetchSite)).uid;
}

// ---------------------------------------------------------------------------------
// Zefix (the Swiss commercial register)
// ---------------------------------------------------------------------------------

export interface Company {
  company: string;
  legal_form: string;
  seat: string;
  zip: string;
  reg_status: string;
  /** What the register says about size: "≤10 FTE (no auditor)", "Big Four auditor", "audited", … */
  size_hint: string;
  /** "2019-03-13" (entered in the register), "before 2016" (older than the online gazette), or empty. */
  founded: string;
  /** Share capital as last published, "CHF 100'000". */
  capital: string;
  auditor: string;
  branches: string;
  /** Companies it has taken over, "; "-separated. */
  taken_over: string;
  purpose: string;
  register_url: string;
}

// Legal form ids (Zefix legalForm.json): 1 sole proprietorship, 2 general partnership, 3 AG, 4 GmbH,
// 5 cooperative, 6 association, 7 foundation, 8 public-law institution, 9 branch, 10 limited partnership,
// 11 branch of a foreign company, 12 partnership limited by shares.
const AUDITABLE = new Set([3, 4, 5, 12]);
const BIG_FOUR = /pricewaterhousecoopers|\bpwc\b|\bkpmg\b|ernst\s*&\s*young|\bdeloitte\b/i;

/**
 * A size hint from the register. AG, GmbH and cooperatives may waive the audit only with at most
 * 10 full-time staff on annual average (CO art. 727a para. 2): no auditor means small. A Big Four
 * auditor points to a larger company, but isn't proof.
 */
export function sizeHint(legalFormId: number, auditors: string[]): string {
  if (legalFormId === 1) return 'sole proprietorship';
  if (legalFormId === 2 || legalFormId === 10) return 'partnership';
  if (legalFormId === 8) return 'public body';
  if (!AUDITABLE.has(legalFormId)) return '';
  if (!auditors.length) return '≤10 FTE (no auditor)';
  return auditors.some((a) => BIG_FOUR.test(a)) ? 'Big Four auditor' : 'audited';
}

interface ShabPub {
  shabDate: string;
  message?: string;
  mutationTypes?: { key: string }[];
}

const CAPITAL_RE = /(?:Aktienkapital|Stammkapital|Grundkapital|Kommanditsumme|capital-actions|capital social|capitale azionario|capitale sociale)(?:\s+neu)?\s*:\s*(CHF|EUR|USD|GBP)\s*([\d'’.]+)/i;

/**
 * Founding date and share capital from the Swiss Official Gazette of Commerce entries Zefix returns
 * (online from 2016): the "new entry" publication gives the date; the latest capital figure wins.
 */
export function fromGazette(pubs: ShabPub[]): { founded: string; capital: string } {
  const sorted = [...pubs].sort((a, b) => a.shabDate.localeCompare(b.shabDate));
  const created = sorted.find((p) => (p.mutationTypes ?? []).some((t) => t.key === 'status.neu') || /\(Neueintragung\)|\(Nouvelle inscription\)|\(Nuova iscrizione\)/.test(p.message ?? ''));
  let capital = '';
  for (const p of sorted) {
    const m = CAPITAL_RE.exec(decodeEntities((p.message ?? '').replace(/<[^>]+>/g, ' ')));
    if (m) capital = `${m[1]} ${m[2].replace(/\.$/, '').replace(/\.00$/, '').replace(/’/g, "'")}`;
  }
  return { founded: created ? created.shabDate : sorted.length ? 'before 2016' : '', capital };
}

const STATUS: Record<string, string> = { EXISTIEREND: 'active', GELOESCHT: 'deleted', AUFGELOEST: 'dissolved', IN_AUFLOESUNG: 'in liquidation' };

/** Zefix client: throttled for the whole service (zefix.ch has no documented limit; be polite). */
export class Zefix {
  private nextSlot = 0;
  private forms?: Promise<Map<number, string>>;

  constructor(
    private readonly base: string,
    private readonly rps: number,
    private readonly fetchFn: typeof fetch,
  ) {}

  private async throttle() {
    const now = Date.now();
    const wait = Math.max(0, this.nextSlot - now);
    this.nextSlot = Math.max(now, this.nextSlot) + 1000 / this.rps;
    if (wait) await new Promise((r) => setTimeout(r, wait));
  }

  private async call(path: string, body?: unknown): Promise<any> {
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.throttle();
      try {
        const res = await this.fetchFn(this.base + path, {
          method: body ? 'POST' : 'GET',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(15000),
        });
        if (res.status === 404) return null;
        if (res.status === 429 || res.status >= 500) {
          await res.body?.cancel();
          await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
          continue;
        }
        if (!res.ok) return null;
        return await res.json();
      } catch {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    return null;
  }

  private legalForms() {
    this.forms ??= this.call('/legalForm.json').then(
      (list: { id: number; kurzform?: { de?: string }; name?: { de?: string } }[] | null) =>
        new Map((list ?? []).map((f) => [Number(f.id), f.kurzform?.de || f.name?.de || String(f.id)])),
    );
    return this.forms;
  }

  async byUid(uid: string): Promise<Company | null> {
    const hit = await this.call('/firm/search.json', { name: formatUid(uid), activeOnly: false, languageKey: 'en', maxEntries: 5 });
    const firm = (hit?.list ?? []).find((f: { uid: string }) => String(f.uid).replace(/\D/g, '') === uid);
    if (!firm) return null;
    // With the gazette entries (founding, capital); without them if that fails.
    const d = (await this.call(`/firm/${encodeURIComponent(firm.ehraid)}.json`))
      ?? (await this.call(`/firm/${encodeURIComponent(firm.ehraid)}/withoutShabPub.json`)) ?? firm;
    const forms = await this.legalForms();
    const auditors = (d.auditFirms ?? []).map((a: { name: string }) => String(a.name));
    const gazette = Array.isArray(d.shabPub) ? fromGazette(d.shabPub) : { founded: '', capital: '' };
    return {
      company: String(d.name ?? ''),
      legal_form: forms.get(Number(d.legalFormId)) ?? '',
      seat: String(d.legalSeat ?? ''),
      zip: String(d.address?.swissZipCode ?? ''),
      reg_status: STATUS[d.status] ?? String(d.status ?? '').toLowerCase(),
      size_hint: sizeHint(Number(d.legalFormId), auditors),
      founded: gazette.founded,
      capital: gazette.capital,
      auditor: auditors.join('; '),
      branches: d.branchOffices ? String(d.branchOffices.length) : '0',
      taken_over: (d.hasTakenOver ?? []).map((t: { name: string }) => t.name).join('; ').slice(0, 250),
      purpose: String(d.purpose ?? '').replace(/\s+/g, ' ').slice(0, 250),
      register_url: String(d.cantonalExcerptWeb ?? ''),
    };
  }

  /**
   * No CHE number on the site: a name search on the domain label, accepted only when
   * exactly one active company matches and its name starts with the label as whole words
   * ("Lehner Versand AG" for lehner-versand.ch, not "Unilube AG" for unilu.ch).
   */
  /**
   * A legal name from the site's imprint: accepted when exactly one registered company (not a
   * branch office) has exactly that name, in any of its languages. Several with the same name:
   * the one whose seat is the town in the imprint. Tries the name without its first word too
   * ("Gruppe Muster AG" when the imprint says "Gruppe Muster AG" but a stray word came first).
   */
  async uidByLegalName(candidate: NameCandidate): Promise<string | null> {
    const words = candidate.name.split(' ');
    const tries = [candidate.name, ...(words.length > 3 ? [words.slice(1).join(' ')] : [])];
    for (const name of tries) {
      const hit = await this.call('/firm/search.json', { name, activeOnly: true, languageKey: 'en', maxEntries: 30 });
      const want = normalizeName(name);
      const exact = ((hit?.list ?? []) as { name: string; uid: string; legalSeat: string; legalFormId: number }[])
        .filter((f) => Number(f.legalFormId) !== 9 && Number(f.legalFormId) !== 18 && zefixNames(String(f.name)).includes(want));
      const town = normalizeName(candidate.town);
      const pick = exact.length === 1 ? exact[0]
        : town ? exact.filter((f) => { const seat = normalizeName(String(f.legalSeat)); return seat === town || town.startsWith(seat) || seat.startsWith(town); })
          .find((_, __, all) => all.length === 1) : undefined;
      if (pick) return String(pick.uid).replace(/\D/g, '');
      if (exact.length) return null;
    }
    return null;
  }

  async uidByName(domain: string): Promise<string | null> {
    const label = domain.split('.')[0];
    if (label.length < 4 || !/^[a-z][a-z0-9-]*$/.test(label)) return null;
    const hit = await this.call('/firm/search.json', { name: label.replace(/-/g, ' '), activeOnly: true, languageKey: 'en', maxEntries: 3 });
    const list = hit?.list ?? [];
    if (list.length !== 1 || hit.hasMoreResults) return null;
    return nameMatchesLabel(String(list[0].name), label) ? String(list[0].uid).replace(/\D/g, '') : null;
  }
}

/** Zefix lists translations in brackets: "Die Schweizerische Post AG (La Poste Suisse SA) (La Posta Svizzera SA)". */
export function zefixNames(name: string): string[] {
  const parts = [name.replace(/\s*\([^)]*\)/g, ''), ...[...name.matchAll(/\(([^)]+)\)/g)].map((m) => m[1])];
  return parts.map(normalizeName).filter(Boolean);
}

export function nameMatchesLabel(name: string, label: string): boolean {
  const tokens = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const want = label.replace(/-/g, '');
  let joined = '';
  for (const t of tokens) {
    joined += t;
    if (joined === want) return true;
    if (!want.startsWith(joined)) return false;
  }
  return false;
}
