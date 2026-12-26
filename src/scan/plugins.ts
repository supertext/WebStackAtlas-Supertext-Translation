/**
 * Which integrations Supertext has a plugin for, as integrations.supertext.com lists them:
 * - live: the plugin exists ("tile integration")
 * - planned: in development or planned next ("tile integration planned")
 * - request: on the roadmap, can be requested ("chip request")
 * Read from the integrations page at start-up and once a day; until then, and when the page
 * can't be read, the snapshot below (26 December 2026) applies.
 */
export type PluginStatus = 'live' | 'planned' | 'request';

/** Where visitors find the integrations (links always point here, also when the page is read from a stand-in). */
export const INTEGRATIONS_PAGE = 'https://integrations.supertext.com/en/integrations';

const SNAPSHOT_LIVE = [
  'adobe-experience-manager', 'apostrophecms', 'contao', 'craft-cms', 'directus', 'django-cms', 'drupal', 'ghost', 'grav', 'hubspot',
  'joomla', 'magnolia', 'neos', 'orchard-core', 'payload-cms', 'silverstripe', 'strapi', 'typo3', 'umbraco', 'wagtail',
  'wordpress-polylang', 'wordpress-wpml', 'kentico', 'akeneo-pim', 'atropim', 'pimcore', 'magento', 'prestashop', 'shopify', 'adobe-indesign',
  'adobe-illustrator', 'coreldraw', 'microsoft-365', 'claude-chatgpt-and-copilot',
];
const SNAPSHOT_PLANNED = [
  'drupal-v2', 'webflow', 'wix', 'mailchimp', 'contentful', 'sanity', 'sitecore', 'figma', 'atlassian-confluence', 'madcap-flare', 'zendesk', 'github', 'n8n',
];

export const SNAPSHOT: ReadonlyMap<string, PluginStatus> = new Map([
  ...SNAPSHOT_LIVE.map((id) => [id, 'live'] as const),
  ...SNAPSHOT_PLANNED.map((id) => [id, 'planned'] as const),
]);

/**
 * Tiles whose address isn't the integration's id. "WordPress (Polylang)" used to live at /integrations/wordpress
 * (the Polylang plugin, github.com/Supertext/Wordpress-Polylang-Supertext-Translation, not every WordPress site);
 * since November 2026 it is /integrations/wordpress-polylang and /integrations/wordpress answers 404 (checked
 * 26 December 2026), so a plain "wordpress" tile is no longer read as Polylang.
 */
const PAGE_SLUGS: Record<string, string> = {
  'wordpress-polylang-supertext-translation': 'wordpress-polylang',
  // The plugin is for Xperience by Kentico; the scanner has one id for Kentico (Xperience 13 and Xperience by Kentico).
  'xperience-by-kentico': 'kentico',
};

const RANK: Record<PluginStatus, number> = { live: 3, planned: 2, request: 1 };

/** The tiles and chips of the integrations page: integration id → status. Empty when the page looks different. */
export function parseIntegrationsPage(html: string): Map<string, PluginStatus> {
  return readIntegrationsPage(html).status;
}

/**
 * The same, plus each tile's own address on the page (id → the slug in /en/integrations/<slug>).
 *
 * Two layouts are read:
 * - since December 2026: each plugin is an `<article class="app-card">` whose `<h3><a href="/en/integrations/<slug>">`
 *   names it; a card with an "In development" note (`app-card-note`) is planned, any other card is live. The
 *   search box's data lists the rest as `["Contentful","roadmap","contentful"]` (roadmap = planned) or
 *   `[…,"request",…]` (can be requested).
 * - before: `<a class="tile integration [planned]">` and `<a class="chip request">` links.
 * When an id appears more than once, the best status wins (a live card beats a roadmap entry).
 */
export function readIntegrationsPage(html: string): { status: Map<string, PluginStatus>; slugs: Map<string, string> } {
  const status = new Map<string, PluginStatus>();
  const slugs = new Map<string, string>();
  const put = (slug: string, s: PluginStatus) => {
    const id = PAGE_SLUGS[slug] ?? slug;
    const cur = status.get(id);
    if (cur && RANK[cur] >= RANK[s]) return;
    status.set(id, s);
    slugs.set(id, slug);
  };
  // Current layout: cards. The card's text up to its end is short; bounded so the pattern stays linear.
  for (const m of html.matchAll(/<article class="app-card[^"]{0,40}"[^>]{0,8000}>/g)) {
    const end = html.indexOf('</article>', m.index);
    const card = html.slice(m.index, end < 0 ? m.index + 20_000 : Math.min(end, m.index + 20_000));
    const h = /<h3><a href="\/[a-z]{2}\/integrations\/([a-z0-9-]{1,80})"/.exec(card);
    if (!h) continue;
    const note = /class="app-card-note">([^<]{0,80})</.exec(card)?.[1] ?? '';
    put(h[1], /development|planned|coming/i.test(note) ? 'planned' : 'live');
  }
  // Current layout: the search box's list (inside the page's script data, so the quotes are escaped).
  for (const m of html.matchAll(/\[\\?"[^"\\]{1,80}\\?",\\?"(roadmap|request)\\?",\\?"([a-z0-9-]{1,80})\\?"\]/g)) {
    put(m[2], m[1] === 'roadmap' ? 'planned' : 'request');
  }
  // Earlier layout: classed links.
  for (const m of html.matchAll(/<a\b([^>]*)\bhref="\/[a-z]{2}\/integrations\/([a-z0-9-]+)"([^>]*)>/g)) {
    const cls = /class="([^"]*)"/.exec(`${m[1]} ${m[3]}`)?.[1].split(/\s+/) ?? [];
    if (cls.includes('chip') && cls.includes('request')) put(m[2], 'request');
    else if (cls.includes('integration')) put(m[2], cls.includes('planned') ? 'planned' : 'live');
  }
  return { status, slugs };
}

export class PluginCatalog {
  private map: ReadonlyMap<string, PluginStatus> = SNAPSHOT;
  /** The tiles' addresses as last read (until then: the id, which is the address for nearly all). */
  private slugs: ReadonlyMap<string, string> = new Map();
  /** When the page was last read successfully (null: snapshot). */
  readAt: string | null = null;

  constructor(
    private readonly url: string,
    private readonly fetchImpl: typeof fetch,
  ) {}

  /** Status of a tool; anything the page doesn't list as live or planned counts as request. */
  status(id: string): PluginStatus {
    return this.map.get(id) ?? 'request';
  }

  /** The integration's page on integrations.supertext.com, for a plugin that is live or planned; else null. */
  link(id: string): string | null {
    const s = this.status(id);
    if (s !== 'live' && s !== 'planned') return null;
    return `${INTEGRATIONS_PAGE}/${this.slugs.get(id) ?? id}`;
  }

  /** Tools with this status or better ("planned" includes live). */
  tools(atLeast: 'live' | 'planned', ids: readonly string[]): string[] {
    return ids.filter((id) => {
      const s = this.status(id);
      return s === 'live' || (atLeast === 'planned' && s === 'planned');
    });
  }

  /** Reads the integrations page. Keeps the current list when the page can't be read or looks wrong. */
  async refresh(): Promise<boolean> {
    try {
      const res = await this.fetchImpl(this.url, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return false;
      const { status: parsed, slugs } = readIntegrationsPage(await res.text());
      // A page with only a handful of tiles is a redesign or an error page: don't trust it.
      if ([...parsed.values()].filter((s) => s === 'live').length < 10) return false;
      this.map = parsed;
      this.slugs = slugs;
      this.readAt = new Date().toISOString();
      return true;
    } catch {
      return false;
    }
  }
}
