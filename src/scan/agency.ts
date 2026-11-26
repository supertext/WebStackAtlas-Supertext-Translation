import { decodeEntities, nameRelatesToLabel, pageText } from './company.js';

/**
 * The web agency behind a site, from what the site says about it: a credit in the footer
 * ("Webdesign by Muster AG", linked), a credit on the imprint ("Konzept und Realisation: Muster AG"),
 * an HTML comment ("<!-- developed by muster.ch -->") or a designer meta tag. One agency often looks
 * after many sites, so the Agencies view counts sites per agency.
 *
 * Only credits count: hosting, photos, texts, translations and the platform itself ("Powered by
 * WordPress") don't, and neither does the site's own company.
 */

export interface Agency {
  /** As the site names it ("Muster AG"); the domain when there is no name. */
  name: string;
  /** The agency's registrable domain ("muster.ch") when the credit links or names it. */
  url: string;
  /** Where it was found, for people ("Footer credit on https://…: Webdesign by Muster AG"). */
  detail: string;
}

// The words of a credit, in German, French, Italian and English.
const CREDIT_WORD = String.raw`(?:web\s?design|webseite|website|internetauftritt|homepage|site(?:\s+(?:web|internet))?|design(?:ed)?|gestaltung|gestaltet|konzept(?:ion)?|realisation|realisierung|realisiert|réalisation|réalisé(?:e)?|realizzazione|realizzato|umsetzung|umgesetzt|programmierung|programmiert|entwicklung|entwickelt|développement|développé|conception|conçu|sviluppo|sviluppato|made|created|crafted|built|developed|erstellt|webagentur|agentur|agence|agenzia)`;
/** Text before a link that makes the link a credit: "Webdesign:", "Realisiert von", "Made with ♥ by". */
const MORE = String.raw`(?:\s*(?:&|\+|,|und|and|et|e)\s*${CREDIT_WORD})*`;
const LOVE = String.raw`(?:\s+(?:with|mit|avec|con)\s+(?:♥|❤️?|love|liebe|amour|passion|herz|amore)\s*)?`;
const BY = String.raw`(?:by|von|durch|par|da|from|bei)`;
const BEFORE_RE = new RegExp(String.raw`\b${CREDIT_WORD}${MORE}${LOVE}\s*(?:\b${BY}\b\s*[:\-–—]?|[:|]|\s[\-–—]|\s/)\s*$`, 'i');
/** A link whose own text is the credit: "Webdesign by Muster", "Website: Muster". */
const IN_LINK_RE = new RegExp(String.raw`^${CREDIT_WORD}${MORE}${LOVE}\s*(?:\b${BY}\b\s*:?|:|\s[\-–—|])\s*(.{2,80})$`, 'i');
/** "Webdesign: Muster AG" in plain text (the imprint). */
const TEXT_RE = new RegExp(String.raw`(?:^|\n)[^\n]{0,20}?\b${CREDIT_WORD}${MORE}${LOVE}\s*(?:\b${BY}\b\s*:?|:)\s*([^\n]{2,80})`, 'gi');
/** Credits that aren't about building the site. */
const NOT_AGENCY_RE = /\b(?:hosting|hosted|gehostet|hébergement|hébergeur|hébergé|server|fotos?|fotografie|photos?|photographie|bilder|images?|illustrations?|texte?|redaktion|rédaction|übersetzung|translation|traduction|traduzione|newsletter|cookie|datenschutz|icons?|fonts?|schrift)\b/i;
/** The platform, social networks, hosts, stock images and services: never the agency. */
const IGNORE = new Set(('wordpress.org wordpress.com typo3.org typo3.com drupal.org joomla.org contao.org craftcms.com umbraco.com neos.io ' +
  'shopify.com wix.com wixsite.com jimdo.com jimdosite.com squarespace.com webflow.com webflow.io weebly.com strikingly.com hubspot.com ' +
  'google.com google.ch facebook.com instagram.com linkedin.com twitter.com x.com youtube.com xing.com tiktok.com pinterest.com vimeo.com ' +
  'apple.com microsoft.com github.com elementor.com themeforest.net envato.com wpengine.com cloudflare.com w3.org creativecommons.org ' +
  'hostpoint.ch cyon.ch infomaniak.com infomaniak.ch metanet.ch hostinger.com strato.de ionos.de ionos.com gandi.net godaddy.com one.com ' +
  'unsplash.com shutterstock.com istockphoto.com freepik.com flaticon.com fontawesome.com adobe.com pexels.com ' +
  'mailchimp.com cookiebot.com onetrust.com usercentrics.com cookieyes.com borlabs.io complianz.io matomo.org supertext.ch supertext.com ' +
  'apple.co google.de maps.google.com goo.gl bit.ly').split(' '));
