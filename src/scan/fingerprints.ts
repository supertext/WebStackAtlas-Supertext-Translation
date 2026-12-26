/**
 * What each tool looks like from the outside: generator tags, HTML paths, response
 * headers, cookies, CNAMEs and pages on probed subdomains. Checked against the
 * vendors' own sites and known users (November 2026); see docs/DEVELOPER.md → Detection.
 */

export type Category =
  | 'cms' | 'translation' | 'ecommerce' | 'pim' | 'email' | 'marketing' | 'support' | 'docs' | 'design' | 'collaboration'
  | 'developer' | 'data' | 'ai' | 'automation' | 'workplace' | 'ssg' | 'frontend' | 'server' | 'hosting';

/** Every category in output order (also the CSV columns between `tools` and `evidence`). */
export const CATEGORIES: Category[] = [
  'cms', 'translation', 'ecommerce', 'pim', 'email', 'marketing', 'support', 'docs', 'design', 'collaboration', 'developer', 'data', 'ai', 'automation', 'workplace', 'ssg', 'frontend', 'server', 'hosting',
];

export interface Fingerprint {
  id: string;
  category: Category;
  /** `<meta name="generator">` content. */
  generator?: RegExp;
  /** Homepage HTML. */
  html?: RegExp[];
  /** Lower-case header name → value. */
  headers?: Record<string, RegExp>;
  /** Cookie names. */
  cookies?: RegExp;
  /** CNAME target of www or a probed subdomain. */
  cname?: RegExp;
  /** Headers + HTML of a probed subdomain (pim., cms., api., …). */
  sub?: RegExp[];
  /** Custom homepage check; returns an evidence label. */
  test?: (html: string) => string | null;
  /** What `test` checks, for the "How detection works" explanation. */
  testInfo?: string;
  /** A caveat shown last in "How detection works" (how sure a signal is, what it doesn't cover). */
  note?: string;
  /** The domain's SPF record. */
  spf?: RegExp;
  /** A TXT record at <label>.<domain> (a host's domain verification, e.g. _lovable). */
  txtAt?: { label: string; re: RegExp };
  /** TXT records of the domain (verification records). */
  txt?: RegExp[];
  /** One of the domain's nameservers (NS): its DNS is managed there. */
  ns?: RegExp;
  /** The reverse DNS name (PTR) of the website's IP address: the server belongs to this host. */
  ptr?: RegExp;
  /**
   * Context only: so common (Microsoft 365 on a third of all domains) that it doesn't make a
   * domain a result by itself; shown when the domain has another tool or the scan asks for it.
   */
  context?: boolean;
}

const SSG_NOTE = 'The content lives in files (often Git), not in an admin: a lead for a Git or file-based translation workflow rather than a plugin.';
const FRONTEND_NOTE = 'Read from the page the server sends: a front end built only in the browser (an empty <div id="root"> filled by a script) leaves no trace there. Context only.';
const HOSTING_NOTE = 'From the response headers or where www. (or a probed subdomain) points. Behind a CDN, or with only an A record on the root domain, the host doesn\'t show. Context only.';
const SWISS_HOST_NOTE = 'Swiss web host. Nameservers there mean the domain\'s DNS is managed there (usually with the web hosting and e-mail, but not always); a reverse DNS name there means the website\'s server is there. Behind a CDN or on another host it doesn\'t show. Context only.';
const SERVER_NOTE = 'From the Server header: the software that answered. Behind a CDN (Cloudflare, Akamai, …) it names the CDN instead, and many sites hide it. Context only.';
const ADOBE_NOTE = 'Weak: the record means an enterprise Adobe account with company sign-in (Creative Cloud, which includes InDesign and Illustrator, or Acrobat). Context only.';

