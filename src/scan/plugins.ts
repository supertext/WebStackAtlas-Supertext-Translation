/**
 * Which integrations Supertext has a plugin for, as integrations.supertext.com lists them:
 * - live: the plugin exists ("tile integration")
 * - planned: in development or planned next ("tile integration planned")
 * - request: on the roadmap, can be requested ("chip request")
 * Read from the integrations page at start-up and once a day; until then, and when the page
 * can't be read, the snapshot below (12 November 2026) applies.
 */
export type PluginStatus = 'live' | 'planned' | 'request';

/** Where visitors find the integrations (links always point here, also when the page is read from a stand-in). */
export const INTEGRATIONS_PAGE = 'https://integrations.supertext.com/en/integrations';

const SNAPSHOT_LIVE = [
  'adobe-experience-manager', 'apostrophecms', 'contao', 'craft-cms', 'directus', 'django-cms', 'drupal', 'ghost', 'grav', 'hubspot',
  'joomla', 'magnolia', 'neos', 'orchard-core', 'payload-cms', 'silverstripe', 'strapi', 'typo3', 'umbraco', 'wagtail',
  'wordpress-polylang', 'wordpress-wpml', 'akeneo-pim', 'atropim', 'pimcore', 'magento', 'prestashop', 'shopify', 'wix', 'mailchimp', 'adobe-indesign',
  'adobe-illustrator', 'coreldraw', 'claude-chatgpt-and-copilot',
];
const SNAPSHOT_PLANNED = ['contentful', 'sanity', 'sitecore', 'figma', 'atlassian-confluence', 'madcap-flare', 'zendesk', 'github', 'n8n'];

export const SNAPSHOT: ReadonlyMap<string, PluginStatus> = new Map([
  ...SNAPSHOT_LIVE.map((id) => [id, 'live'] as const),
  ...SNAPSHOT_PLANNED.map((id) => [id, 'planned'] as const),
]);

/**
 * Tiles whose address isn't the integration's id. The site makes the address from the title without
 * the part in brackets, so "WordPress (Polylang)" is /integrations/wordpress: that's the plugin for
 * Polylang (github.com/Supertext/Wordpress-Polylang-Supertext-Translation), not for every WordPress
 * site. "WordPress (WPML)" has its own address, wordpress-wpml. The Polylang tile moves to
 * /integrations/wordpress-polylang (November 2026), which needs no entry; drop "wordpress" here once
 * the old address is gone, so a future plain-WordPress tile isn't read as Polylang.
 */
const PAGE_SLUGS: Record<string, string> = {
  wordpress: 'wordpress-polylang',
  'wordpress-polylang-supertext-translation': 'wordpress-polylang',
};

/** The tiles and chips of the integrations page: integration id → status. Empty when the page looks different. */
export function parseIntegrationsPage(html: string): Map<string, PluginStatus> {
  return readIntegrationsPage(html).status;
}

/** The same, plus each tile's own address on the page (id → the slug in /en/integrations/<slug>). */
export function readIntegrationsPage(html: string): { status: Map<string, PluginStatus>; slugs: Map<string, string> } {
  const status = new Map<string, PluginStatus>();
  const slugs = new Map<string, string>();
  for (const m of html.matchAll(/<a\b([^>]*)\bhref="\/[a-z]{2}\/integrations\/([a-z0-9-]+)"([^>]*)>/g)) {
    const cls = /class="([^"]*)"/.exec(`${m[1]} ${m[3]}`)?.[1].split(/\s+/) ?? [];
    const id = PAGE_SLUGS[m[2]] ?? m[2];
    if (cls.includes('chip') && cls.includes('request')) status.set(id, 'request');
    else if (cls.includes('integration')) status.set(id, cls.includes('planned') ? 'planned' : 'live');
    else continue;
    slugs.set(id, m[2]);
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