const TWO_LEVEL = new Set(['co.uk', 'com.au', 'co.nz', 'com.br', 'co.jp', 'co.at', 'or.at']);
/** Names that look like an agency (for the author meta tag, which is usually the site's owner). */
const AGENCY_WORDS = /(?:agentur|agency|agence|agenzia)|\b(?:digital|media|medien|design|web|studio|interactive|werbe\w*|kommunikation|communication|lab|solutions)\b/i;

/** The registrable domain of a host ("www.muster.ch" → "muster.ch"). */
export function registrable(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.');
  if (parts.length < 2) return '';
  const two = parts.slice(-2).join('.');
  return TWO_LEVEL.has(two) && parts.length >= 3 ? parts.slice(-3).join('.') : two;
}

const clean = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** A name as the credit gives it: no trailing punctuation, ©, "with ♥" or year. */
function tidyName(s: string): string {
  return s.replace(/[|•·,;.:!–—-]+\s*$/u, '').replace(/^\s*[:\-–—|]+\s*/u, '').replace(/\s*\(?\b(?:19|20)\d{2}\)?\s*$/, '').trim().slice(0, 80);
}

/** Is this the site itself (or its group)? */
function isOwn(name: string, url: string, siteDomain: string): boolean {
  const label = siteDomain.split('.')[0];
  if (url && (url === siteDomain || url.split('.')[0] === label)) return true;
  return !!name && nameRelatesToLabel(name, label);
}