export const FINGERPRINTS: Fingerprint[] = [
  // ---- CMS ----
  { id: 'wordpress', category: 'cms', generator: /^WordPress/i,
    html: [/\/wp-content\/(?:themes|plugins|uploads)\//, /\/wp-includes\//, /api\.w\.org/] },
  { id: 'drupal', category: 'cms', generator: /^Drupal/i,
    headers: { 'x-generator': /Drupal/i, 'x-drupal-cache': /./, 'x-drupal-dynamic-cache': /./ },
    html: [/data-drupal-selector=/, /drupal-settings-json/, /\/sites\/default\/files\//] },
  { id: 'typo3', category: 'cms', generator: /TYPO3/i,
    html: [/\/typo3conf\/ext\//, /\/typo3temp\//, /This website is powered by TYPO3/i] },
  { id: 'joomla', category: 'cms', generator: /Joomla/i,
    html: [/\/media\/jui\//, /joomla-script-options/, /\/media\/system\/js\/core(?:\.min)?\.js/] },
  { id: 'contao', category: 'cms', generator: /Contao/i,
    html: [/\/bundles\/contao[a-z]*\//, /\/assets\/contao\//, /powered by Contao/i, /\/system\/modules\/core\//] },
  { id: 'craft-cms', category: 'cms', headers: { 'x-powered-by': /Craft CMS/i }, cookies: /^CraftSessionId$/,
    html: [/\/cpresources\//] },
  { id: 'neos', category: 'cms', generator: /Neos/i, headers: { 'x-flow-powered': /Neos|Flow/i },
    html: [/\/_Resources\/Static\/Packages\/Neos\./, /\/_Resources\/Persistent\/[0-9a-f]{40}\//] },
  { id: 'umbraco', category: 'cms', headers: { 'x-umbraco-version': /./ },
    html: [/\/umbraco\/(?:surface|api|assets)\//i, /\/App_Plugins\//],
    // Umbraco 8+ stores every upload in its own random 8-character folder: /media/s21nodvn/photo.jpg
    test: (html) => {
      const folders = new Set([...html.matchAll(/\/media\/([a-z0-9]{8})\/[^/"'\s?]+\.(?:png|jpe?g|webp|svg|gif|pdf)/g)].map((m) => m[1]));
      return folders.size >= 3 ? `media-folders(${folders.size})` : null;
    },
    testInfo: 'At least three different random 8-character folders under /media/ (Umbraco 8 and later store every upload in its own folder)' },
  { id: 'silverstripe', category: 'cms', generator: /SilverStripe/i,
    html: [/\/_resources\/vendor\/silverstripe\//i, /\/resources\/vendor\/silverstripe\//i, /\/_resources\/themes\//] },
  { id: 'wagtail', category: 'cms', generator: /Wagtail/i,
    html: [/wagtail-userbar/, /\/static\/wagtail/i,
      /\/images\/[^"'\s]+\.(?:fill|width|height|max|min)-\d+(?:x\d+)?(?:-c\d+)?(?:\.format-\w+)?\.(?:jpe?g|png|webp|gif)/i] },
  { id: 'django-cms', category: 'cms', html: [/\/static\/djangocms[_-]/i, /\/static\/cms\/(?:js|css)\//, /data-cms-plugin/] },
  { id: 'ghost', category: 'cms', generator: /^Ghost/i, html: [/\/ghost\/api\/content\//, /\/public\/cards\.min\.(?:js|css)/] },
  { id: 'grav', category: 'cms', generator: /GravCMS/i, html: [/\/user\/themes\/[^"'\s]+\/(?:css|js|images)\//, /\/user\/plugins\//] },
  { id: 'orchard-core', category: 'cms', generator: /Orchard/i, headers: { 'x-powered-by': /OrchardCore/i },
    html: [/\/OrchardCore\.[A-Za-z]+\//] },
  { id: 'apostrophecms', category: 'cms', html: [/\/apos-frontend\//, /data-apos-[a-z]/, /apostrophe-assets/] },
  { id: 'adobe-experience-manager', category: 'cms', html: [/\/etc\.clientlibs\//, /\/content\/dam\//, /\/etc\/designs\//] },
  { id: 'magnolia', category: 'cms', html: [/\/dam\/jcr:[0-9a-f-]{36}/, /\/\.resources\/[a-z0-9-]+\//i, /\bmgnl[A-Z_-]/] },
  // Kentico Xperience 13 (docs.kentico.com/13): permanent file URLs /getmedia/<GUID>/<file> and
  // /getattachment/<GUID>/<file>, and its own cookies CMSCookieLevel and CMSPreferredCulture. No generator tag.
  // The same signals are on Kentico 12 and earlier; the version doesn't show from outside.
  // Xperience by Kentico (the successor, seen on our own Dancing Goat install, 8 Dec 2026): assets at
  // /getContentAsset/<GUID>/<GUID>/<file>, bundles under /_content/Kentico.Content.Web.Rcl/, the activity
  // logger under /kentico.resource/, and the contact-tracking cookie CurrentContact (documented).
  { id: 'kentico', category: 'cms', cookies: /^(?:CMSCookieLevel|CMSPreferredCulture|CurrentContact)$/,
    html: [/\/get(?:media|attachment)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i,
      /\/getContentAsset\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i,
      /\/_content\/Kentico\.[A-Za-z.]{1,40}\//, /\/kentico\.resource\//i] },
  { id: 'wix', category: 'cms', generator: /Wix\.com/i, headers: { 'x-wix-request-id': /./ },
    html: [/static\.wixstatic\.com/, /static\.parastorage\.com/], cname: /wixdns\.net$/ },
  // Webflow (checked 26 Dec 2026 on webflow.com, itself a Webflow site, and in Webflow's help): the generator tag
  // "Webflow", the attributes data-wf-site / data-wf-page on <html>, assets on *.website-files.com, and custom
  // domains pointing www to cdn.webflow.com (since Webflow's move to Cloudflare) or proxy-ssl.webflow.com / proxy.webflow.com (before).
  { id: 'webflow', category: 'cms', generator: /^Webflow\b/i, html: [/<html\b[^>]{0,400}?\sdata-wf-(?:site|page)=/, /(?:cdn\.prod|assets-global|uploads-ssl)\.website-files\.com\//],
    cname: /^(?:cdn|proxy-ssl|proxy)\.webflow\.com$/ },
  // Website builders (checked 26 Dec 2026 on the vendors' own sites, built with their product, and their help pages).
  // Squarespace: the comment "This is Squarespace.", Static.SQUARESPACE_CONTEXT, assets on static1.squarespace.com, and
  // custom domains pointing www to ext-cust.squarespace.com (support.squarespace.com).
  { id: 'squarespace', category: 'cms', html: [/<!-- This is Squarespace\. -->/, /Static\.SQUARESPACE_CONTEXT/, /\/\/static1\.squarespace\.com\//],
    cname: /^ext-cust\.squarespace\.com$/ },
  // Tilda: assets on static.tildacdn.com / tildacdn.net, data-tilda-* attributes (tilda.cc).
  { id: 'tilda', category: 'cms', html: [/\/\/(?:static|thb|optim|neo)\.tildacdn\.(?:com|net)\//, /\bdata-tilda-(?:mode|root-zone|page-id|project-id)=/] },
  // Jimdo: custom domains point www to web.jimdo.com (help.jimdo.com); Jimdo sites refuse automated requests,
  // so the page itself isn't read for Jimdo.
  { id: 'jimdo', category: 'cms', cname: /^web\.jimdo\.com$/,
    note: 'Only through the www CNAME Jimdo asks for: sites connected through Jimdo\'s name servers instead aren\'t found.' },
  // Framer: generator "Framer <build>", assets on framerusercontent.com, Server header "Framer/<build>" (framer.com).
  { id: 'framer', category: 'cms', generator: /^Framer\b/, headers: { server: /^Framer\// }, html: [/\/\/framerusercontent\.com\//] },
  // Elementor (WordPress page builder): generator "Elementor <version>", its plugin folders (elementor.com).
  { id: 'wordpress-elementor', category: 'cms', generator: /^Elementor\b/,
    html: [/\/wp-content\/plugins\/elementor(?:-pro)?\//, /\bdata-elementor-type=/] },

  // Enterprise and headless CMS (checked 26 Dec 2026 on each vendor's own site, docs or source).
  // Optimizely (Episerver): media under /globalassets/ and /siteassets/ (GlobalAssetsRoot, SiteAssetsRoot; world.optimizely.com).
  { id: 'optimizely', category: 'cms', html: [/\/(?:globalassets|siteassets)\/[^"'\s?]{1,200}\.(?:jpe?g|png|webp|svg|gif|pdf|mp4)/i] },
  // CoreMedia: /resource/blob/<id>/<32 hex>/ and data-cm-* attributes (coremedia.com).
  { id: 'coremedia', category: 'cms', html: [/\/resource\/(?:cr)?blob\/\d{1,12}\/[0-9a-f]{32}\//, /\bdata-cm-(?:responsive-media|fragment-link|root-navigation)\b/] },
  // Liferay DXP: its front-end modules under /o/frontend-js-*-web/ and the /combo?browserId= loader (liferay.com).
  { id: 'liferay', category: 'cms', headers: { 'liferay-portal': /./ }, html: [/\/o\/frontend-js-[a-z-]{1,40}-web\//, /\/combo\?browserId=/] },
  // Ibexa DXP (formerly eZ Platform): X-Powered-By "Ibexa …", images under /var/<site>/storage/images/ (ibexa.co).
  { id: 'ibexa', category: 'cms', headers: { 'x-powered-by': /^(?:Ibexa|eZ Platform)\b/ }, html: [/\/var\/[a-z0-9_]{1,40}\/storage\/images\//] },
  // Headless: assets on the vendors' CDNs (their own sites).
  { id: 'storyblok', category: 'cms', html: [/\/\/a(?:-[a-z]{2})?\.storyblok\.com\/f\/\d+\//, /\/\/img2\.storyblok\.com\//] },
  { id: 'contentstack', category: 'cms', html: [/\/\/(?:[a-z]{2}-)?(?:images|assets)\.contentstack\.(?:io|com)\//] },
  { id: 'hygraph', category: 'cms', html: [/\/\/[a-z0-9-]{1,60}\.graphassets\.com\//, /\/\/media\.graphcms\.com\//] },
  // Concrete CMS (formerly concrete5): generator, /concrete/js|css/ and its CCM_ variables (concretecms.com).
  { id: 'concrete-cms', category: 'cms', generator: /^(?:Concrete CMS|concrete5)\b/i, html: [/\/concrete\/(?:js|css)\//, /\bCCM_(?:DISPATCHER_FILENAME|SECURITY_TOKEN)\b/] },
  // Kirby: files under /media/pages/<page>/<hash>-<timestamp>/ (getkirby.com, forum.getkirby.com).
  { id: 'kirby', category: 'cms', html: [/\/media\/pages\/(?:[a-z0-9._-]{1,80}\/){1,8}[0-9a-f]{10}-\d{10}\//] },
  // Statamic and ProcessWire send X-Powered-By by default (send_powered_by_header, $config->usePoweredBy).
  { id: 'statamic', category: 'cms', headers: { 'x-powered-by': /^Statamic\b/ } },
  { id: 'processwire', category: 'cms', headers: { 'x-powered-by': /^ProcessWire\b/ }, html: [/\/site\/assets\/files\/\d{1,10}\//, /\/site\/templates\/(?:styles|scripts|js|css)\//] },
  // ---- Site generators and frameworks: the site is built from files (usually in Git), no admin to plug into ----
  // Signals checked against each project's docs and own site (18 Nov 2026), see docs/DEVELOPER.md → Detection.
  { id: 'hugo', category: 'ssg', generator: /^Hugo\b/i, note: SSG_NOTE + ' Hugo adds the tag to the home page unless disableHugoGeneratorInject is set.' },
  { id: 'jekyll', category: 'ssg', generator: /^Jekyll\b/i, note: SSG_NOTE + ' The tag comes from jekyll-seo-tag (standard on GitHub Pages).' },
  { id: 'gatsby', category: 'ssg', generator: /^Gatsby\b/i, html: [/id=["']___gatsby["']/], note: SSG_NOTE },
  { id: 'astro', category: 'ssg', generator: /^Astro\b/i, html: [/["'(]\/_astro\/[^"')\s]+\.(?:js|css)/], note: SSG_NOTE },
  { id: 'eleventy', category: 'ssg', generator: /^Eleventy\b/i, note: SSG_NOTE + ' Eleventy leaves the tag to the template, so some sites have none.' },
  { id: 'docusaurus', category: 'ssg', generator: /^Docusaurus\b/i, note: SSG_NOTE },
  { id: 'hexo', category: 'ssg', generator: /^Hexo\b/i, note: SSG_NOTE },
  { id: 'mkdocs', category: 'ssg', generator: /^mkdocs-/i, note: SSG_NOTE },
  { id: 'vitepress', category: 'ssg', generator: /^VitePress\b/i, note: SSG_NOTE },
  { id: 'nextjs', category: 'ssg', headers: { 'x-powered-by': /Next\.js/i }, html: [/["']\/_next\/static\//],
    note: 'A web framework: often the front end of a headless CMS (Contentful, Sanity, Strapi, …), which may show up next to it.' },
  { id: 'nuxt', category: 'ssg', headers: { 'x-powered-by': /\bNuxt\b/i }, html: [/["']\/_nuxt\//, /id=["']__nuxt["']/],
    note: 'A web framework: often the front end of a headless CMS (Contentful, Sanity, Strapi, …), which may show up next to it.' },
  // TanStack Start: TanStack Router's server rendering streams <script data-tsr-stream-part> with
  // self.$_TSR, and its scroll restoration keeps the key "tsr-scroll-restoration-v1_3" (router-core).
  { id: 'tanstack-start', category: 'ssg', html: [/<script data-tsr-stream-part/, /self\.\$_TSR=/, /["(]tsr-scroll-restoration-v\d/],
    note: 'A web framework (TanStack Start, server-rendered TanStack Router), used by app builders such as Lovable: read from the page the server sends. A TanStack Router app built only in the browser leaves no trace there.' },
  // Strapi is headless: the public site is usually Next.js or Nuxt and never says "Strapi". Its traces,
  // from Strapi's source (github.com/strapi/strapi, packages/core/upload and core/core, 12 Nov 2026):
  // - uploaded files are named <name>_<10 hex> (crypto.randomBytes(5)), served under /uploads/, and
  //   images get resized copies thumbnail_/small_/medium_/large_<name>_<10 hex>, also on S3 or a CDN;
  // - the image records in the page's embedded data ("formats":{"thumbnail":{… "hash":"thumbnail_…);
  // - every Strapi server answers /_health with the header "strapi: You are so French!".
  { id: 'strapi', category: 'cms', headers: { 'x-powered-by': /Strapi/i },
    html: [
      /\.media\.strapiapp\.com/, /\.strapiapp\.com\//,
      /\b(?:thumbnail|small|medium|large)_[A-Za-z0-9_.%-]{1,150}_[0-9a-f]{10}\.(?:jpe?g|png|webp|avif|gif|tiff?)\b/,
      /\/uploads\/[A-Za-z0-9_.%-]{1,150}_[0-9a-f]{10}\.(?:jpe?g|png|webp|avif|gif|svg|pdf|mp4)\b/,
      /\\?"formats\\?":\{\\?"(?:thumbnail|small|medium|large)\\?":\{[^{}]{0,600}?\\?"hash\\?":\\?"(?:thumbnail|small|medium|large)_/,
    ],
    cname: /strapiapp\.com$/,
    sub: [/<title>Strapi Admin<\/title>/i, /Welcome to your Strapi app/i, /x-powered-by: Strapi/i, /^strapi: You are so French!/im],
    note: 'Image names like small_photo_3f9a1c2b7d.jpg come from Strapi\'s media library; a site that copied such files elsewhere would show them too. /_health is asked on the probed subdomains only.' },
  { id: 'directus', category: 'cms', headers: { 'x-powered-by': /Directus/i },
    html: [/\.directus\.app\//], cname: /directus\.app$/,
    sub: [/<title>Directus<\/title>/i, /x-powered-by: Directus/i, /\/admin\/assets\/index\.[0-9a-f]+\.js/] },
  { id: 'payload-cms', category: 'cms', headers: { 'x-powered-by': /Payload/i },
    html: [/\/api\/media\/file\//], sub: [/x-powered-by: Payload/i, /payload-admin|<title>[^<]*Payload<\/title>/i] },
  { id: 'contentful', category: 'cms', html: [/(?:images|assets|videos|downloads)\.ctfassets\.net\//] },
  { id: 'sanity', category: 'cms', html: [/cdn\.sanity\.io\//] },
  { id: 'sitecore', category: 'cms', cookies: /^(?:SC_ANALYTICS_GLOBAL_COOKIE|sxa_site|sc_expview)$/,
    html: [/["'(]\/-\/(?:jss)?media\//, /edge(?:-platform)?\.sitecorecloud\.io/] },
  { id: 'wordpress-wpml', category: 'cms', generator: /^WPML ver:/i, html: [/\/wp-content\/plugins\/sitepress-multilingual-cms\//] },
  // Polylang (free and Pro) has no generator tag. Its markers, from its source (github.com/polylang/polylang):
  // the cookie PLL_COOKIE = "pll_language", the language switcher's classes "polylang-item" and
  // "lang-item-<id>", and its plugin folder.
  { id: 'wordpress-polylang', category: 'cms', cookies: /^pll_language$/,
    html: [/\/wp-content\/plugins\/polylang(?:-pro)?\//, /\bpolylang-item\b/, /\blang-item-\d+\b/],
    note: 'Sites that switched the cookie off and show no language switcher on the homepage aren\'t found.' },
  { id: 'hubspot-cms', category: 'cms', generator: /HubSpot/i,
    headers: { 'x-hs-portal-id': /\d/, 'x-hubspot-correlation-id': /./ },
    cname: /(?:hscoscdn\d*(?:-eu1)?\.net|hs-sites(?:-eu1)?\.com)$/ },

  // Enterprise CMS (on the integrations roadmap). OpenText's markers are the vendor's own URL
  // parameters and paths (Vignette / Web Experience Management); no Swiss site in the Tranco list shows them.
  { id: 'rws-tridion', category: 'cms', generator: /Tridion|SDL Web/i, html: [/tridion/i, /\btcm:\d+-\d+(?:-\d+)?\b/] },
  { id: 'opentext', category: 'cms', generator: /OpenText|TeamSite|Vignette/i, html: [/[?&;]vgnextoid=/, /\/vgn-ext-templating\//] },

  // ---- Website translation (competitors: the site already pays for, or wants, translation) ----
  // Markers from the vendors' own install instructions (14 November 2026; links in docs/DEVELOPER.md):
  // the script each one asks sites to add, and the CNAME of language subdomains (fr.example.ch).
  { id: 'weglot', category: 'translation', html: [/cdn\.weglot\.com\//, /Weglot\.initialize\(/], cname: /(?:^|\.)websites\.weglot\.com$/,
    note: 'Weglot set up in subfolders (example.ch/fr/) behind its own address leaves no CNAME; the script is usually there anyway.' },
  { id: 'translatepress', category: 'translation', html: [/\/wp-content\/plugins\/translatepress-multilingual\//, /\btrp-language-switcher\b/] },
  { id: 'gtranslate', category: 'translation', html: [/cdn\.gtranslate\.net\//, /\/wp-content\/plugins\/gtranslate\//],
    note: 'Machine translation (Google) through a language picker.' },
  { id: 'google-translate-widget', category: 'translation', html: [/translate\.google\.com\/translate_a\/element\.js/],
    note: "Google's free website translator widget: machine translation in the visitor's browser." },
  { id: 'conveythis', category: 'translation', html: [/cdn\.conveythis\.com\//] },
  { id: 'localize', category: 'translation', html: [/global\.localizecdn\.com\//, /Localize\.initialize\(/] },
  { id: 'transifex-live', category: 'translation', html: [/cdn\.transifex\.com\/live\.js/, /window\.liveSettings\s*=/] },
  { id: 'smartling', category: 'translation', cname: /\.sl\.smartling\.com$/,
    note: "Smartling's Global Delivery Network (a translation proxy): a language subdomain points to Smartling." },
  { id: 'linguise', category: 'translation', html: [/\/wp-content\/plugins\/linguise\//] },
  { id: 'multilingualpress', category: 'translation', html: [/\/wp-content\/plugins\/multilingualpress\//] },
  // More, from the vendors' own install instructions (26 December 2026):
  { id: 'bablic', category: 'translation', html: [/\/\/[a-z0-9-]{1,20}\.bablic\.com\/[^"'\s]{0,80}\.js/] },
  { id: 'motionpoint', category: 'translation', html: [/motionpointexpress\.com/],
    note: 'MotionPoint Express only; MotionPoint\'s enterprise proxy leaves no documented trace on the page.' },
  { id: 'langify', category: 'translation', html: [/\bly-languages-switcher\b/, /\blangify\.(?:settings|switcher)\b/], note: 'A Shopify app (langify GmbH, Germany).' },
  { id: 'transcy', category: 'translation', html: [/\btranscy-money\b/], note: 'A Shopify app; machine translation with editing. Its price markup shows on pages with prices.' },
  // In-context editors of translation management systems: the vendors advise loading them for translators only,
  // so they are rare on public pages; when there, the company runs that TMS.
  { id: 'lokalise', category: 'translation', html: [/app\.lokalise\.com\/live-js\//, /window\.LOKALISE_CONFIG\b/] },
  { id: 'phrase', category: 'translation', html: [/cdn\.phrase\.com\/strings\/plugins\/editor\//, /window\.PHRASEAPP_CONFIG\b/] },
  { id: 'crowdin', category: 'translation', html: [/\b_jipt\.push\(\s*\[\s*['"]project['"]/, /cdn\.crowdin\.com\/jipt\//] },

  // ---- E-commerce ----
  { id: 'shopify', category: 'ecommerce', headers: { 'x-shopid': /./, 'powered-by': /Shopify/i },
    html: [/cdn\.shopify\.com\/s\//, /Shopify\.theme\s*=/], cname: /myshopify\.com$/ },
  { id: 'magento', category: 'ecommerce', headers: { 'x-magento-cache-debug': /./, 'x-magento-tags': /./ },
    html: [/text\/x-magento-init/, /Mage\.Cookies/, /\/static\/version\d+\/frontend\//, /\/skin\/frontend\//] },
  { id: 'prestashop', category: 'ecommerce', generator: /PrestaShop/i, cookies: /^PrestaShop-/,
    html: [/var prestashop\s*=/, /\/modules\/ps_[a-z]+\//, /\/themes\/[^/]+\/assets\/cache\//] },
  // WooCommerce: generator "WooCommerce <version>", its plugin folder (woocommerce.com).
  { id: 'woocommerce', category: 'ecommerce', generator: /^WooCommerce\b/, html: [/\/wp-content\/plugins\/woocommerce\//] },
  // Shopware 6: storefront files under /theme/<32 hex>/(js|css)/ and the headers sw-language-id / sw-currency-id
  // (PlatformRequest.php); Shopware 5: /themes/Frontend/Responsive/ and /web/cache/<time>_<hash>.css|js.
  // Seen on novissa.ch, keimling.de and kaffeepads.ch (Shopware case studies).
  { id: 'shopware', category: 'ecommerce', headers: { 'sw-language-id': /^[0-9a-f]{32}$/, 'sw-currency-id': /^[0-9a-f]{32}$/ },
    html: [/\/theme\/[0-9a-f]{32}\/(?:js|css)\//, /\/themes\/Frontend\/Responsive\//, /\/web\/cache\/\d{6,12}_[0-9a-f]{32}\.(?:css|js)/] },
  // Salesforce Commerce Cloud (B2C, formerly Demandware): /on/demandware.store/Sites-<site>-Site/ and
  // /on/demandware.static/ (developer.salesforce.com, Trailhead).
  { id: 'salesforce-commerce-cloud', category: 'ecommerce', html: [/\/on\/demandware\.(?:store|static)\/(?:-\/)?Sites-/] },
  // SAP Commerce Cloud (Hybris): media at /medias/…?context=<base64 "master|…"> or /medias/sys_master/ (SAP knowledge base;
  // seen on victorinox.com).
  { id: 'sap-commerce-cloud', category: 'ecommerce', html: [/\/medias\/[^"'\s]{0,160}[?&]context=bWFzdGVy/, /\/medias\/sys_master\//] },

  // ---- Help desk, knowledge base, documentation (mostly on help./support./docs. subdomains) ----
  { id: 'zendesk', category: 'support', spf: /include:mail\.zendesk\.com/i, html: [/static\.zdassets\.com\//],
    cname: /\.zendesk\.com$/ },
  { id: 'freshworks-freshdesk', category: 'support', spf: /freshdesk|freshemail/i,
    html: [/widget\.freshworks\.com\//, /wchat\.freshchat\.com\//], cname: /\.freshdesk\.com$/ },
  { id: 'intercom', category: 'support', html: [/widget\.intercom\.io\//, /js\.intercomcdn\.com\//],
    cname: /(?:^custom\.(?:eu\.|au\.)?intercom\.help|\.intercomhelpcenter\.com)$/ },
  { id: 'kovai-document360', category: 'support', cname: /\.document360\.(?:com|io)$/, sub: [/document360/i] },
  { id: 'servicenow', category: 'support', cname: /\.(?:service-now|servicenowservices)\.com$/ },
  { id: 'salesforce-service-cloud', category: 'support',
    html: [/embeddedservice|embeddedService\.|salesforceliveagent\.com|\.salesforce-scrt\.com/] },
  { id: 'salesforce-knowledge', category: 'support', cname: /\.(?:live\.siteforce\.com|my\.salesforce-sites\.com|my\.site\.com)$/ },
  { id: 'madcap-flare', category: 'support', html: [/xmlns:MadCap=|madcapsoftware\.com\/Schemas/], sub: [/xmlns:MadCap=|madcapsoftware\.com\/Schemas/] },
  { id: 'atlassian-jira', category: 'support', sub: [/name="application-name" content="JIRA"/i, /com\.atlassian\.jira/, /jira\.webresources/i] },
  { id: 'atlassian-confluence', category: 'support', sub: [/confluence-base-url|com\.atlassian\.confluence|Atlassian Confluence|confluence-context-path/i] },

  // ---- Documentation and office ----
  { id: 'paligo', category: 'docs', cname: /\.paligo\.cloud$/ },
  { id: 'veeva-vault', category: 'docs', cname: /\.veevavault\.com$/, html: [/(?<![a-z0-9-])[a-z0-9-]{1,63}\.veevavault\.com/] },
  { id: 'articulate', category: 'docs', html: [/(?:rise|360)\.articulate\.com|articulateusercontent\.com/],
    headers: { 'content-security-policy': /articulate(?:usercontent)?\.com/ } },
  { id: 'microsoft-sharepoint', category: 'docs', spf: /include:sharepointonline\.com/i,
    headers: { microsoftsharepointteamservices: /./, sprequestguid: /./, 'content-security-policy': /(?<![a-z0-9-])[a-z0-9-]{1,63}\.sharepoint\.com/ },
    html: [/https:\/\/[a-z0-9-]+\.sharepoint\.com\//] },
  { id: 'google-docs', category: 'docs', html: [/docs\.google\.com\/(?:document|spreadsheets|presentation)\/d\//] },

  // ---- Design ----
  { id: 'figma', category: 'design', txt: [/^figma-domain-verification=/], html: [/(?:www\.)?figma\.com\/(?:file|design|proto|embed)\b/] },
  // Adobe's Admin Console asks for this record to set up company sign-in: an enterprise Adobe account
  // (Creative Cloud with InDesign and Illustrator, or Acrobat). On 4% of the top Swiss sites, so context only.
  { id: 'adobe-indesign', category: 'design', context: true, txt: [/^adobe-idp-site-verification=/], note: ADOBE_NOTE },
  { id: 'adobe-illustrator', category: 'design', context: true, txt: [/^adobe-idp-site-verification=/], note: ADOBE_NOTE },

  // ---- Collaboration ----
  { id: 'notion', category: 'collaboration', txt: [/^notion-domain-verification=/, /^notion_verify_/i],
    cname: /^external\.notion\.site$/, html: [/https:\/\/[a-z0-9-]+\.notion\.site\//] },
  { id: 'salesforce-slack', category: 'collaboration', txt: [/^slack-domain-verification=/], html: [/join\.slack\.com\/t\//] },
  { id: 'monday-com', category: 'collaboration', txt: [/^monday-com-verification=/], html: [/(?:forms|view)\.monday\.com\//] },
  { id: 'atlassian-trello', category: 'collaboration', html: [/trello\.com\/[bc]\/[A-Za-z0-9]{8}/], headers: { 'content-security-policy': /trello\.com/ } },
  { id: 'adobe-workfront', category: 'collaboration', spf: /include:spf\.workfront\.com/i, cname: /\.my\.workfront\.com$/ },

  // ---- Developer tools ----
  { id: 'github', category: 'developer', cname: /\.github\.io$/,
    html: [/href=["']https:\/\/github\.com\/[A-Za-z0-9-]+\/?["']/] },
  { id: 'gitlab', category: 'developer', cname: /\.gitlab\.io$/, txt: [/gitlab-pages-verification-code=/],
    html: [/href=["']https:\/\/gitlab\.com\/[A-Za-z0-9_.-]+\/?["']/] },
  { id: 'atlassian-bitbucket', category: 'developer', cname: /\.bitbucket\.io$/, html: [/href=["']https:\/\/bitbucket\.org\/[A-Za-z0-9_.-]+\/?["']/] },

  // ---- Data and BI ----
  { id: 'microsoft-power-bi', category: 'data', html: [/app\.powerbi\.com\/(?:view|reportEmbed)/],
    headers: { 'content-security-policy': /app\.powerbi\.com/ } },
  { id: 'salesforce-tableau', category: 'data', html: [/public\.tableau\.com\/(?:views|app\/profile)|tableauusercontent\.com/],
    headers: { 'content-security-policy': /tableau(?:usercontent)?\.com/ } },
  { id: 'snowflake', category: 'data', txt: [/^snowflake-verification=/] },

  // ---- AI: company accounts verify their e-mail domain ----
  { id: 'claude-chatgpt-and-copilot', category: 'ai', txt: [/^anthropic-domain-verification-/, /^openai-domain-verification=/],
    note: 'The record shows a company account with Anthropic (Claude) or OpenAI (ChatGPT); the evidence says which. Microsoft Copilot comes with Microsoft 365 and leaves no record of its own.' },
  { id: 'mistral-ai', category: 'ai', txt: [/^mistral-domain-verification=/] },

  // ---- Automation ----
  { id: 'n8n', category: 'automation', html: [/@n8n\/chat/], headers: { 'content-security-policy': /n8n\.cloud|\bn8n\./ },
    cname: /\.app\.n8n\.cloud$/, sub: [/<title>n8n\.io - /i, /n8n:config:/] },

  // ---- Marketing ----
  { id: 'salesforce-marketing-cloud', category: 'marketing', spf: /exacttarget\.com/i,
    html: [/\.exacttarget\.com\//, /\.marketingcloudapps\.com/] },

  // ---- Workplace (context only: very common, not a prospect signal by themselves) ----
  { id: 'microsoft-365', category: 'workplace', context: true, spf: /include:spf\.protection\.outlook\.com/i, txt: [/^MS=ms\d+$/] },
  { id: 'google-workspace', category: 'workplace', context: true, spf: /include:_spf\.google\.com/i },
  { id: 'atlassian-cloud', category: 'workplace', context: true, txt: [/^atlassian-domain-verification=/] },
  { id: 'salesforce', category: 'workplace', context: true, spf: /include:_spf\.salesforce\.com/i },

  // ---- PIM ----
  { id: 'akeneo-pim', category: 'pim', cname: /cloud\.akeneo\.com$/, sub: [/Akeneo/, /\/bundles\/pimui\//] },
  { id: 'atropim', category: 'pim', sub: [/AtroPIM|AtroCore/] },
  { id: 'pimcore', category: 'pim', headers: { 'x-powered-by': /pimcore/i },
    html: [/\/image-thumb__\d+__/, /\/bundles\/pimcore[a-z]*\//], sub: [/pimcore/i] },

  // ---- Front-end frameworks (context only). Markers from each project's own source or docs (26 Dec 2026):
  // React: data-reactroot on the server-rendered root (React 16 changelog; gone since React 18), and the
  // React frameworks' own data: Next.js (__NEXT_DATA__, self.__next_f), Gatsby (___gatsby), Remix / React Router.
  // Vue: scoped-style attributes data-v-<8 hex> (compiler-sfc), Vue 2's SSR attribute data-server-rendered, Nuxt's root.
  // Angular: ng-version on the root component (packages/core). AngularJS: the ng-app directive.
  // Svelte: scoped-style classes svelte-<hash> (docs); SvelteKit: its __sveltekit_<id> global and the template's data-sveltekit-preload-*.
  { id: 'react', category: 'frontend', context: true, html: [/\bdata-reactroot\b/, /id=["']__NEXT_DATA__["']/, /\bself\.__next_f\b/, /id=["']___gatsby["']/, /\b__remixContext\b/, /\b__reactRouterContext\b/],
    note: 'Next.js, Gatsby and Remix sites count as React too. ' + FRONTEND_NOTE },
  { id: 'vuejs', category: 'frontend', context: true, html: [/\bdata-v-[0-9a-f]{8}\b/, /\bdata-server-rendered=["']true["']/, /id=["']__nuxt["']/],
    note: 'Nuxt sites count as Vue too. ' + FRONTEND_NOTE },
  { id: 'angular', category: 'frontend', context: true, html: [/\bng-version=["']\d/], note: FRONTEND_NOTE },
  { id: 'angularjs', category: 'frontend', context: true, html: [/<(?:html|body|div|main|section)\b[^>]{0,400}?\s(?:data-)?ng-app\b/],
    note: 'AngularJS (1.x, end of support in January 2022), not today\'s Angular. ' + FRONTEND_NOTE },
  { id: 'svelte', category: 'frontend', context: true, html: [/\bsvelte-(?=[a-z]{0,7}\d)[a-z0-9]{5,8}\b/, /\b__sveltekit_[a-z0-9]{1,20}\b/], note: FRONTEND_NOTE },
  { id: 'sveltekit', category: 'frontend', context: true, html: [/\b__sveltekit_[a-z0-9]{1,20}\b/, /\bdata-sveltekit-preload-(?:data|code)\b/], note: FRONTEND_NOTE },
  { id: 'remix', category: 'frontend', context: true, html: [/\b__remixContext\b/, /\b__reactRouterContext\b/], note: FRONTEND_NOTE },
  { id: 'alpinejs', category: 'frontend', context: true, html: [/\sx-data(?:=|[\s>])/, /\/\/(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/alpinejs@/], note: FRONTEND_NOTE },
  { id: 'htmx', category: 'frontend', context: true, html: [/\shx-(?:get|post|put|patch|delete|boost)=/, /\/\/(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/htmx\.org@/], note: FRONTEND_NOTE },

  // ---- Web servers (context only): the Server header (X-Powered-By for Express). Values from each server's own
  // docs or source (26 Dec 2026): nginx (server_tokens), Apache httpd (ServerTokens, "Apache/2.4.2"; not
  // Apache-Coyote, which is Tomcat), IIS (Microsoft-IIS/<version>, removeServerHeader), LiteSpeed (Server Signature),
  // Caddy (ServerHeader = "Caddy"), OpenResty (openresty.org), Express (X-Powered-By: Express), Kestrel (ServerName = "Kestrel").
  { id: 'nginx', category: 'server', context: true, headers: { server: /^nginx\b/i }, note: SERVER_NOTE },
  { id: 'apache', category: 'server', context: true, headers: { server: /^Apache(?![-\w])/ }, note: SERVER_NOTE },
  { id: 'iis', category: 'server', context: true, headers: { server: /^Microsoft-IIS\b/i }, note: SERVER_NOTE },
  { id: 'litespeed', category: 'server', context: true, headers: { server: /^LiteSpeed\b/i }, note: SERVER_NOTE },
  { id: 'caddy', category: 'server', context: true, headers: { server: /^Caddy\b/ }, note: SERVER_NOTE },
  { id: 'openresty', category: 'server', context: true, headers: { server: /^openresty\b/i }, note: 'OpenResty is nginx with Lua. ' + SERVER_NOTE },
  { id: 'express', category: 'server', context: true, headers: { 'x-powered-by': /^Express\b/ },
    note: 'Express runs on Node.js. Express sends X-Powered-By: Express unless the app switches it off; plain Node.js servers send nothing that names them. Context only.' },
  { id: 'kestrel', category: 'server', context: true, headers: { server: /^Kestrel\b/ }, note: 'Kestrel is ASP.NET Core\'s own server (.NET). ' + SERVER_NOTE },

  // ---- Hosting (context only). Headers seen on each host's own site (26 Dec 2026); CNAME targets from each host's
  // custom-domain docs: Vercel cname.vercel-dns(-N).com and the _vercel TXT vc-domain-verify=; Netlify <site>.netlify.app;
  // Railway <id>.up.railway.app; Fly.io <app>.fly.dev; Render <app>.onrender.com; Bolt site-dns.bolt.host; Cloudflare Pages
  // <site>.pages.dev; GitHub Pages <user>.github.io; Lovable the _lovable TXT lovable_verify= and /lovable-uploads/ files.
  { id: 'vercel', category: 'hosting', context: true, headers: { server: /^Vercel$/i, 'x-vercel-id': /./ },
    cname: /(?:^|\.)vercel-dns(?:-\d{1,4})?\.com$/, txtAt: { label: '_vercel', re: /^vc-domain-verify=/ }, note: HOSTING_NOTE },
  { id: 'netlify', category: 'hosting', context: true, headers: { server: /^Netlify$/i, 'x-nf-request-id': /./ }, cname: /\.netlify\.(?:app|com)$/, note: HOSTING_NOTE },
  { id: 'railway', category: 'hosting', context: true, headers: { server: /^railway\b/i, 'x-railway-request-id': /./ }, cname: /\.up\.railway\.app$/, note: HOSTING_NOTE },
  { id: 'fly-io', category: 'hosting', context: true, headers: { server: /^Fly\//, 'fly-request-id': /./ }, cname: /\.fly\.dev$/, note: HOSTING_NOTE },
  { id: 'render', category: 'hosting', context: true, headers: { 'x-render-origin-server': /^Render$/i, 'rndr-id': /./ }, cname: /\.onrender\.com$/, note: HOSTING_NOTE },
  { id: 'github-pages', category: 'hosting', context: true, headers: { server: /^GitHub\.com$/ }, cname: /\.github\.io$/, note: HOSTING_NOTE },
  { id: 'cloudflare-pages', category: 'hosting', context: true, cname: /\.pages\.dev$/, note: HOSTING_NOTE },
  { id: 'bolt', category: 'hosting', context: true, cname: /(?:^|\.)bolt\.host$/, note: 'Bolt (bolt.new) hosting: www points to site-dns.bolt.host. ' + HOSTING_NOTE },
  { id: 'lovable', category: 'hosting', context: true, txtAt: { label: '_lovable', re: /^lovable_verify=/ }, html: [/\/lovable-uploads\//, /\/__l5e\/assets-v\d{1,3}\//],
    ptr: /^lovable-app-[a-z0-9-]{1,40}\.p\.l5e\.io$/,
    note: 'Lovable: the domain verification record _lovable (lovable_verify=…), files under /lovable-uploads/ or /__l5e/assets-v1/, or the site\'s address named lovable-app-….p.l5e.io (reverse DNS; this works even when Cloudflare in front of Lovable blocks the scanner). Context only.' },
  // Swiss web hosts: the customer nameservers from each host's own help pages (cyon, Hostpoint,
  // Infomaniak, Nine, hosttech, METANET, green.ch) or, without such a page, the host's own domain and
  // real customer domains (DEVELOPER.md, Facts); the server names from reverse DNS of customer sites.
  { id: 'hostpoint', category: 'hosting', context: true, ns: /(?:^|\.)hostpoint\.ch$/, ptr: /\.hostpoint\.ch$/, note: SWISS_HOST_NOTE },
  { id: 'infomaniak', category: 'hosting', context: true, ns: /\.infomaniak\.(?:ch|com)$/, ptr: /\.infomaniak\.(?:ch|com)$/, note: SWISS_HOST_NOTE },
  { id: 'cyon', category: 'hosting', context: true, ns: /^ns\d\.cyon\.ch$/, ptr: /\.cyon\.(?:net|ch)$/, note: SWISS_HOST_NOTE },
  { id: 'nine', category: 'hosting', context: true, ns: /\.nine\.ch$/, ptr: /\.nine\.ch$/, note: SWISS_HOST_NOTE },
  { id: 'metanet', category: 'hosting', context: true, ns: /\.(?:metanet\.ch|ch-meta\.net|ch-inter\.net|sui-inter\.net)$/, ptr: /\.(?:metanet\.ch|sui-inter\.net)$/, note: SWISS_HOST_NOTE },
  { id: 'hosttech', category: 'hosting', context: true, ns: /\.hosttech\.(?:ch|eu)$/, ptr: /\.hosttech\.(?:ch|eu)$/, note: SWISS_HOST_NOTE },
  { id: 'green-ch', category: 'hosting', context: true, ns: /^ns\d\.namesrv\.(?:ch|net|io)$/, note: SWISS_HOST_NOTE },
  { id: 'novatrend', category: 'hosting', context: true, ns: /\.tophost\.ch$/, ptr: /\.(?:tophost|novatrend)\.ch$/, note: SWISS_HOST_NOTE },
  { id: 'webland', category: 'hosting', context: true, ns: /\.webland\.ch$/, ptr: /\.webland\.ch$/, note: SWISS_HOST_NOTE },
  { id: 'hostfactory', category: 'hosting', context: true, ns: /\.hostfactory\.ch$/, ptr: /\.hostfactory\.ch$/, note: SWISS_HOST_NOTE },
  { id: 'kreativmedia', category: 'hosting', context: true, ns: /\.kreativmedia\.ch$/, ptr: /\.kreativmedia\.ch$/, note: SWISS_HOST_NOTE },
  { id: 'swizzonic', category: 'hosting', context: true, ns: /\.swizzonic\.(?:ch|swiss)$/, note: SWISS_HOST_NOTE },
  { id: 'netzone', category: 'hosting', context: true, ns: /\.netzone\.ch$/, note: SWISS_HOST_NOTE },
  { id: 'exoscale', category: 'hosting', context: true, ns: /^ns1\.exoscale\.(?:ch|com|io|net)$/, ptr: /\.exoscale\.net$/, note: 'Swiss cloud (servers, not shared hosting). ' + SWISS_HOST_NOTE },
  { id: 'cloudscale', category: 'hosting', context: true, ns: /\.cloudscale\.ch$/, ptr: /\.cloudscale\.ch$/, note: 'Swiss cloud (servers, not shared hosting). ' + SWISS_HOST_NOTE },
  { id: 'iway', category: 'hosting', context: true, ptr: /\.iway\.ch$/, note: SWISS_HOST_NOTE },
  // Cloudflare's bot check (Challenge Page) answered instead of the homepage: set in detect.ts from the
  // cf-mitigated: challenge header, so the page couldn't be read. Context only.
  { id: 'cloudflare-bot-check', category: 'hosting', context: true,
    testInfo: 'The homepage answered with Cloudflare\'s bot check instead of the page (header cf-mitigated: challenge)',
    note: 'The scanner couldn\'t read the page: systems that only show in it (CMS, languages, title) are missing, and only DNS signals count. A browser usually passes the check.' },
  { id: 'cloudflare', category: 'hosting', context: true, headers: { server: /^cloudflare$/i },
    note: 'Cloudflare in front of the site (CDN and protection): the real host is hidden behind it. Context only.' },
];

/** Every tool id, in output order (fingerprints, then the DNS-based ones). */
export const TOOL_IDS: string[] = [...FINGERPRINTS.map((f) => f.id), 'mailchimp', 'hubspot'];

export const CATEGORY = new Map<string, Category>([
  ...FINGERPRINTS.map((f) => [f.id, f.category] as const),
  ['mailchimp', 'email'],
  ['hubspot', 'marketing'],
]);

/** Human names for the GUI and the docs. */
export const TOOL_NAMES: Record<string, string> = {
  wordpress: 'WordPress', drupal: 'Drupal', typo3: 'TYPO3', joomla: 'Joomla', contao: 'Contao', 'craft-cms': 'Craft CMS',
  neos: 'Neos', umbraco: 'Umbraco', silverstripe: 'Silverstripe', wagtail: 'Wagtail', 'django-cms': 'django CMS',
  ghost: 'Ghost', grav: 'Grav', 'orchard-core': 'Orchard Core', apostrophecms: 'ApostropheCMS',
  'adobe-experience-manager': 'Adobe Experience Manager', kentico: 'Kentico Xperience', magnolia: 'Magnolia', wix: 'Wix', strapi: 'Strapi',
  directus: 'Directus', 'payload-cms': 'Payload', 'hubspot-cms': 'HubSpot CMS', shopify: 'Shopify', magento: 'Magento',
  prestashop: 'PrestaShop', 'akeneo-pim': 'Akeneo', atropim: 'AtroPIM', pimcore: 'Pimcore', mailchimp: 'Mailchimp',
  hubspot: 'HubSpot', contentful: 'Contentful', sanity: 'Sanity', sitecore: 'Sitecore', 'wordpress-wpml': 'WPML (WordPress)', 'wordpress-polylang': 'Polylang (WordPress)',
  zendesk: 'Zendesk', 'freshworks-freshdesk': 'Freshdesk', intercom: 'Intercom', 'kovai-document360': 'Document360',
  servicenow: 'ServiceNow', 'salesforce-service-cloud': 'Salesforce Service Cloud', 'salesforce-knowledge': 'Salesforce Knowledge (Experience Cloud)',
  'madcap-flare': 'MadCap Flare', 'atlassian-jira': 'Jira (self-hosted)', 'atlassian-confluence': 'Confluence (self-hosted)',
  'salesforce-marketing-cloud': 'Salesforce Marketing Cloud', 'microsoft-365': 'Microsoft 365', 'google-workspace': 'Google Workspace',
  'atlassian-cloud': 'Atlassian Cloud', salesforce: 'Salesforce',
  'rws-tridion': 'RWS Tridion', opentext: 'OpenText', paligo: 'Paligo', 'veeva-vault': 'Veeva Vault', articulate: 'Articulate',
  'microsoft-sharepoint': 'Microsoft SharePoint', 'google-docs': 'Google Docs', figma: 'Figma', 'adobe-indesign': 'Adobe InDesign',
  'adobe-illustrator': 'Adobe Illustrator', notion: 'Notion', 'salesforce-slack': 'Slack', 'monday-com': 'monday.com',
  'atlassian-trello': 'Trello', 'adobe-workfront': 'Adobe Workfront', github: 'GitHub', gitlab: 'GitLab',
  'atlassian-bitbucket': 'Bitbucket', 'microsoft-power-bi': 'Power BI', 'salesforce-tableau': 'Tableau', snowflake: 'Snowflake',
  'claude-chatgpt-and-copilot': 'Claude, ChatGPT and Copilot', 'mistral-ai': 'Mistral AI', n8n: 'n8n',
  weglot: 'Weglot', translatepress: 'TranslatePress', gtranslate: 'GTranslate', 'google-translate-widget': 'Google Translate widget',
  conveythis: 'ConveyThis', localize: 'Localize', 'transifex-live': 'Transifex Live', smartling: 'Smartling', linguise: 'Linguise',
  multilingualpress: 'MultilingualPress',
  hugo: 'Hugo', jekyll: 'Jekyll', gatsby: 'Gatsby', astro: 'Astro', eleventy: 'Eleventy', docusaurus: 'Docusaurus', hexo: 'Hexo',
  mkdocs: 'MkDocs', vitepress: 'VitePress', nextjs: 'Next.js', nuxt: 'Nuxt', 'tanstack-start': 'TanStack Start', 'cloudflare-bot-check': 'Cloudflare bot check', webflow: 'Webflow',
  react: 'React', vuejs: 'Vue.js', angular: 'Angular', angularjs: 'AngularJS', svelte: 'Svelte', sveltekit: 'SvelteKit',
  remix: 'Remix / React Router', alpinejs: 'Alpine.js', htmx: 'htmx',
  nginx: 'nginx', apache: 'Apache HTTP Server', iis: 'Microsoft IIS', litespeed: 'LiteSpeed', caddy: 'Caddy', openresty: 'OpenResty',
  express: 'Node.js (Express)', kestrel: 'Kestrel (ASP.NET Core)',
  vercel: 'Vercel', netlify: 'Netlify', railway: 'Railway', 'fly-io': 'Fly.io', render: 'Render', 'github-pages': 'GitHub Pages',
  'cloudflare-pages': 'Cloudflare Pages', bolt: 'Bolt', lovable: 'Lovable', cloudflare: 'Cloudflare',
  hostpoint: 'Hostpoint', infomaniak: 'Infomaniak', cyon: 'cyon', nine: 'Nine', metanet: 'METANET', hosttech: 'hosttech',
  'green-ch': 'green.ch', novatrend: 'Novatrend', webland: 'Webland', hostfactory: 'Hostfactory', kreativmedia: 'Kreativmedia',
  swizzonic: 'Swizzonic', netzone: 'Netzone', exoscale: 'Exoscale', cloudscale: 'cloudscale.ch', iway: 'iWay',
  squarespace: 'Squarespace', tilda: 'Tilda', jimdo: 'Jimdo', framer: 'Framer', 'wordpress-elementor': 'Elementor (WordPress)',
  woocommerce: 'WooCommerce', shopware: 'Shopware', 'salesforce-commerce-cloud': 'Salesforce Commerce Cloud', 'sap-commerce-cloud': 'SAP Commerce Cloud',
  optimizely: 'Optimizely (Episerver)', coremedia: 'CoreMedia', liferay: 'Liferay', ibexa: 'Ibexa DXP', storyblok: 'Storyblok',
  contentstack: 'Contentstack', hygraph: 'Hygraph', 'concrete-cms': 'Concrete CMS', kirby: 'Kirby', statamic: 'Statamic', processwire: 'ProcessWire',
  bablic: 'Bablic', motionpoint: 'MotionPoint Express', langify: 'langify', transcy: 'Transcy', lokalise: 'Lokalise', phrase: 'Phrase', crowdin: 'Crowdin',
};

/** Translation tools that translate by machine only (a weaker sign than a paid translation workflow). */
export const MACHINE_TRANSLATION = new Set(['gtranslate', 'google-translate-widget', 'transcy']);

/** One line of the "How detection works" explanation: what is looked at, and the pattern. */
export interface Signal {
  where: string;
  pattern?: string;
}

/** A regular expression as people can read it: no escapes, no anchors, (a|b) for groups. */
export function readable(re: RegExp): string {
  return re.source
    .replace(/\(\?:/g, '(')
    .replace(/\\d\+/g, '<digits>')
    .replace(/\\d\{\d+\}/g, '<digits>')
    .replace(/\\d/g, '<digit>')
    .replace(/\[[0-9a-f-]+\]\{\d+\}/gi, '<id>')
    .replace(/\[\^[^\]]*\]\+/g, '…')
    .replace(/\[["'(][^\]]*\]/g, '')
    .replace(/\[[^\]]+\][+*]|\\w\+/g, '<name>')
    .replace(/\[[^\]]+\]/g, '<letter>')
    .replace(/\\b/g, '')
    .replace(/\\s\*|\\s\+/g, ' ')
    .replace(/\\([./\-:()?|*+[\]{}])/g, '$1')
    .replace(/^\^|\$$/g, '')
    .replace(/\.\*\??/g, '…')
    // Top-level alternatives (no groups) read better as a list.
    .replace(/^([^()]*\|[^()]*)$/, (all) => all.split('|').join(', '));
}

const SUBDOMAIN_PAGES = 'pim., akeneo., cms., api., strapi., directus., pimcore., docs., help., jira., confluence., wiki., n8n.';

/** How each tool is recognised, generated from the fingerprints (so it can't drift from the scanner). */
export function signalsFor(id: string): Signal[] {
  if (id === 'mailchimp') {
    return [
      { where: 'DKIM key (k1/k2/k3._domainkey) points to Mailchimp: sends through Mailchimp now', pattern: '*.mcsv.net' },
      { where: 'DKIM key of Mailchimp Transactional (mte1/mte2._domainkey)', pattern: '*.mandrillapp.com' },
      { where: 'SPF record (can be left over from earlier use)', pattern: 'include:servers.mcsv.net, include:spf.mandrillapp.com' },
      { where: 'Signup form or embed on the homepage', pattern: 'list-manage.com, chimpstatic.com, eepurl.com, mailchi.mp/' },
    ];
  }
  if (id === 'hubspot') {
    return [
      { where: 'Tracking script on the homepage (carries the account id; -eu1 = EU data centre)', pattern: 'js.hs-scripts.com/<portal>.js, js-eu1.hs-scripts.com/<portal>.js' },
      { where: 'Forms and chat on the homepage', pattern: 'hsforms.net, hsforms.com, hbspt.forms.create, usemessages.com' },
      { where: 'DKIM key (hs1/hs2._domainkey or hs1-<portal>._domainkey): sends email through HubSpot', pattern: '*.hubspotemail.net' },
      { where: 'SPF record', pattern: 'include:<portal>.spf<nn>.hubspotemail.net' },
      { where: 'Site hosted on HubSpot', pattern: 'see HubSpot CMS' },
    ];
  }
  const fp = FINGERPRINTS.find((f) => f.id === id);
  if (!fp) return [];
  const out: Signal[] = [];
  if (fp.generator) out.push({ where: 'Generator tag on the homepage', pattern: readable(fp.generator) });
  for (const [name, re] of Object.entries(fp.headers ?? {})) {
    if (name === 'content-security-policy') out.push({ where: 'The homepage allows embedding it (Content-Security-Policy header)', pattern: readable(re) });
    else out.push({ where: `Response header ${name}`, pattern: re.source === '.' || re.source === '\\d' ? 'any value' : readable(re) });
  }
  if (fp.cookies) out.push({ where: 'Cookie set by the homepage', pattern: readable(fp.cookies) });
  for (const re of fp.html ?? []) out.push({ where: 'In the homepage HTML', pattern: readable(re) });
  if (fp.testInfo) out.push({ where: fp.testInfo });
  if (fp.cname) {
    const where = fp.category === 'translation' ? 'A language subdomain (en., fr., de., it.) points there (CNAME)' : 'www. or a subdomain (support., help., docs., pim., …) points there (CNAME)';
    out.push({ where, pattern: readable(fp.cname) });
  }
  for (const re of fp.sub ?? []) out.push({ where: `Page on a subdomain (${SUBDOMAIN_PAGES})`, pattern: readable(re) });
  if (fp.spf) out.push({ where: 'SPF record', pattern: readable(fp.spf) });
  for (const re of fp.txt ?? []) out.push({ where: 'DNS verification record (TXT): the company verified its domain with the vendor', pattern: readable(re) + '…' });
  if (fp.txtAt) out.push({ where: `DNS verification record (TXT) at ${fp.txtAt.label}.<domain>`, pattern: readable(fp.txtAt.re) + '…' });
  if (fp.ns) out.push({ where: 'One of the domain\'s nameservers (NS record)', pattern: readable(fp.ns) });
  if (fp.ptr) out.push({ where: 'Reverse DNS name of the website\'s IP address (PTR record)', pattern: readable(fp.ptr) });
  if (fp.note) out.push({ where: fp.note });
  if (id === 'akeneo-pim') out.push({ where: 'Akeneo Cloud instance named like the domain in public certificate logs (weak: may be the parent group)', pattern: '<name>-….cloud.akeneo.com' });
  return out;
}

/** Tools that don't make a domain a result on their own (see Fingerprint.context). */
export const CONTEXT_TOOLS = new Set(FINGERPRINTS.filter((f) => f.context).map((f) => f.id));

/** The labels of the named TXT records the fingerprints read (_lovable, _vercel). */
export const TXT_AT_LABELS = [...new Set(FINGERPRINTS.flatMap((f) => (f.txtAt ? [f.txtAt.label] : [])))];

/** Checks the TXT records found at <label>.<domain> against the fingerprints that read that label. */
export function matchTxtAt(label: string, records: string[], domain: string, ev: Evidence) {
  for (const fp of FINGERPRINTS) {
    if (fp.txtAt?.label !== label) continue;
    const record = records.map((r) => r.trim()).find((r) => fp.txtAt!.re.test(r));
    if (record) ev.add(fp.id, `txt(${label})`, `DNS verification record ${label}.${domain}: ${record.replace(/=(\S{6})\S{4,}$/, '=$1…')}`);
  }
}

/** Checks the SPF record and every TXT record against the DNS fingerprints. */
export function matchTxt(records: string[], spf: string, ev: Evidence) {
  for (const fp of FINGERPRINTS) {
    if (fp.spf && spf && fp.spf.test(spf)) {
      const part = spf.split(/\s+/).find((t) => fp.spf?.test(t)) ?? snippet(spf, fp.spf);
      ev.add(fp.id, 'spf', `The domain's mail settings (SPF record) allow ${part}`);
    }
    for (const re of fp.txt ?? []) {
      const record = records.map((r) => r.trim()).find((r) => re.test(r));
      // The token after the prefix is long and says nothing to people: keep its start.
      if (record) ev.add(fp.id, `txt(${short(re)})`, `DNS verification record: ${record.replace(/=(\S{10})\S{4,}$/, '=$1…').replace(/^(\S{60})\S{4,}$/, '$1…')}`);
    }
  }
}

export const MAILCHIMP_WEB: [string, RegExp][] = [
  ['list-manage', /list-manage\.com/i],
  ['chimpstatic', /chimpstatic\.com/i],
  ['eepurl', /eepurl\.com/i],
  ['mailchi.mp', /mailchi\.mp\//i],
];

/** Tool id → the signals that fired (short labels, in order) and what exactly was found (sentences). */
export class Evidence {
  readonly map = new Map<string, string[]>();
  readonly details = new Map<string, string[]>();
  add(tool: string, signal: string, detail?: string) {
    const list = this.map.get(tool) ?? [];
    if (!list.includes(signal)) list.push(signal);
    this.map.set(tool, list);
    if (detail) {
      const d = this.details.get(tool) ?? [];
      const clean = cleanDetail(detail);
      if (d.length < 4 && !d.includes(clean)) d.push(clean);
      this.details.set(tool, d);
    }
  }
  /** One line per tool, "strapi: https://cms.example.ch/admin shows … · …" (the CSV's `details`). */
  detailString() {
    return this.tools.filter((t) => this.details.has(t)).map((t) => `${t}: ${(this.details.get(t) ?? []).join(' · ')}`).join('\n');
  }
  has(tool: string) {
    return this.map.has(tool);
  }
  get tools(): string[] {
    return TOOL_IDS.filter((t) => this.map.has(t));
  }
  toString() {
    return this.tools.map((t) => `${t}:${(this.map.get(t) ?? []).join('+')}`).join(' ');
  }
}

/** Website text in a detail: one line, no separators of the details format, at most 160 characters. */
function cleanDetail(s: string): string {
  const one = s.replace(/\s+/g, ' ').replace(/ · /g, ' - ').trim();
  return one.length > 160 ? `${one.slice(0, 157)}…` : one;
}

/** The text a pattern matched, widened to the whole URL or attribute value around it ("https://x.ch/wp-content/themes/astra/style.css"). */
export function snippet(hay: string, re: RegExp): string {
  const flags = re.flags.replace('g', '');
  const m = new RegExp(re.source, flags).exec(hay);
  if (!m) return '';
  const start = m.index;
  const end = start + m[0].length;
  let a = start;
  while (a > 0 && start - a < 80 && !/["'\s<>()]/.test(hay[a - 1])) a--;
  let b = end;
  while (b < hay.length && b - end < 80 && !/["'\s<>()]/.test(hay[b])) b++;
  // A match that is itself a whole tag or several words: keep it as it is.
  const widened = /[\s<>"']/.test(m[0]) ? m[0] : hay.slice(a, b);
  return widened.length > 120 ? `${widened.slice(0, 117)}…` : widened;
}

/** A web page as the scanner sees it. */
export interface Page {
  html: string;
  url: string;
  status: number;
  /** Lower-case names. */
  headers: Record<string, string>;
  cookies: string[];
  /** With FetchOptions.binary: the body's bytes. */
  bytes?: Buffer;
}

/** Evidence label for a pattern: the readable form, cut at 40 characters (CSV and tooltips). */
const short = (re: RegExp) => readable(re).slice(0, 40);

/** `<meta name="generator" content="…">` values. */
export function generators(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (!/name=["']?generator/i.test(m[0])) continue;
    const content = /content=["']([^"']*)["']/i.exec(m[0])?.[1];
    if (content) out.push(content.trim());
  }
  return out;
}

/** Checks a homepage against every fingerprint and the Mailchimp forms. Returns the generator tags. */
export function matchPage(page: Page, ev: Evidence): string[] {
  const gens = generators(page.html);
  const cookieNames = page.cookies.map((c) => c.split('=')[0].trim());
  for (const fp of FINGERPRINTS) {
    if (fp.generator) for (const g of gens) if (fp.generator.test(g)) ev.add(fp.id, `generator(${g.slice(0, 30)})`, `The homepage says it's made with "${g.slice(0, 80)}" (generator tag)`);
    if (fp.headers) {
      for (const [name, re] of Object.entries(fp.headers)) {
        const value = page.headers[name];
        if (value === undefined || !re.test(value)) continue;
        if (name === 'content-security-policy') ev.add(fp.id, `csp(${short(re)})`, `The homepage's security header allows embedding ${snippet(value, re)}`);
        else ev.add(fp.id, `header(${name})`, `The server answers with the header ${name}: ${value.slice(0, 60)}`);
      }
    }
    const cookie = fp.cookies ? cookieNames.find((n) => fp.cookies?.test(n)) : undefined;
    if (cookie) ev.add(fp.id, 'cookie', `The homepage sets the cookie ${cookie}`);
    if (fp.html) for (const re of fp.html) if (re.test(page.html)) ev.add(fp.id, `html(${short(re)})`, `The homepage (${page.url}) contains ${snippet(page.html, re)}`);
    const custom = fp.test?.(page.html);
    if (custom) ev.add(fp.id, custom, `The homepage: ${fp.testInfo ?? custom}`);
  }
  for (const [name, re] of MAILCHIMP_WEB) if (re.test(page.html)) ev.add('mailchimp', `form(${name})`, `A Mailchimp signup form or link on the homepage: ${snippet(page.html, re)}`);
  return gens;
}

/** Checks the answer of a probed subdomain (pim.example.ch, cms.example.ch, …). */
export function matchSubdomain(page: Page, host: string, ev: Evidence) {
  const hay = `${Object.entries(page.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}\n${page.html}`;
  for (const fp of FINGERPRINTS) {
    const re = fp.sub?.find((r) => r.test(hay));
    if (re) ev.add(fp.id, `subdomain(${host.split('.')[0]})`, `The subdomain ${host} exists and its page ${page.url} shows ${snippet(hay, re)}`);
  }
}

/** True when any fingerprint reads nameservers or reverse DNS (the scanner skips those lookups otherwise). */
export const READS_NS = FINGERPRINTS.some((f) => f.ns);
export const READS_PTR = FINGERPRINTS.some((f) => f.ptr);

/** Checks the domain's nameservers. */
export function matchNs(servers: string[], domain: string, ev: Evidence) {
  for (const fp of FINGERPRINTS) {
    const server = fp.ns && servers.find((n) => fp.ns!.test(n));
    if (server) ev.add(fp.id, `ns(${server})`, `The DNS of ${domain} is managed there: nameserver ${server}`);
  }
}

/** Checks the reverse DNS name of the website's IP address. */
export function matchPtr(name: string, ip: string, host: string, ev: Evidence) {
  for (const fp of FINGERPRINTS) if (fp.ptr?.test(name)) ev.add(fp.id, `ptr(${name})`, `${host} runs on ${ip}, a server named ${name} (reverse DNS)`);
}

/** Checks a CNAME target. */
export function matchCname(target: string, label: string, ev: Evidence, domain = '') {
  const host = domain ? `${label}.${domain}` : `${label}.`;
  for (const fp of FINGERPRINTS) if (fp.cname?.test(target)) ev.add(fp.id, `cname(${label}→${target})`, `${host} points to ${target} (DNS CNAME), a host of this service`);
}

// ---- HubSpot (CRM / marketing) ----
// Products: tracking (analytics script), forms, chat, email (sending domain authenticated),
// cms (site hosted on HubSpot). Most signals carry the portal (account) id; "-eu1" hosts mean
// the account lives in HubSpot's EU data centre.
const HUBSPOT_HTML: [product: string, re: RegExp][] = [
  ['tracking', /\/\/js(?:-eu1|-na\d)?\.hs-scripts\.com\/(\d+)\.js/g],
  ['tracking', /\/\/js(?:-eu1|-na\d)?\.hs-analytics\.net\/analytics\/\d+\/(\d+)\.js/g],
  ['tracking', /id=["']hs-script-loader["']/g],
  ['forms', /\/\/js(?:-eu1|-na\d)?\.hsforms\.net\//g],
  ['forms', /\/\/(?:share|forms)(?:-eu1)?\.hsforms\.com\//g],
  ['forms', /hbspt\.forms\.create\(\s*\{[^}]*?portalId["']?\s*:\s*["']?(\d+)/g],
  ['chat', /\/\/js(?:-eu1)?\.usemessages\.com\//g],
];

export const HUBSPOT_PRODUCTS = ['cms', 'email', 'forms', 'chat', 'tracking'];

export class HubSpot {
  readonly products = new Set<string>();
  readonly portals = new Map<string, number>();
  eu = false;
  /** A HubSpot host was seen (so the region is known). */
  hostSeen = false;

  /** "123456" and the like come from HubSpot's docs being copied into SPF records. */
  portal(id: string | undefined) {
    if (id && /^\d{1,12}$/.test(id) && !/^(?:0+|1234\d*)$/.test(id)) this.portals.set(id, (this.portals.get(id) ?? 0) + 1);
  }

  get mainPortal(): string {
    return [...this.portals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  }

  get region(): string {
    return this.eu ? 'eu1' : this.hostSeen ? 'na1' : '';
  }

  scanHtml(html: string, ev: Evidence) {
    for (const [product, re] of HUBSPOT_HTML) {
      for (const m of html.matchAll(re)) {
        this.hostSeen = true;
        this.products.add(product);
        this.portal(m[1]);
        if (m[0].includes('-eu1')) this.eu = true;
        ev.add('hubspot', product, `HubSpot ${product} on the homepage: ${snippet(html, new RegExp(re.source))}`);
      }
    }
    if (this.hostSeen && /hubspotusercontent-eu1\.net|js-eu1\.h|-eu1\.hubspot/.test(html)) this.eu = true;
  }

  dkim(targets: (string | null)[], ev: Evidence) {
    const target = targets.find((c) => c?.endsWith('hubspotemail.net'));
    if (target) {
      this.products.add('email');
      ev.add('hubspot', 'dkim', `The domain's e-mail signing key (DKIM) points to ${target}: it sends e-mail through HubSpot`);
    }
  }

  spf(record: string, ev: Evidence) {
    const m = /include:(?:(\d+)\.)?[a-z0-9.-]*hubspotemail\.net/i.exec(record);
    if (!m) return;
    this.products.add('email');
    this.portal(m[1]);
    ev.add('hubspot', 'spf', `The domain's mail settings (SPF record) allow ${m[0]}`);
  }

  wwwCname(target: string | null) {
    if (!target || !/hscoscdn|hs-sites/.test(target)) return;
    this.products.add('cms');
    this.portal(/^(\d+)\./.exec(target)?.[1]);
    this.hostSeen = true;
    if (target.includes('-eu1')) this.eu = true;
  }
}
