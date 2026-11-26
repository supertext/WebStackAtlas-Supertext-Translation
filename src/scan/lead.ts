import type { Row } from './detect.js';
import { CATEGORY, CONTEXT_TOOLS, MACHINE_TRANSLATION, TOOL_NAMES } from './fingerprints.js';
import type { PluginStatus } from './plugins.js';

/**
 * How good a lead a site is for a Supertext plugin, 0–100, and why. Made of what the scan knows:
 *
 * - Plugin (up to 35): the site runs a CMS, shop or PIM Supertext has a plugin for (35); another
 *   tool with a plugin, like Mailchimp or HubSpot (15); or one with a plugin planned (10).
 * - Languages (up to 25): two languages 15, three 22, four or more 25.
 * - Translates already (up to 15): WPML, Polylang or a paid translation tool (Weglot, Smartling, …)
 *   15; machine translation only (GTranslate, the Google widget) 10.
 * - Company size (up to 20, Zefix): Big Four auditor 20, audited 15, public body 10, partnership or
 *   ≤10 FTE 4.
 * - Reach (up to 5): in Tranco's top 10,000 5, in Tranco at all 3.
 *
 * A company deleted or in liquidation scores 0; a domain redirecting to another site loses 20.
 * The score is stored with the result (so lists sort by it) and recomputed when the plugin list
 * changes (see Runner and index.ts).
 */

export interface Lead {
  score: number;
  reasons: string[];
}

const MAIN_CATEGORIES = new Set(['cms', 'ecommerce', 'pim']);
const TRANSLATING_PLUGINS = new Set(['wordpress-wpml', 'wordpress-polylang']);
const SIZE: Record<string, [number, string]> = {
  'Big Four auditor': [20, 'large company (Big Four auditor)'],
  audited: [15, 'audited company'],
  'public body': [10, 'public body'],
  partnership: [4, 'partnership'],
  '≤10 FTE (no auditor)': [4, 'small company (≤10 FTE)'],
};

const name = (id: string) => TOOL_NAMES[id] ?? id;

export function leadScore(row: Row, status: (id: string) => PluginStatus): Lead {
  const reasons: string[] = [];
  const tools = row.tools.split(' ').filter((t) => t && !CONTEXT_TOOLS.has(t));
  const regStatus = (row.reg_status ?? '').toLowerCase();
  if (['deleted', 'dissolved', 'in liquidation'].includes(regStatus)) return { score: 0, reasons: [`company ${regStatus} in the commercial register`] };

  let score = 0;
  // Plugin
  const live = tools.filter((t) => status(t) === 'live');
  const liveMain = live.filter((t) => MAIN_CATEGORIES.has(CATEGORY.get(t) ?? ''));
  const planned = tools.filter((t) => status(t) === 'planned');
  if (liveMain.length) {
    score += 35;
    reasons.push(`plugin for ${liveMain.map(name).join(', ')}`);
  } else if (live.length) {
    score += 15;
    reasons.push(`plugin for ${live.map(name).join(', ')}`);
  } else if (planned.length) {
    score += 10;
    reasons.push(`plugin planned for ${planned.map(name).join(', ')}`);
  }

  // Languages
  const langs = (row.languages ?? '').split(' ').filter(Boolean);
  const langPoints = langs.length >= 4 ? 25 : langs.length === 3 ? 22 : langs.length === 2 ? 15 : 0;
  if (langPoints) {
    score += langPoints;
    reasons.push(`${langs.length} languages (${langs.join(' ')})`);
  }

  // Translates already
  const paid = tools.filter((t) => TRANSLATING_PLUGINS.has(t) || (CATEGORY.get(t) === 'translation' && !MACHINE_TRANSLATION.has(t)));
  const machine = tools.filter((t) => MACHINE_TRANSLATION.has(t));
  if (paid.length) {
    score += 15;
    reasons.push(`translates with ${paid.map(name).join(', ')}`);
  } else if (machine.length) {
    score += 10;
    reasons.push(`machine-translates with ${machine.map(name).join(', ')}`);
  }

  // Company size
  const size = SIZE[row.size_hint ?? ''];
  if (size) {
    score += size[0];
    reasons.push(size[1]);
  }

  // Reach
  const tranco = Number(row.tranco_rank) || 0;
  if (tranco > 0 && tranco <= 10_000) {
    score += 5;
    reasons.push('Tranco top 10,000');
  } else if (tranco > 0) {
    score += 3;
    reasons.push('in Tranco');
  }

  if (row.offsite) {
    score = Math.max(0, score - 20);
    reasons.push(`redirects to ${row.offsite}`);
  }
  return { score: Math.min(100, score), reasons };
}

/** Writes the score into the row; true when it changed. */
export function applyLead(row: Row, status: (id: string) => PluginStatus): boolean {
  const lead = leadScore(row, status);
  const score = String(lead.score);
  const reasons = lead.reasons.join('; ');
  if (row.lead_score === score && row.lead_reasons === reasons) return false;
  row.lead_score = score;
  row.lead_reasons = reasons;
  return true;
}