/** The agency credited in one page, or null. `pageUrl` resolves relative links and says where it was found. */
export function agencyInPage(html: string, siteDomain: string, pageUrl: string, where: 'home' | 'imprint'): Agency | null {
  const page = html.slice(0, 600_000);
  const place = where === 'home' ? 'Footer credit' : 'Credit on the imprint';
  // 1. A linked credit: the best signal (the link gives the agency's domain).
  for (const m of page.matchAll(/<a\b([^>]*)>([\s\S]{0,600}?)<\/a>/gi)) {
    const href = /\bhref\s*=\s*["']([^"']{1,500})["']/i.exec(m[1])?.[1];
    if (!href || /^(?:#|mailto:|tel:|javascript:)/i.test(href)) continue;
    let url: string;
    try {
      const u = new URL(decodeEntities(href), pageUrl);
      if (!/^https?:$/.test(u.protocol)) continue;
      url = registrable(u.hostname);
    } catch {
      continue;
    }
    if (!url || IGNORE.has(url) || IGNORE.has(url.replace(/^www\./, ''))) continue;
    const inner = clean(m[2]);
    const alt = /\b(?:alt|title)\s*=\s*["']([^"']{1,100})["']/i.exec(m[2])?.[1] ?? /\btitle\s*=\s*["']([^"']{1,100})["']/i.exec(m[1])?.[1] ?? '';
    const start = m.index ?? 0;
    const before = clean(page.slice(Math.max(0, start - 400), start)).slice(-70);
    let name = '';
    let credit = '';
    const own = IN_LINK_RE.exec(inner);
    if (own && !NOT_AGENCY_RE.test(inner)) {
      name = tidyName(own[1]);
      credit = inner;
    } else if (BEFORE_RE.test(before) && !NOT_AGENCY_RE.test(before.slice(-45))) {
      name = tidyName(inner || clean(alt));
      credit = `${before.slice(-40).trim()} ${inner || clean(alt) || url}`.trim();
    } else continue;
    if (!name || name.length < 2) name = url;
    if (isOwn(name, url, siteDomain)) continue;
    return { name, url, detail: `${place} on ${pageUrl}: "${credit.slice(0, 90)}" → ${url}` };
  }
  // 2. An HTML comment: "<!-- Design & development by Muster AG, muster.ch -->".
  for (const m of page.matchAll(/<!--([\s\S]{0,400}?)-->/g)) {
    const text = m[1].replace(/\s+/g, ' ').trim();
    if (/\b(?:plugin|theme|module|extension|tracking|cookie|analytics|seo|cache|optimi[sz]ed|generated|google|typo3 cms)\b/i.test(text)) continue;
    const c = /\b(?:design(?:ed)?|developed|reali[sz]ed|made|created|programmed|umsetzung|realisation|realisiert|entwickelt|programmiert|réalisé|développé)\b[^.]{0,30}?\b(?:by|von|durch|par)\s+([^<>\n]{2,80})/i.exec(text);
    if (!c) continue;
    const domain = /\b((?:[a-z0-9-]+\.)+[a-z]{2,})\b/i.exec(c[1])?.[1];
    const url = domain ? registrable(domain) : '';
    const name = tidyName(c[1].replace(/\s*[-–|,(]\s*(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\S*.*$/i, '')) || url;
    if (!name || (url && IGNORE.has(url)) || isOwn(name, url, siteDomain)) continue;
    return { name, url, detail: `HTML comment on ${pageUrl}: "${text.slice(0, 90)}"` };
  }
  // 3. Plain text: "Konzept und Realisation: Muster AG" (mostly on the imprint).
  const text = pageText(page);
  for (const m of text.matchAll(TEXT_RE)) {
    const line = m[0].trim();
    if (NOT_AGENCY_RE.test(line)) continue;
    const name = tidyName(m[1].split(/\s{2,}|,\s/)[0]);
    // A company or agency name, not a sentence.
    if (!/\b(?:AG|GmbH|SA|Sàrl|Sarl|Sagl|Ltd)\b/.test(name) && !AGENCY_WORDS.test(name)) continue;
    if (name.split(' ').length > 7 || isOwn(name, '', siteDomain)) continue;
    const domain = /\b((?:[a-z0-9-]+\.)+(?:ch|li|com|net|de|at|io|agency|swiss))\b/i.exec(name)?.[1];
    return { name: name.replace(/\s*\(?(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\)?\s*$/i, '') || name, url: domain ? registrable(domain) : '', detail: `${place} on ${pageUrl}: "${line.slice(0, 90)}"` };
  }
  // 4. Meta tags: designer and web_author always name the builder; author only when it sounds like an agency.
  for (const m of page.slice(0, 50_000).matchAll(/<meta\b[^>]*>/gi)) {
    const kind = /\bname\s*=\s*["']?(designer|web_author|author)["'\s>]/i.exec(m[0])?.[1].toLowerCase();
    const content = /\bcontent\s*=\s*["']([^"']{2,100})["']/i.exec(m[0])?.[1];
    if (!kind || !content) continue;
    const name = tidyName(clean(content));
    if (kind === 'author' && !AGENCY_WORDS.test(name)) continue;
    const domain = /\b((?:[a-z0-9-]+\.)+[a-z]{2,})\b/i.exec(name)?.[1];
    const url = domain ? registrable(domain) : '';
    if (isOwn(name, url, siteDomain) || (url && IGNORE.has(url))) continue;
    return { name, url, detail: `Meta tag ${kind} on ${pageUrl}: "${name}"` };
  }
  return null;
}

/** The agency from the homepage, else from the imprint and contact pages. */
export function findAgency(siteDomain: string, pages: { html: string; url: string; where: 'home' | 'imprint' }[]): Agency | null {
  for (const p of pages) {
    const found = agencyInPage(p.html, siteDomain, p.url, p.where);
    if (found) return found;
  }
  return null;
}

/** The key the Agencies view groups by: the agency's domain, else its name in lower case. */
export const agencyKey = (row: { agency?: string; agency_url?: string }) => (row.agency_url || (row.agency ?? '').toLowerCase()).trim();
