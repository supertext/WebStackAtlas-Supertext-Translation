import { emptyRow, type Row } from './detect.js';
import { CATEGORIES, CATEGORY, TOOL_IDS, type Category } from './fingerprints.js';

/**
 * A run that skips checks (subdomain probing, Akeneo certificate names) mustn't erase what an
 * earlier scan found with them: a rescan replaces the domain's result. keepSkipped carries those
 * findings over from the previous result. A finding counts as coming from a skipped check when
 * every signal for it is one (subdomain(…), cname(<subdomain>→…), ct(…)), or, for subdomain
 * probing, when every detail of it is about a page on a subdomain (a start page Common Crawl saw).
 * Findings from checks the run did make (the homepage, DNS of the domain, www) are not kept: if
 * they're gone, they're gone.
 */
export interface Skipped {
  subdomains: boolean;
  ct: boolean;
}

const KNOWN = new Set(TOOL_IDS);

/** "wordpress:generator(WordPress 6.6)+html(/wp-) mailchimp:spf" → tool → signals (signals may contain spaces). */
export function parseEvidence(evidence: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let current: string | null = null;
  let buf = '';
  const flush = () => {
    if (current) out.set(current, buf.split('+').filter(Boolean));
  };
  for (const piece of evidence.split(' ')) {
    const m = /^([a-z0-9-]+):(.*)$/.exec(piece);
    if (m && KNOWN.has(m[1])) {
      flush();
      current = m[1];
      buf = m[2];
    } else if (current) {
      buf += ' ' + piece;
    }
  }
  flush();
  return out;
}

/** "tool: detail · detail" lines → tool → the line's text after "tool: ". */
export function parseDetails(details: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of details.split('\n')) {
    const m = /^([a-z0-9-]+): (.*)$/.exec(line);
    if (m && KNOWN.has(m[1])) out.set(m[1], m[2]);
  }
  return out;
}

function skippedSignal(sig: string, skipped: Skipped): boolean {
  if (skipped.ct && sig.startsWith('ct(')) return true;
  if (!skipped.subdomains) return false;
  return sig.startsWith('subdomain(') || (sig.startsWith('cname(') && !sig.startsWith('cname(www→'));
}

/** Every detail fragment names a page on a subdomain of the domain (not the domain itself or www). */
function onlySubdomainPages(detail: string | undefined, domain: string): boolean {
  if (!detail) return false;
  const fragments = detail.split(' · ');
  return fragments.every((f) => {
    const hosts = [...f.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase());
    return hosts.length > 0 && hosts.every((h) => h !== domain && h !== `www.${domain}` && h.endsWith(`.${domain}`));
  });
}

/** The previous result's findings this run couldn't make (see above), merged into its new row. */
export function keepSkipped(prev: Row, next: Row | null, skipped: Skipped): Row | null {
  if (!skipped.subdomains && !skipped.ct) return next;
  const domain = prev.domain;
  const prevEv = parseEvidence(prev.evidence);
  const prevDetails = parseDetails(prev.details);
  const nextTools = new Set(next ? next.tools.split(' ').filter(Boolean) : []);
  const keep = [...prevEv.keys()].filter((tool) => {
    if (nextTools.has(tool)) return false;
    const signals = prevEv.get(tool) ?? [];
    if (signals.length && signals.every((s) => skippedSignal(s, skipped))) return true;
    return skipped.subdomains && onlySubdomainPages(prevDetails.get(tool), domain);
  });
  if (!keep.length) return next;

  // Nothing found this time: the previous row (its languages, title, company) with just the kept findings.
  const row: Row = next ? { ...next } : { ...emptyRow(), ...prev, tools: '', evidence: '', details: '' };
  const ev = parseEvidence(row.evidence);
  const details = parseDetails(row.details);
  for (const tool of keep) {
    ev.set(tool, prevEv.get(tool) ?? []);
    const d = prevDetails.get(tool);
    if (d) details.set(tool, d);
  }
  const tools = TOOL_IDS.filter((t) => ev.has(t));
  row.tools = tools.join(' ');
  for (const c of CATEGORIES) row[c as Category] = tools.filter((t) => CATEGORY.get(t) === c).join(' ');
  row.evidence = tools.map((t) => `${t}:${(ev.get(t) ?? []).join('+')}`).join(' ');
  row.details = tools.filter((t) => details.has(t)).map((t) => `${t}: ${details.get(t)}`).join('\n');
  return row;
}
