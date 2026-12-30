import { AccessList } from '../src/access.js';
import { Activity } from '../src/activity.js';
import { FixedDiskMeter, PostgresDiskMeter, type DiskMeter } from '../src/store/disk.js';
import { diskGuard } from '../src/scan/sources.js';
import pg from 'pg';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const MiB = 1024 * 1024;
import { Zefix, findIdentity, fromGazette, sizeHint, findUids, legalNames, nameMatchesLabel, normalizeName, parseCandidates, formatCandidate, validUid, zefixNames } from '../src/scan/company.js';
import { csvCell } from '../src/scan/csv.js';
import { normalizeDomain, scanDomain } from '../src/scan/detect.js';
import type { Dns } from '../src/scan/dns.js';
import { Runner } from '../src/scan/runner.js';
import { CATEGORY, CONTEXT_TOOLS, Evidence, HubSpot, TXT_AT_LABELS, matchCname, matchPage, matchTxtAt, type Page } from '../src/scan/fingerprints.js';
import { guardedLookup, isPrivateAddress, siteFetcher, type SiteFetcher } from '../src/scan/http.js';
import { createWebStackAtlas } from '../src/scan/index.js';
import { MemoryScanStore, PostgresScanStore, type DomainQuery, type Job, type ScanStore } from '../src/scan/store.js';
import { emptyRow } from '../src/scan/detect.js';
import { TooSlow, withinTime } from '../src/scan/guard.js';
import { SORTS, type SortKey } from '../src/scan/sort.js';
import { PluginCatalog, SNAPSHOT, parseIntegrationsPage, readIntegrationsPage } from '../src/scan/plugins.js';
import { uploadColumns } from '../src/scan/sources.js';
import { pickKnownSubdomains } from '../src/scan/detect.js';
import { ensureDatabase } from '../src/store/database.js';
import { DEFAULT_ZONE, startScanStandIn, type ScanStandIn, type ScanStandInOptions } from './standin/scan.js';
import { API, AUTH, testConfig } from './helpers.js';

const page = (html: string, extra: Partial<Page> = {}): Page => ({ html, url: 'https://www.example.ch/', status: 200, headers: {}, cookies: [], ...extra });

describe('fingerprints', () => {
  it('reads generator tags, paths, headers and cookies', () => {
    const ev = new Evidence();
    matchPage(page('<meta name="generator" content="Contao Open Source CMS"><link href="/bundles/contaocore/x.css">', {
      headers: { 'x-powered-by': 'Craft CMS' }, cookies: ['PrestaShop-abc=1; path=/'],
    }), ev);
    expect(ev.tools).toEqual(['contao', 'craft-cms', 'prestashop']);
    expect(ev.toString()).toContain('contao:generator(Contao Open Source CMS)+html(');
  });

  it('recognises Kentico Xperience by its file URLs and cookies (docs.kentico.com/13)', () => {
    const tools = (html: string, extra: Partial<Page> = {}) => { const ev = new Evidence(); matchPage(page(html, extra), ev); return ev.tools; };
    expect(tools('<img src="/getmedia/0140bccc-9d47-41ea-94a9-ca5d35b2964c/sample_image.jpg">')).toEqual(['kentico']);
    expect(tools('<a href="https://www.example.ch/getattachment/0140bccc-9d47-41ea-94a9-ca5d35b2964c/brochure.pdf">')).toEqual(['kentico']);
    expect(tools('', { cookies: ['CMSPreferredCulture=de-CH; path=/'] })).toEqual(['kentico']);
    expect(tools('', { cookies: ['CMSCookieLevel=1000; path=/'] })).toEqual(['kentico']);
    expect(tools('<a href="/getmedia/latest">news</a>', { cookies: ['CMSsomething=1'] })).toEqual([]);
    // Xperience by Kentico, as on our own Dancing Goat install.
    expect(tools('<img src="/getContentAsset/224f43c1-e456-4dfe-af12-ad151c19d0d6/cc721195-df8f-4799-b974-5ade63036cab/cafe-boston.webp?language=en">')).toEqual(['kentico']);
    expect(tools('<script src="/_content/Kentico.Content.Web.Rcl/Content/Bundles/Public/systemFormComponents.min.js"></script>')).toEqual(['kentico']);
    expect(tools('<form action="/kentico.resource/activities/kenticoactivitylogger/logger.js">')).toEqual(['kentico']);
    expect(tools('', { cookies: ['CurrentContact=1ea1bbb5-94e3-4706-b19a-219ae46fe5d1%7Csecure; path=/'] })).toEqual(['kentico']);
    expect(CATEGORY.get('kentico')).toBe('cms');
  });

  it('recognises Webflow by its tag, attributes, assets and CNAME (as on webflow.com and in its help)', () => {
    const tools = (html: string) => { const ev = new Evidence(); matchPage(page(html), ev); return ev.tools; };
    expect(tools('<html data-wf-domain="x.com" data-wf-page="686294e363eb7e215bd2334b" data-wf-site="686294e263eb7e215bd232f7" lang="en"><head><meta content="Webflow" name="generator"/>')).toEqual(['webflow']);
    expect(tools('<link href="https://cdn.prod.website-files.com/686294e263eb7e215bd232f7/css/site.css" rel="stylesheet">')).toEqual(['webflow']);
    expect(tools('<div data-wf-page="x">')).toEqual([]); // only on <html>
    for (const target of ['cdn.webflow.com', 'proxy-ssl.webflow.com']) {
      const ev = new Evidence();
      matchCname(target, 'www', ev, 'example.ch');
      expect(ev.tools).toEqual(['webflow']);
    }
    expect(CATEGORY.get('webflow')).toBe('cms');
    expect(CONTEXT_TOOLS.has('webflow')).toBe(false);
  });

  it('recognises website builders, shops, more CMS and translation tools (as on the vendors\' sites and docs)', () => {
    const tools = (html: string, extra: Partial<Page> = {}) => { const ev = new Evidence(); matchPage(page(html, extra), ev); return ev.tools; };
    const cname = (target: string) => { const ev = new Evidence(); matchCname(target, 'www', ev, 'example.ch'); return ev.tools; };
    // Builders
    expect(tools('<!-- This is Squarespace. --><script src="https://static1.squarespace.com/static/vta/x.js"></script>')).toEqual(['squarespace']);
    expect(cname('ext-cust.squarespace.com')).toEqual(['squarespace']);
    expect(tools('<link href="https://static.tildacdn.com/css/tilda-grid-3.0.min.css"><div data-tilda-mode="published">')).toEqual(['tilda']);
    expect(cname('web.jimdo.com')).toEqual(['jimdo']);
    expect(tools('<meta name="generator" content="Framer 3ee48c3"><img src="https://framerusercontent.com/images/a.png">')).toEqual(['framer']);
    expect(tools('<meta name="generator" content="Elementor 4.4.2; features: e_font_icon_svg"><link href="/wp-content/plugins/elementor/assets/x.css">'))
      .toEqual(['wordpress', 'wordpress-elementor']); // the plugin folder is WordPress too
    // Shops
    expect(tools('<meta name="generator" content="WooCommerce 11.5.0"><link href="/wp-content/plugins/woocommerce/assets/css/x.css">')).toEqual(['wordpress', 'woocommerce']);
    expect(tools('<script src="/theme/29e0a738fd32446946076dc2d697194c/js/storefront/storefront.js"></script>')).toEqual(['shopware']);
    expect(tools('', { headers: { 'sw-language-id': '018b3c891e6471cd89f9bcc9ed0d9300' } })).toEqual(['shopware']);
    expect(tools('<link href="/themes/Frontend/Responsive/frontend/_public/x.css"><link href="/web/cache/1797851586_56c96f69e3158960ef77819eaa5c54ff.css">')).toEqual(['shopware']);
    expect(tools('<a href="https://www.cloudkicks.com/on/demandware.store/Sites-cloudkicks-Site/default/Search-Show?cgid=mens">')).toEqual(['salesforce-commerce-cloud']);
    expect(tools('<img src="https://img.example.com/medias/?context=bWFzdGVyfGltYWdlc3wxNzAwM3xpbWFnZS9qcGVn">')).toEqual(['sap-commerce-cloud']);
    expect(tools('<img src="/medias/logo.png?context=other">')).toEqual([]);
    // CMS
    expect(tools('<img src="/globalassets/images/hero.jpg">')).toEqual(['optimizely']);
    expect(tools('<img src="/resource/blob/89666/73c5b2d117638cd7dbb182278381d29c/x.jpg">')).toEqual(['coremedia']);
    expect(tools('<script src="/o/frontend-js-clay-web/x.js"></script>')).toEqual(['liferay']);
    expect(tools('', { headers: { 'x-powered-by': 'Ibexa Commerce v5' } })).toEqual(['ibexa']);
    expect(tools('<img src="https://a.storyblok.com/f/113473/x/15bc0a932d/logo.svg">')).toEqual(['storyblok']);
    expect(tools('<img src="https://images.contentstack.io/v3/assets/blt1/x.png">')).toEqual(['contentstack']);
    expect(tools('<img src="https://eu-central-1-shared-euc1-02.graphassets.com/abc/x">')).toEqual(['hygraph']);
    expect(tools('<meta name="generator" content="Concrete CMS"><script src="/concrete/js/jquery.js">')).toEqual(['concrete-cms']);
    expect(tools('<img src="/media/pages/home/writing/aa858cff43-1750751812/photo.jpg">')).toEqual(['kirby']);
    expect(tools('<img src="/media/pages/blog/article-title/2993879520-1558446294/x.jpg">')).toEqual(['kirby']);
    expect(tools('', { headers: { 'x-powered-by': 'Statamic' } })).toEqual(['statamic']);
    expect(tools('', { headers: { 'x-powered-by': 'ProcessWire CMS, ProCache' } })).toEqual(['processwire']);
    // Translation tools
    expect(tools('<script src="https://edge.bablic.com/moxie.min.js" data-oljs="P1"></script>')).toEqual(['bablic']);
    expect(tools('<select id="ly-languages-switcher">')).toEqual(['langify']);
    expect(tools('<span class="transcy-money">CHF 20</span>')).toEqual(['transcy']);
    expect(tools('<script>a.src = ["https://app.lokalise.com/live-js/script.min.js?"]</script>')).toEqual(['lokalise']);
    expect(tools('<script type="module" src="https://cdn.phrase.com/strings/plugins/editor/latest/ice/index.js"></script>')).toEqual(['phrase']);
    expect(tools("<script>var _jipt = []; _jipt.push(['project', 'acme']);</script>")).toEqual(['crowdin']);
    for (const id of ['squarespace', 'woocommerce', 'shopware', 'optimizely', 'bablic']) expect(CONTEXT_TOOLS.has(id)).toBe(false);
    expect(CATEGORY.get('shopware')).toBe('ecommerce');
    expect(CATEGORY.get('crowdin')).toBe('translation');
  });

  it('recognises hosts from headers, CNAMEs and their verification records, context only', () => {
    const tools = (html: string, extra: Partial<Page> = {}) => { const ev = new Evidence(); matchPage(page(html, extra), ev); return ev.tools; };
    const cname = (target: string) => { const ev = new Evidence(); matchCname(target, 'www', ev, 'example.ch'); return ev.tools; };
    expect(tools('', { headers: { server: 'Vercel', 'x-vercel-id': 'cle1::abc' } })).toEqual(['vercel']);
    expect(tools('', { headers: { server: 'Netlify', 'x-nf-request-id': '01MAS' } })).toEqual(['netlify']);
    expect(tools('', { headers: { server: 'railway-hikari', 'x-railway-request-id': 'J8U' } })).toEqual(['railway']);
    expect(tools('', { headers: { server: 'Fly/4477299af (2026-12-18)', 'fly-request-id': '01M' } })).toEqual(['fly-io']);
    expect(tools('', { headers: { server: 'cloudflare', 'x-render-origin-server': 'Render', 'rndr-id': '44e4' } })).toEqual(['render', 'cloudflare']);
    expect(tools('', { headers: { server: 'GitHub.com' } })).toEqual(['github-pages']);
    expect(tools('<img src="/lovable-uploads/0f1e.png">', { headers: { server: 'cloudflare' } })).toEqual(['lovable', 'cloudflare']);
    expect(cname('cname.vercel-dns.com')).toEqual(['vercel']);
    expect(cname('76a8b.vercel-dns-016.com')).toEqual(['vercel']);
    expect(cname('acme.netlify.app')).toEqual(['netlify']);
    expect(cname('g05ns7.up.railway.app')).toEqual(['railway']);
    expect(cname('acme.fly.dev')).toEqual(['fly-io']);
    expect(cname('acme.onrender.com')).toEqual(['render']);
    expect(cname('site-dns.bolt.host')).toEqual(['bolt']);
    expect(cname('acme.pages.dev')).toEqual(['cloudflare-pages']);
    const ev = new Evidence();
    matchTxtAt('_lovable', ['lovable_verify=abcdef123456'], 'example.ch', ev);
    matchTxtAt('_vercel', ['vc-domain-verify=example.ch,abc123def'], 'example.ch', ev);
    expect(ev.tools).toEqual(['vercel', 'lovable']);
    expect(TXT_AT_LABELS.sort()).toEqual(['_lovable', '_vercel']);
    for (const id of ['vercel', 'lovable', 'cloudflare']) { expect(CONTEXT_TOOLS.has(id)).toBe(true); expect(CATEGORY.get(id)).toBe('hosting'); }
  });

  it('recognises front-end frameworks and web servers, context only', () => {
    const tools = (html: string, extra: Partial<Page> = {}) => { const ev = new Evidence(); matchPage(page(html, extra), ev); return ev.tools; };
    expect(tools('<div data-reactroot="">x</div>')).toEqual(['react']);
    expect(tools('<script>(self.__next_f=self.__next_f||[]).push([0])</script>')).toEqual(['react']);
    expect(tools('<div data-v-7ba5bd90 class="card">')).toEqual(['vuejs']);
    expect(tools('<div id="app" data-server-rendered="true">')).toEqual(['vuejs']);
    expect(tools('<app-root ng-version="19.2.1">')).toEqual(['angular']);
    expect(tools('<html ng-app="docsApp" ng-strict-di>')).toEqual(['angularjs']);
    expect(tools('<p class="intro svelte-1ux0rz8">')).toEqual(['svelte']);
    expect(tools('<body data-sveltekit-preload-data="hover"><script>__sveltekit_1x2y = {}</script>')).toEqual(['svelte', 'sveltekit']);
    expect(tools('<script>window.__reactRouterContext = {}</script>')).toEqual(['react', 'remix']);
    expect(tools('<div x-data="{ open: false }">')).toEqual(['alpinejs']);
    expect(tools('<button hx-post="/clicked">')).toEqual(['htmx']);
    // Not frameworks: a library class name, the word "ng-app" in text.
    expect(tools('<link class="svelte-select"><p>Our ng-app guide</p>')).toEqual([]);
    expect(tools('', { headers: { server: 'nginx/1.31.8' } })).toEqual(['nginx']);
    expect(tools('', { headers: { server: 'Apache/2.4.62 (Debian)' } })).toEqual(['apache']);
    expect(tools('', { headers: { server: 'Apache-Coyote/1.1' } })).toEqual([]); // Tomcat
    expect(tools('', { headers: { server: 'Microsoft-IIS/10.0' } })).toEqual(['iis']);
    expect(tools('', { headers: { server: 'LiteSpeed' } })).toEqual(['litespeed']);
    expect(tools('', { headers: { server: 'Caddy' } })).toEqual(['caddy']);
    expect(tools('', { headers: { server: 'openresty/1.27.1.2' } })).toEqual(['openresty']);
    expect(tools('', { headers: { server: 'Kestrel' } })).toEqual(['kestrel']);
    expect(tools('', { headers: { 'x-powered-by': 'Express' } })).toEqual(['express']);
    expect(tools('', { headers: { server: 'cloudflare' } })).toEqual(['cloudflare']); // a CDN, not a web server
    for (const id of ['react', 'vuejs', 'angular', 'nginx', 'apache', 'express']) expect(CONTEXT_TOOLS.has(id)).toBe(true);
    expect(CATEGORY.get('react')).toBe('frontend');
    expect(CATEGORY.get('nginx')).toBe('server');
  });

  it('recognises site generators and frameworks (tags and markers as on their own sites)', () => {
    const tools = (html: string, extra: Partial<Page> = {}) => { const ev = new Evidence(); matchPage(page(html, extra), ev); return ev.tools; };
    expect(tools('<meta name=generator content="Hugo 0.169.0">')).toEqual(['hugo']);
    expect(tools('<meta name="generator" content="Jekyll v4.4.1" />')).toEqual(['jekyll']);
    expect(tools('<meta name="generator" content="Gatsby 4.24.6"/><div id="___gatsby"></div>')).toEqual(['gatsby', 'react']);
    expect(tools('<script type="module" src="/_astro/page.B1x2.js"></script>')).toEqual(['astro']);
    expect(tools('<meta name="generator" content="Eleventy (Build Awesome) v4.0.0" />')).toEqual(['eleventy']);
    expect(tools('<meta name="generator" content="Docusaurus v4.0.0">')).toEqual(['docusaurus']);
    expect(tools('<meta name="generator" content="Hexo 8.1.2">')).toEqual(['hexo']);
    expect(tools('<meta name=generator content="mkdocs-1.6.1, mkdocs-material-9.8.1">')).toEqual(['mkdocs']);
    expect(tools('<meta name="generator" content="VitePress v2.0.0">')).toEqual(['vitepress']);
    expect(tools('<link rel="stylesheet" href="/_next/static/css/a.css">')).toEqual(['nextjs']);
    expect(tools('', { headers: { 'x-powered-by': 'Nuxt' } })).toEqual(['nuxt']);
    expect(tools('<p>We moved from Hugo to WordPress; see /_nextstep/ and the astro theme.</p>')).toEqual([]);
    expect(CATEGORY.get('hugo')).toBe('ssg');
  });

  it('reads a long run of letters quickly (no quadratic search for host names)', () => {
    const t = performance.now();
    matchPage(page('a'.repeat(700_000) + ' x.veevavault.com'), new Evidence());
    expect(performance.now() - t).toBeLessThan(1000);
  });

  it('reads legal names quickly on a page cut inside a long base64 blob', () => {
    const blob = 'dmFyIERWTURfQUNTQl9TY3JpcHRfRGF0YT17InZlcnNpb24iOi+'.repeat(12_000);
    const t = performance.now();
    const names = legalNames(`<p>Muster Informatik AG, Bahnhofstrasse 1, 8001 Zürich</p><script src="data:text/javascript;base64,${blob}`, { source: 'legal' });
    expect(performance.now() - t).toBeLessThan(1000);
    expect(names.map((n) => n.name)).toEqual(['Muster Informatik AG']);
  });

  it('stops reading a page that takes too long, and only that page', () => {
    expect(() => withinTime('test', () => /(a+)+$/.test('a'.repeat(40) + '!'), 200)).toThrow(TooSlow);
    expect(withinTime('test', () => 42)).toBe(42);
  });

  it('needs three random media folders for Umbraco', () => {
    const img = (f: string) => `<img src="/media/${f}/photo.jpg">`;
    const two = new Evidence();
    matchPage(page(img('s21nodvn') + img('hvjlhtfw') + img('s21nodvn')), two);
    expect(two.has('umbraco')).toBe(false);
    const three = new Evidence();
    matchPage(page(img('s21nodvn') + img('hvjlhtfw') + img('ab12cd34')), three);
    expect(three.has('umbraco')).toBe(true);
  });

  it('finds HubSpot products, the portal and the EU region, and ignores placeholder portals', () => {
    const ev = new Evidence();
    const hs = new HubSpot();
    hs.scanHtml('<script id="hs-script-loader" src="//js-eu1.hs-scripts.com/144170849.js"></script><script src="//js-eu1.hsforms.net/forms/embed/v2.js"></script>', ev);
    hs.spf('v=spf1 include:123456.spf03.hubspotemail.net ~all', ev);
    expect(hs.mainPortal).toBe('144170849');
    expect(hs.region).toBe('eu1');
    expect([...hs.products].sort()).toEqual(['email', 'forms', 'tracking']);
    const placeholder = new HubSpot();
    placeholder.spf('v=spf1 include:123456.spf03.hubspotemail.net ~all', new Evidence());
    expect(placeholder.mainPortal).toBe('');
    expect(placeholder.region).toBe('');
  });
});

/** A DNS from a plain map, for scanDomain tests. */
function mapDns(zone: Record<string, { TXT?: string[]; CNAME?: string; NS?: string[]; A?: string[]; PTR?: string }>): Dns {
  return {
    mode: 'udp',
    txt: async (n) => (zone[n] ? { records: zone[n].TXT ?? [], nx: false, error: null } : { records: [], nx: true, error: null }),
    cname: async (n) => zone[n]?.CNAME ?? null,
    resolves: async (n) => Boolean(zone[n]),
    ns: async (n) => zone[n]?.NS ?? [],
    a: async (n) => zone[n]?.A ?? [],
    // Reverse names are kept under the IP address.
    ptr: async (ip) => zone[ip]?.PTR ?? null,
  };
}

describe('integrations added in November 2026', () => {
  const deps = (zone: Parameters<typeof mapDns>[0], pages: Record<string, Page> = {}) => ({
    dns: mapDns(zone), fetchSite: (async (u: string) => pages[u] ?? null) as SiteFetcher, akeneoCt: new Map(), subdomains: ['docs'], findUid: false,
  });

  it('reads SPF and verification records and help-desk CNAMEs', async () => {
    const row = await scanDomain('acme.ch', deps({
      'acme.ch': { TXT: ['v=spf1 include:spf.protection.outlook.com include:mail.zendesk.com include:cust-spf.exacttarget.com -all', 'MS=ms12345678', 'atlassian-domain-verification=abc'] },
      'support.acme.ch': { CNAME: 'acme.zendesk.com' },
      'kb.acme.ch': { CNAME: 'custom.eu.intercom.help' },
      'hilfe.acme.ch': { CNAME: 'acme-ch.00d000000000001.live.siteforce.com' },
    }));
    expect(row?.tools.split(' ')).toEqual(expect.arrayContaining(['zendesk', 'intercom', 'salesforce-knowledge', 'salesforce-marketing-cloud', 'microsoft-365', 'atlassian-cloud']));
    expect(row?.evidence).toContain('zendesk:spf+cname(support→acme.zendesk.com)');
    expect(row?.evidence).toContain('microsoft-365:spf+txt(MS=ms<digits>)');
    expect(row?.support).toContain('zendesk');
    expect(row?.workplace).toBe('microsoft-365 atlassian-cloud');
  });

  it('finds Strapi behind another frontend: media names, embedded media data, /_health', async () => {
    const home = (domain: string, html: string) => scanDomain(domain, deps({ [domain]: { TXT: [] } }, { [`https://${domain}/`]: page(html) }));
    const tools = async (domain: string, html: string) => (await home(domain, html))?.tools.split(' ') ?? [];
    // Resized copies (on a CDN too) and originals under /uploads/, named <name>_<10 hex>.
    expect(await tools('img.ch', '<img src="https://cdn.img.ch/small_Team_Foto_2024_3f9a1c2b7d.webp">')).toContain('strapi');
    expect(await tools('orig.ch', '<a href="/uploads/Jahresbericht_2025_a1b2c3d4e5.pdf">PDF</a>')).toContain('strapi');
    // Next.js page data with Strapi image records (also escaped, as in React Server Components payloads).
    expect(await tools('data.ch', '<script id="__NEXT_DATA__">{"image":{"alternativeText":null,"formats":{"thumbnail":{"ext":".jpg","url":"/x.jpg","hash":"thumbnail_x_0a1b2c3d4e","mime":"image/jpeg"}}}}</script>')).toContain('strapi');
    expect(await tools('rsc.ch', '<script>self.__next_f.push([1,"{\\"formats\\":{\\"small\\":{\\"ext\\":\\".png\\",\\"hash\\":\\"small_logo_ffeeddccbb\\"}}}"])</script>')).toContain('strapi');
    // Not Strapi: a WordPress size suffix, and a hash that isn't 10 hex characters.
    expect(await tools('wp.ch', '<img src="/wp-content/uploads/2024/05/photo-300x200.jpg"><img src="/uploads/small_photo_123.jpg">')).not.toContain('strapi');
    // The Strapi server on cms.: its /_health header, even with X-Powered-By switched off.
    const row = await scanDomain('health.ch', {
      ...deps({ 'health.ch': { TXT: [] }, 'cms.health.ch': { TXT: [] } }, {
        'https://cms.health.ch/': page('{"data":null,"error":{"status":404}}', { status: 404, url: 'https://cms.health.ch/' }),
        'https://cms.health.ch/admin': page('<title>Admin</title>', { url: 'https://cms.health.ch/admin' }),
        'https://cms.health.ch/_health': page('', { status: 204, url: 'https://cms.health.ch/_health', headers: { strapi: 'You are so French!' } }),
      }),
      subdomains: ['cms'],
    });
    expect(row?.tools.split(' ')).toContain('strapi');
    expect(row?.evidence).toContain('strapi:subdomain(cms)');
  });

  it('finds Polylang by its cookie, its language switcher or its plugin folder', async () => {
    const switcher = '<ul><li class="lang-item lang-item-2 lang-item-de current-lang lang-item-first"><a href="/de/">Deutsch</a></li></ul>';
    const cases: [string, ReturnType<typeof page>][] = [
      ['cookie.ch', page('<link rel="stylesheet" href="/wp-content/themes/x/style.css">', { cookies: ['pll_language=de'] })],
      ['switcher.ch', page(`<link rel="stylesheet" href="/wp-content/themes/x/style.css">${switcher}`)],
      ['pro.ch', page('<script src="/wp-content/plugins/polylang-pro/js/build/x.min.js"></script>')],
      ['block.ch', page('<li class="polylang-item lang-item">FR</li>')],
    ];
    for (const [domain, home] of cases) {
      const row = await scanDomain(domain, deps({ [domain]: { TXT: [] } }, { [`https://${domain}/`]: home }));
      expect(row?.tools.split(' '), domain).toContain('wordpress-polylang');
    }
    // WPML's switcher ("wpml-ls-item") and a plain "lang-item" class aren't Polylang.
    const wpml = await scanDomain('wpml.ch', deps({ 'wpml.ch': { TXT: [] } }, { 'https://wpml.ch/': page('<meta name="generator" content="WPML ver:4.6.13 stt:1,4;"><li class="wpml-ls-item lang-item">DE</li>') }));
    expect(wpml?.tools.split(' ')).toEqual(['wordpress-wpml']);
  });

  it('finds WPML, Contentful, Sitecore and MadCap Flare docs', async () => {
    const row = await scanDomain('multi.ch', deps({ 'multi.ch': { TXT: [] }, 'docs.multi.ch': { TXT: [] } }, {
      'https://multi.ch/': page('<meta name="generator" content="WPML ver:4.6.13 stt:1,4,3;"><img src="https://images.ctfassets.net/x/y.jpg"><a href="/-/media/files/a.pdf">a</a>', { cookies: ['SC_ANALYTICS_GLOBAL_COOKIE=1'] }),
      'https://docs.multi.ch/': page('<html xmlns:MadCap="http://www.madcapsoftware.com/Schemas/MadCap.xsd">'),
    }));
    expect(row?.tools.split(' ')).toEqual(['contentful', 'sitecore', 'wordpress-wpml', 'madcap-flare']);
    expect(row?.evidence).toContain('madcap-flare:subdomain(docs)');
    // What exactly was found, in words, with the concrete item.
    expect(row?.details).toContain('madcap-flare: The subdomain docs.multi.ch exists and its page https://www.example.ch/ shows xmlns:MadCap=');
    expect(row?.details).toContain('wordpress-wpml: The homepage says it\'s made with "WPML ver:4.6.13 stt:1,4,3;" (generator tag)');
    expect(row?.details).toContain('contentful: The homepage (https://www.example.ch/) contains https://images.ctfassets.net/x/y.jpg');
    expect(row?.details).toContain('sitecore: The homepage sets the cookie SC_ANALYTICS_GLOBAL_COOKIE');
  });

  it('finds the roadmap tools: AI accounts, collaboration, developer, data, docs and enterprise CMS', async () => {
    const row = await scanDomain('acme.ch', deps({
      'acme.ch': { TXT: [
        'v=spf1 include:spf.workfront.com include:sharepointonline.com -all', 'anthropic-domain-verification-4kfdsh=abc', 'openai-domain-verification=dv-x',
        'mistral-domain-verification=1', 'notion-domain-verification=x', 'slack-domain-verification=x', 'figma-domain-verification=x',
        'monday-com-verification=1', 'snowflake-verification=1', 'adobe-idp-site-verification=1',
      ] },
      'docs.acme.ch': { CNAME: 'abc123.eu.paligo.cloud' },
      'www.acme.ch': { CNAME: 'acme.github.io' },
    }, {
      'https://acme.ch/': page('<script>var osbTridionBaseUrl = "x";</script><a href="https://github.com/acme">GitHub</a><a href="https://acme.notion.site/jobs">Jobs</a>', {
        headers: { 'content-security-policy': "frame-src 'self' https://app.powerbi.com https://public.tableau.com https://360.articulate.com" },
      }),
    }));
    const tools = row?.tools.split(' ') ?? [];
    expect(tools).toEqual(expect.arrayContaining([
      'rws-tridion', 'paligo', 'articulate', 'microsoft-sharepoint', 'figma', 'adobe-indesign', 'adobe-illustrator', 'notion', 'salesforce-slack',
      'monday-com', 'adobe-workfront', 'github', 'microsoft-power-bi', 'salesforce-tableau', 'snowflake', 'claude-chatgpt-and-copilot', 'mistral-ai',
    ]));
    expect(row?.evidence).toContain('claude-chatgpt-and-copilot:txt(anthropic-domain-verification-)+txt(openai-domain-verification=)');
    expect(row?.evidence).toContain('microsoft-power-bi:csp(app.powerbi.com)');
    expect(row?.evidence).toContain('paligo:cname(docs→abc123.eu.paligo.cloud)');
    expect(row?.details).toContain('paligo: docs.acme.ch points to abc123.eu.paligo.cloud (DNS CNAME)');
    expect(row?.details).toContain('claude-chatgpt-and-copilot: DNS verification record: anthropic-domain-verification-4kfdsh=abc · DNS verification record: openai-domain-verification=dv-x');
    expect(row?.details).toContain("adobe-workfront: The domain's mail settings (SPF record) allow include:spf.workfront.com");
    expect(row?.details).toContain("microsoft-power-bi: The homepage's security header allows embedding https://app.powerbi.com");
    expect(row?.ai).toBe('claude-chatgpt-and-copilot mistral-ai');
    expect(row?.developer).toBe('github');
    expect(row?.design).toBe('figma adobe-indesign adobe-illustrator');
  });

  it('keeps a domain with only the Adobe account record only when the scan asks for it', async () => {
    const row = await scanDomain('adobe.ch', deps({ 'adobe.ch': { TXT: ['adobe-idp-site-verification=1'] } }));
    expect(row?.tools).toBe('adobe-indesign adobe-illustrator');
    const { CONTEXT_TOOLS } = await import('../src/scan/fingerprints.js');
    expect(CONTEXT_TOOLS.has('adobe-indesign')).toBe(true);
    expect(CONTEXT_TOOLS.has('claude-chatgpt-and-copilot')).toBe(false);
  });

  it('keeps a domain with only Microsoft 365 or Atlassian Cloud only when the scan asks for it', async () => {
    const standIn = await startScanStandIn({
      zone: { 'switch.ch': { TXT: ['v=spf1 -all'] }, 'm365.ch': { TXT: ['v=spf1 include:spf.protection.outlook.com -all', 'MS=ms1'] } },
    });
    try {
      const store = new MemoryScanStore();
      const settings = loadConfig({ SCAN_BASE_URL_FOR_TESTS: standIn.url, SCAN_DNS: 'doh' }).scan;
      const runner = new Runner({ store, settings, fetch, fetchSite: async () => null, saveEveryMs: 0 });
      await store.replaceDomains('l', (async function* () { yield [{ rank: 1, domain: 'm365.ch' }]; })());
      const base = { listName: 'l', listId: 'l', pick: 'top' as const, limit: null, subdomains: false, enrich: false, ct: false, status: 'queued' as const,
        total: 1, checkpoint: 0, processed: 0, matches: 0, errors: 0, enrichTotal: 0, enriched: 0, companies: 0, dns: '', rate: 0, startedAt: null, finishedAt: null, error: null };
      for (const [id, only, want] of [['a', [], 0], ['b', ['microsoft-365'], 1]] as const) {
        await store.materialize(id, 'l', 'top', null);
        await store.saveJob({ ...base, id, name: id, only: [...only], createdAt: new Date().toISOString() });
        runner.kick();
        await runner.idle();
        expect(await store.resultCount(id)).toBe(want);
      }
    } finally {
      await standIn.close();
    }
  });
});

describe('detection explanation', () => {
  it('describes every tool from its fingerprints, readably', async () => {
    const { signalsFor, readable, TOOL_IDS } = await import('../src/scan/fingerprints.js');
    for (const id of TOOL_IDS) expect(signalsFor(id).length, id).toBeGreaterThan(0);
    expect(signalsFor('wordpress')).toContainEqual({ where: 'Generator tag on the homepage', pattern: 'WordPress' });
    expect(signalsFor('zendesk')).toContainEqual({ where: 'SPF record', pattern: 'include:mail.zendesk.com' });
    expect(signalsFor('drupal')).toContainEqual({ where: 'Response header x-drupal-cache', pattern: 'any value' });
    expect(readable(/\/dam\/jcr:[0-9a-f-]{36}/)).toBe('/dam/jcr:<id>');
    expect(readable(/embeddedservice|salesforceliveagent\.com/)).toBe('embeddedservice, salesforceliveagent.com');
  });
});

describe('helpers', () => {
  it.each([
    ['example.ch', 'example.ch'],
    ['www.Example.CH.', 'example.ch'],
    ['https://shop.example.ch/de/path?x=1', 'example.ch'],
    ['12,example.li', 'example.li'],
    ['example.ch.\t3600\tIN\tNS\tns1.example.net.', 'example.ch'],
    ['example.com', null],
    ['; comment', null],
    ['-bad-.ch', null],
    ['xn--zrich-kva.ch', 'xn--zrich-kva.ch'],
  ])('normalizes %j', (input, want) => {
    expect(normalizeDomain(input)).toBe(want);
  });

  it('checks UID check digits and finds them in pages', () => {
    expect(validUid('109322551')).toBe(true);
    expect(validUid('109322552')).toBe(false);
    expect(findUids('<p>UID: CHE-109.322.551 MWST</p><p>CHE 116 268 023</p><p>CHE-109.322.551</p>')).toEqual(['109322551', '116268023']);
  });

  it('accepts a name match only when the label is a whole-word prefix', () => {
    expect(nameMatchesLabel('Lehner Versand AG', 'lehner-versand')).toBe(true);
    expect(nameMatchesLabel('Unilube AG', 'unilu')).toBe(false);
    expect(nameMatchesLabel('Stiftung SOS Beobachter', 'beobachter')).toBe(false);
  });

  it('reads legal names and their town from imprints and footers', () => {
    expect(legalNames('<footer><p>&copy; 2026 Muster Informatik AG</p><p>Muster Informatik AG<br>Bahnhofstrasse 1<br>8001 Z&uuml;rich<br>Tel 044 000 00 00</p></footer>'))
      .toEqual([{ name: 'Muster Informatik AG', zip: '8001', town: 'Zürich' }]);
    expect(legalNames('<div>Herausgeber: Liip AG, Limmatstrasse 183, 8005 Zürich</div>')).toEqual([{ name: 'Liip AG', zip: '8005', town: 'Zürich' }]);
    expect(legalNames('<p>Exemple S.à r.l., Rue du Lac 4, 1003 Lausanne, Suisse</p>')).toEqual([{ name: 'Exemple S.à r.l.', zip: '1003', town: 'Lausanne' }]);
    expect(legalNames('<p>Copyright © 2025 Bühler &amp; Partner GmbH. Alle Rechte vorbehalten.</p>')).toEqual([{ name: 'Bühler & Partner GmbH', zip: '', town: '' }]);
    expect(legalNames('<script>var x = "Fake AG";</script><p>Nothing here</p>')).toEqual([]);
    // Agencies, hosts and partners aren't the owner; the © line and the domain's own name are.
    expect(legalNames('<p>Webdesign: NetEngine GmbH, 8832 Wollerau</p><p>Hosting by Hostpoint AG</p>', { source: 'legal', label: 'museum' })).toEqual([]);
    expect(legalNames('<p>Copyright by Muster AG</p>', { source: 'home', label: 'other' })).toEqual([{ name: 'Muster AG', zip: '', town: '' }]);
    expect(legalNames('<p>Unser Partner Actua Immobilier SA zeigt 3011 Bern</p><p>Die Bindella Weinbau AG lädt ein</p>', { source: 'home', label: 'bindella' }))
      .toEqual([{ name: 'Bindella Weinbau AG', zip: '', town: '' }]);
    // Roles on the line above (the agency, the auditor) and owner phrases.
    expect(legalNames('<p>Design und Navigation</p><p>Zeix AG<br>Badenerstrasse 65<br>8036 Zürich</p>', { source: 'legal', label: 'phlu' })).toEqual([]);
    expect(legalNames('<p>Wirtschaftsprüfer</p><p>Ernst &amp; Young AG<br>3008 Bern</p>', { source: 'legal', label: 'ifm' })).toEqual([]);
    expect(legalNames('<p>Le présent site est la propriété de Demaurex &amp; Cie SA, éditeur.</p><p>Conception du site</p><p>VNV SA<br>2300 La Chaux-de-Fonds</p>', { source: 'legal', label: 'aligro' }))
      .toEqual([{ name: 'Demaurex & Cie SA', zip: '', town: '' }]);
    expect(legalNames('<p>Verantwortlich für Corporate Design: Noord GmbH</p>', { source: 'legal', label: 'energieschweiz' })).toEqual([]);
    expect(legalNames('<h2>Hosting</h2><p>Strato</p><p>Anbieter ist die Strato AG, Otto-Ostrowski-Straße 7, 8001 Zürich</p>', { source: 'legal', label: 'kreuzfahrten' })).toEqual([]);
    expect(legalNames('<p>Verantwortliche Stelle: Kiwi Kinos AG, 8400 Winterthur. Wir nutzen Google Ireland Ltd.</p>', { source: 'privacy', label: 'kiwikinos' }))
      .toEqual([{ name: 'Kiwi Kinos AG', zip: '8400', town: 'Winterthur' }]);
    expect(legalNames('<p>Muster AG, Marktgasse 1, 9000 St. Gallen. Tel 071</p>')).toEqual([{ name: 'Muster AG', zip: '9000', town: 'St. Gallen' }]);
    // The one with an address ranks first.
    expect(legalNames('<p>Partner: Hosting AG</p><address>Beispiel Holding AG<br>3011 Bern</address>')[0].name).toBe('Beispiel Holding AG');
  });

  it('compares names the way Zefix writes them', () => {
    expect(normalizeName('Exemple S.à r.l.')).toBe(normalizeName('Exemple Sàrl'));
    expect(normalizeName('Muster & Co. AG')).toBe('muster und co ag');
    expect(zefixNames('Die Schweizerische Post AG (La Poste Suisse SA) (La Posta Svizzera SA)'))
      .toEqual(['schweizerische post ag', 'poste suisse sa', 'posta svizzera sa']);
    const cands = [{ name: 'Muster AG', zip: '8001', town: 'Zürich' }, { name: 'Other GmbH', zip: '', town: '' }];
    expect(parseCandidates(cands.map(formatCandidate).join('; '))).toEqual(cands);
  });

  it('looks up the imprint name in Zefix: exact name, no branch offices, the town decides between namesakes', async () => {
    const standIn = await startScanStandIn({
      companies: {
        '109322551': { name: 'Muster Informatik AG', ehraid: 1, legalFormId: 3, legalSeat: 'Zürich', zip: 8001 },
        '116268023': { name: 'Muster Informatik AG', ehraid: 2, legalFormId: 9, legalSeat: 'Bern', zip: 3011 },
        '100000006': { name: 'Muster Informatik AG Services', ehraid: 3, legalFormId: 3, legalSeat: 'Basel', zip: 4001 },
        '100000014': { name: 'Beispiel AG', ehraid: 4, legalFormId: 3, legalSeat: 'Bern', zip: 3011 },
        '100000022': { name: 'Beispiel AG', ehraid: 5, legalFormId: 3, legalSeat: 'Chur', zip: 7000 },
        '100000030': { name: 'Die Schweizerische Post AG (La Poste Suisse SA)', ehraid: 6, legalFormId: 3, legalSeat: 'Bern', zip: 3030 },
      },
    });
    try {
      const zefix = new Zefix(`${standIn.url}/zefix`, 1000, fetch);
      expect(await zefix.uidByLegalName({ name: 'Muster Informatik AG', zip: '', town: '' })).toBe('109322551');
      expect(await zefix.uidByLegalName({ name: 'Beispiel AG', zip: '7000', town: 'Chur' })).toBe('100000022');
      expect(await zefix.uidByLegalName({ name: 'Beispiel AG', zip: '', town: '' })).toBeNull();
      expect(await zefix.uidByLegalName({ name: 'Schweizerische Post AG', zip: '3030', town: 'Bern' })).toBe('100000030');
      expect(await zefix.uidByLegalName({ name: 'La Poste Suisse SA', zip: '', town: '' })).toBe('100000030');
      expect(await zefix.uidByLegalName({ name: 'Unknown GmbH', zip: '', town: '' })).toBeNull();
    } finally {
      await standIn.close();
    }
  });

  it('collects imprint names when the site shows no CHE number', async () => {
    const home = page('<a href="/impressum">Impressum</a><footer>© 2026 Muster Informatik AG</footer>', { url: 'https://muster.ch/' });
    const pages: Record<string, Page> = { 'https://muster.ch/impressum': page('<p>Muster Informatik AG<br>Bahnhofstrasse 1<br>8001 Zürich</p>') };
    const id = await findIdentity(home, (async (u: string) => pages[u] ?? null) as SiteFetcher);
    expect(id).toMatchObject({ uid: null, names: [{ name: 'Muster Informatik AG', zip: '8001', town: 'Zürich' }] });
    // The pages read on the way come back (the agency credit is often on the imprint).
    expect(id.pages).toHaveLength(1);
  });

  it('reads size hints, founding and capital from the register', () => {
    expect(sizeHint(4, [])).toBe('≤10 FTE (no auditor)');
    expect(sizeHint(3, ['KPMG AG'])).toBe('Big Four auditor');
    expect(sizeHint(3, ['PricewaterhouseCoopers AG'])).toBe('Big Four auditor');
    expect(sizeHint(3, ['Revisia AG'])).toBe('audited');
    expect(sizeHint(1, [])).toBe('sole proprietorship');
    expect(sizeHint(6, [])).toBe('');
    expect(fromGazette([
      { shabDate: '2021-01-28', message: 'Aktienkapital neu: CHF 1&apos;875&apos;000.00 [bisher: CHF 125&apos;000.00]. Liberierung Aktienkapital neu: CHF 1&apos;875&apos;000.00' },
      { shabDate: '2020-12-15', message: 'Klarsicht AG, Aktiengesellschaft (Neueintragung). Aktienkapital: CHF 125&apos;000.00.', mutationTypes: [{ key: 'status.neu' }] },
    ])).toEqual({ founded: '2020-12-15', capital: "CHF 1'875'000" });
    expect(fromGazette([{ shabDate: '2016-02-03', message: 'Société anonyme. Capital-actions: CHF 100’000.00.' }])).toEqual({ founded: 'before 2016', capital: "CHF 100'000" });
    expect(fromGazette([])).toEqual({ founded: '', capital: '' });
  });

  it('protects spreadsheet cells from formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+41 44')).toBe("'+41 44");
    expect(csvCell('plain')).toBe('plain');
  });

  it('refuses the scan stand-in in production and checks the DNS mode', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', SCAN_BASE_URL_FOR_TESTS: 'http://127.0.0.1:1' })).toThrow(/tests only/);
    expect(() => loadConfig({ SCAN_DNS: 'tcp' })).toThrow(/auto, udp or doh/);
    const c = loadConfig({});
    expect(c.scan.allowPrivateAddresses).toBe(false);
    expect(c.scan.endpoints.zefix).toBe('https://www.zefix.ch/ZefixREST/api/v1');
    // A short pause after each domain by default; none against the stand-in; never more than 10 s.
    expect(c.scan.pauseMs).toBe(500);
    expect(loadConfig({ SCAN_BASE_URL_FOR_TESTS: 'http://127.0.0.1:1' }).scan.pauseMs).toBe(0);
    expect(loadConfig({ SCAN_PAUSE_MS: '0' }).scan.pauseMs).toBe(0);
    expect(loadConfig({ SCAN_PAUSE_MS: '99999' }).scan.pauseMs).toBe(10_000);
  });
});

describe('private-address guard', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd12::1', 'fe80::1', '::ffff:10.0.0.1', '0.0.0.0'])(
    'blocks %s',
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );
  it.each(['1.1.1.1', '185.230.63.1', '2a02:2800::238:71'])('allows %s', (ip) => expect(isPrivateAddress(ip)).toBe(false));

  it('refuses names that resolve to private addresses', async () => {
    const error = await new Promise<NodeJS.ErrnoException | null>((resolve) => guardedLookup(false)('localhost', { all: true }, (e) => resolve(e)));
    expect(error?.code).toBe('EPRIVATE');
  });

  it('adds its socket error listener once per kept-alive connection (no MaxListenersExceededWarning)', async () => {
    const { createServer } = await import('node:http');
    // Redirects leave the connection open for reuse; every request used to add one more listener.
    const server = createServer((req, res) => {
      if (req.url === '/') res.writeHead(301, { location: '/home' }).end();
      else res.writeHead(200, { 'content-type': 'text/html' }).end('<title>ok</title>');
    });
    server.keepAliveTimeout = 10_000;
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const warnings: string[] = [];
    const onWarning = (w: Error) => warnings.push(w.name);
    process.on('warning', onWarning);
    try {
      const fetchSite = siteFetcher({ httpTimeoutMs: 2000, allowPrivateAddresses: true });
      for (let i = 0; i < 30; i++) expect((await fetchSite(`http://127.0.0.1:${port}/`))?.html).toContain('ok');
      await new Promise((r) => setTimeout(r, 50));
      expect(warnings).not.toContain('MaxListenersExceededWarning');
    } finally {
      process.off('warning', onWarning);
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  });

  it('refuses literal private addresses and doesn’t connect', async () => {
    const fetchSite = siteFetcher({ httpTimeoutMs: 2000, allowPrivateAddresses: false });
    expect(await fetchSite('http://127.0.0.1:1/')).toBeNull();
    expect(await fetchSite('http://[::1]:1/')).toBeNull();
    expect(await fetchSite('file:///etc/passwd')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------
// The tool end to end (Hono app.request, stand-in upstreams, fake websites)
// ---------------------------------------------------------------------------------

const SITES: Record<string, Page> = {
  'https://wp.ch/': page(
    '<html lang="de"><head><title>=HYPERLINK("evil") WP &amp; Co</title><meta name="generator" content="WordPress 6.6"><link rel="alternate" hreflang="fr" href="/fr/"></head>' +
      '<body><a href="/impressum">Impressum</a><script src="/wp-includes/js/x.js"></script></body></html>',
    { url: 'https://wp.ch/' },
  ),
  'https://wp.ch/impressum': page('<p>UID CHE-109.322.551</p>', { url: 'https://wp.ch/impressum' }),
  'https://shop.ch/': page('<html lang="fr"><title>Shop</title><script src="https://cdn.shopify.com/s/files/x.js"></script></html>', { url: 'https://shop.ch/' }),
  'https://pim.pimco.ch/user/login': page('<title>Akeneo PIM</title>', { url: 'https://pim.pimco.ch/user/login' }),
};

function fakeSites(delayMs = 0): SiteFetcher {
  return async (url) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    return SITES[url] ?? null;
  };
}

interface Rig {
  standIn: ScanStandIn;
  store: ScanStore;
  call(path: string, init?: RequestInit): Promise<Response>;
  app: ReturnType<typeof createApp>;
  activity: Activity;
}

let rigs: Rig[] = [];
afterEach(async () => {
  for (const r of rigs) await r.standIn.close();
  rigs = [];
});

async function rig(options: { delayMs?: number; store?: ScanStore; standIn?: ScanStandIn; startScan?: boolean; disk?: DiskMeter } = {}): Promise<Rig> {
  const standIn = options.standIn ?? (await startScanStandIn());
  const store = options.store ?? new MemoryScanStore();
  const config = testConfig({
    SCAN_BASE_URL_FOR_TESTS: standIn.url,
    SCAN_DNS: 'doh',
    SCAN_CONCURRENCY: '3',
    SCAN_ZEFIX_RPS: '10',
  });
  const tool = createWebStackAtlas({ store, fetchSite: fakeSites(options.delayMs), saveEveryMs: 0, retryWaitsMs: [1, 1] });
  const activity = new Activity({ console: false });
  const app = createApp({ config, scan: tool, startScan: options.startScan, activity, disk: options.disk });
  const r: Rig = {
    standIn,
    store,
    app,
    activity,
    call: (path, init = {}) => Promise.resolve(app.request(path, { ...init, headers: { ...AUTH, ...(init.headers ?? {}) } })),
  };
  rigs.push(r);
  return r;
}

const post = (r: Rig, path: string, body?: unknown) =>
  r.call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

async function waitFor<T>(fn: () => Promise<T>, ok: (v: T) => boolean, what: string): Promise<T> {
  for (let i = 0; i < 500; i++) {
    const v = await fn();
    if (ok(v)) return v;
    await new Promise((res) => setTimeout(res, 20));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const job = async (r: Rig, id: string) => ((await (await r.call(`${API}/jobs/${id}`)).json()) as { job: Job & { counts: Record<string, number> } }).job;
const list = async (r: Rig, id: string) =>
  ((await (await r.call(API + '/lists')).json()) as { lists: { id: string; count: number; refresh: { running: boolean } | null }[] }).lists.find((l) => l.id === id);

async function refreshed(r: Rig, kind: string) {
  expect((await post(r, `${API}/lists/${kind}/refresh`)).status).toBe(202);
  return waitFor(() => list(r, kind), (l) => Boolean(l && l.count && !l.refresh), `${kind} list`);
}

describe('scan API', () => {
  it('needs a signed-in person; the page files are public and locked down', async () => {
    const r = await rig();
    expect((await r.app.request(API + '/jobs', { headers: { 'X-Web-Stack-Atlas-UI': '1' } })).status).toBe(401);
    const html = await r.app.request('/ui/web-stack-atlas');
    expect(html.status).toBe(200);
    expect(html.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(html.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(await html.text()).toContain('/ui/web-stack-atlas/app.js');
    const js = await r.app.request('/ui/web-stack-atlas/app.js');
    expect(js.headers.get('content-type')).toContain('javascript');
    const code = await js.text();
    expect(code).not.toContain('innerHTML');
    expect(code).not.toContain('Bearer');
    expect(code).toContain("'X-Web-Stack-Atlas-UI': '1'");
    expect(code).toContain('buildHow');
    expect(await (await r.app.request('/ui/web-stack-atlas')).text()).toContain('How detection works');
    const tools = (await (await r.call(API + '/tools')).json()) as { tools: { id: string; signals: unknown[]; context: boolean }[] };
    expect(tools.tools.find((t) => t.id === 'microsoft-365')).toMatchObject({ context: true });
    expect(tools.tools.every((t) => t.signals.length > 0)).toBe(true);
  });

  it('downloads Tranco, runs a trial and enriches it from Zefix', async () => {
    const r = await rig();
    const tranco = await refreshed(r, 'tranco');
    expect(tranco?.count).toBe(6); // the .ch lines of the stand-in's list

    const created = await post(r, API + '/jobs', { list: 'tranco', trial: 6 });
    expect(created.status).toBe(201);
    const { job: started } = (await created.json()) as { job: Job };
    expect(started.total).toBe(6);
    const done = await waitFor(() => job(r, started.id), (j) => j.status === 'done', 'the job');
    expect(done.dns).toBe('doh');
    expect(done.counts).toMatchObject({ mailchimp: 1, wordpress: 1, shopify: 1, hubspot: 1 });

    const { rows } = (await (await r.call(`${API}/jobs/${started.id}/results`)).json()) as { rows: Record<string, string>[] };
    const by = Object.fromEntries(rows.map((x) => [x.domain, x]));
    expect(Object.keys(by).sort()).toEqual(['chimp.ch', 'hubby.ch', 'shop.ch', 'wp.ch']);
    expect(by['chimp.ch'].evidence).toBe('mailchimp:spf+dkim');
    expect(by['hubby.ch']).toMatchObject({ hubspot_portal: '4711', hubspot_products: 'email', hubspot_region: '' });
    expect(by['shop.ch'].evidence).toContain('shopify:cname(www→shops.myshopify.com)');
    expect(by['wp.ch']).toMatchObject({
      uid: 'CHE-109.322.551', match: 'uid', company: 'Supertext AG', legal_form: 'AG', seat: 'Zürich', zip: '8005',
      auditor: 'Revisions AG', languages: 'de fr', multilingual: 'yes',
      size_hint: 'audited', founded: 'before 2016', capital: "CHF 250'000", taken_over: 'Wortwerk GmbH',
    });

    const csv = await r.call(`${API}/jobs/${started.id}/results.csv?tool=wordpress`);
    expect(csv.headers.get('content-disposition')).toContain(`${started.id}-wordpress.csv`);
    const bytes = Buffer.from(await csv.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM, so Excel reads UTF-8
    const text = bytes.subarray(3).toString('utf8');
    expect(text.startsWith('domain,rank,sources,tranco_rank,cc_rank,cc_hosts,tags,tools,')).toBe(true);
    expect(text.split('\r\n').filter(Boolean)).toHaveLength(2);
    expect(text).toContain(`"'=HYPERLINK(""evil"") WP & Co"`);
  });

  it('downloads Common Crawl (.ch and .li by rank), uses Akeneo certificates and samples at random', async () => {
    const r = await rig();
    const cc = await refreshed(r, 'commoncrawl');
    expect(cc?.count).toBe(6);
    const { job: j } = (await (await post(r, API + '/jobs', { list: 'commoncrawl', trial: 6, only: ['akeneo-pim'] })).json()) as { job: Job };
    const done = await waitFor(() => job(r, j.id), (x) => x.status === 'done', 'the job');
    const { rows } = (await (await r.call(`${API}/jobs/${j.id}/results`)).json()) as { rows: Record<string, string>[] };
    const by = Object.fromEntries(rows.map((x) => [x.domain, x]));
    expect(Object.keys(by).sort()).toEqual(['davidoff.ch', 'pimco.ch']);
    expect(by['pimco.ch'].evidence).toContain('akeneo-pim:cname(pim→pimco.cloud.akeneo.com)');
    expect(by['davidoff.ch'].evidence).toBe('akeneo-pim:ct(davidoff-pim-p.cloud.akeneo.com)');
    expect(done.counts).toEqual({ 'akeneo-pim': 2 });

    const random = (await (await post(r, API + '/jobs', { list: 'commoncrawl', trial: 2, pick: 'random' })).json()) as { job: Job };
    expect(random.job.total).toBe(2);
  });

  it('takes uploaded lists and validates job requests', async () => {
    const r = await rig();
    const up = await r.call(API + '/lists?name=CRM', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'domain\nhttps://www.chimp.ch/\nchimp.ch\nexample.com\nplain.ch\n',
    });
    expect(up.status).toBe(201);
    const { list: l } = (await up.json()) as { list: { id: string; count: number } };
    expect(l.count).toBe(2);
    expect((await r.call(API + '/lists?name=Empty', { method: 'POST', body: 'example.com' })).status).toBe(400);
    expect((await post(r, API + '/jobs', { list: 'nope' })).status).toBe(400);
    expect((await post(r, API + '/jobs', { list: l.id, trial: 0 })).status).toBe(400);
    expect((await post(r, API + '/jobs', { list: l.id, only: ['frontpage'] })).status).toBe(400);
    expect((await r.call(`${API}/lists/tranco`, { method: 'DELETE' })).status).toBe(404);
    expect((await r.call(`${API}/lists/${l.id}`, { method: 'DELETE' })).status).toBe(200);
  });

  it('pauses, resumes and doesn’t count domains twice', async () => {
    const r = await rig({ delayMs: 40 });
    await refreshed(r, 'tranco');
    const { job: j } = (await (await post(r, API + '/jobs', { list: 'tranco', enrich: false })).json()) as { job: Job };
    await waitFor(() => job(r, j.id), (x) => x.processed >= 1, 'first domain');
    expect((await post(r, `${API}/jobs/${j.id}/pause`)).status).toBe(202);
    const paused = await waitFor(() => job(r, j.id), (x) => x.status === 'paused', 'pause');
    expect(paused.checkpoint).toBeLessThan(paused.total);
    expect((await r.call(`${API}/jobs/${j.id}`, { method: 'DELETE' })).status).toBe(200);

    const { job: k } = (await (await post(r, API + '/jobs', { list: 'tranco', enrich: false })).json()) as { job: Job };
    await waitFor(() => job(r, k.id), (x) => x.processed >= 2, 'two domains');
    await post(r, `${API}/jobs/${k.id}/pause`);
    await waitFor(() => job(r, k.id), (x) => x.status === 'paused', 'pause');
    expect((await post(r, `${API}/jobs/${k.id}/resume`)).status).toBe(200);
    const done = await waitFor(() => job(r, k.id), (x) => x.status === 'done', 'done');
    expect(done.matches).toBe(4);
    expect(done.processed).toBe(6);
  });

  it('scans one known domain on request, outside any run', async () => {
    const r = await rig();
    await refreshed(r, 'tranco');
    const scan = (body: unknown) => post(r, API + '/domains/scan', body);
    expect((await scan({ domain: 'not a domain' })).status).toBe(400);
    expect((await scan({ domain: 'unknown-example.ch' })).status).toBe(404);
    const res = await scan({ domain: 'Chimp.CH' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { domain: string; found: boolean; tools: string[]; known: { lastScannedAt: string | null; lastScan: string } };
    expect(body).toMatchObject({ domain: 'chimp.ch', found: true });
    expect(body.tools).toContain('mailchimp');
    expect(body.known.lastScannedAt).toBeTruthy();
    expect(body.known.lastScan).toBe('single');
    // Its result is in the scan as a whole; no run was created.
    const all = (await (await r.call(API + '/results')).json()) as { rows: { domain: string }[] };
    expect(all.rows.map((x) => x.domain)).toContain('chimp.ch');
    expect(((await (await r.call(API + '/jobs')).json()) as { jobs: unknown[] }).jobs).toHaveLength(0);
    expect((await r.activity.recent()).entries.some((e) => e.message.startsWith('chimp.ch scanned on request'))).toBe(true);
  });

  it('a queued "not scanned yet" batch chooses its domains when it starts', async () => {
    const r = await rig({ delayMs: 30 });
    await refreshed(r, 'tranco');
    const start = async () => ((await (await post(r, API + '/jobs', { list: 'all', unscanned: true, trial: 3, enrich: false })).json()) as { job: Job }).job;
    const first = await start();
    const second = await start(); // queued while the first is running: at that moment it sees the same 3 domains
    expect(second.status).toBe('queued');
    await waitFor(() => job(r, second.id), (x) => x.status === 'done', 'second batch');
    const picked = (id: string) => r.store.jobDomains(id, 0, 100).then((d) => d.map((x) => x.domain));
    const a = await picked(first.id).catch(() => []);
    const b = await picked(second.id);
    expect(b).toHaveLength(3);
    for (const d of b) expect(a).not.toContain(d);
    expect((await r.store.registryStats()).scanned).toBe(6);
    expect((await r.activity.recent()).entries.some((e) => e.message.includes('chose its domains when it started'))).toBe(false);
  });

  it('records every scanned domain even when writing the marks fails, and repairs old runs at start-up', async () => {
    class FlakyStore extends MemoryScanStore {
      failing = true;
      override async markScanned(jobId: string, entries: { domain: string; tools: string[] }[]) {
        if (this.failing) throw new Error('database unavailable');
        return super.markScanned(jobId, entries);
      }
    }
    const store = new FlakyStore();
    const standIn = await startScanStandIn();
    const r = await rig({ store, standIn });
    await refreshed(r, 'tranco');
    const { job: j } = (await (await post(r, API + '/jobs', { list: 'tranco', enrich: false })).json()) as { job: Job };
    await waitFor(() => job(r, j.id), (x) => x.status === 'done', 'flaky run');
    // Every write failed: the check at the end of the scan marked all six, and says so.
    expect((await store.registryStats()).scanned).toBe(6);
    const messages = (await r.activity.recent()).entries.map((e) => e.message).join('\n');
    expect(messages).toContain('could not record');
    expect(messages).toContain("6 of 6 scanned domains weren't recorded as scanned");

    // A run from before the check, with its marks lost: start-up marks them.
    store.failing = false;
    const known = (store as unknown as { known: Map<string, { lastScannedAt: string | null }> }).known;
    for (const d of await store.jobDomains(j.id, 0, 100)) {
      const k = known.get(d.domain);
      if (k) k.lastScannedAt = null;
    }
    expect((await store.registryStats()).scanned).toBe(0);
    rigs = rigs.filter((x) => x !== r);
    const again = await rig({ store, standIn, startScan: true });
    await waitFor(async () => (await store.registryStats()).scanned, (n) => n === 6, 'start-up repair');
    expect((await again.activity.recent()).entries.some((e) => e.message.includes("6 of 6 scanned domains weren't recorded"))).toBe(true);
  });

  it('resumes a job that was running when the service stopped', async () => {
    const standIn = await startScanStandIn();
    const store = new MemoryScanStore();
    const first = await rig({ store, standIn });
    await refreshed(first, 'tranco');
    const { job: j } = (await (await post(first, API + '/jobs', { list: 'tranco', enrich: false })).json()) as { job: Job };
    await waitFor(() => job(first, j.id), (x) => x.status === 'done', 'first run');
    // Pretend the service died halfway: status running, checkpoint 3.
    const saved = (await store.job(j.id)) as Job;
    await store.saveJob({ ...saved, status: 'running', checkpoint: 3, processed: 3, finishedAt: null });

    rigs = rigs.filter((x) => x !== first);
    const second = await rig({ store, standIn, startScan: true });
    const done = await waitFor(() => job(second, j.id), (x) => x.status === 'done', 'resumed run');
    expect(done.processed).toBe(6);
    expect(done.matches).toBe(4);
  });
});

/** Five results with different company data, and the orders every store must return. */
async function checkSorting(store: ScanStore, jobId: string) {
  const { emptyRow } = await import('../src/scan/detect.js');
  const put = (rank: number, domain: string, tools: string, extra: Record<string, string>) =>
    store.putResult(jobId, { rank, enriched: true, row: { ...emptyRow(), domain, rank: String(rank), tools, ...extra } });
  await put(1, 'big.ch', 'wordpress', { company: 'Zeta AG', size_hint: 'Big Four auditor', founded: 'before 2016', capital: "CHF 3'000'000" });
  await put(2, 'small.ch', 'wordpress mailchimp hubspot', { company: 'alpha GmbH', size_hint: '≤10 FTE (no auditor)', founded: '2021-11-12', capital: "CHF 20'000" });
  await put(3, 'none.ch', 'shopify', {});
  await put(4, 'mid.ch', 'wordpress hubspot', { company: 'Beta AG', size_hint: 'audited', founded: '2019-03-13', capital: "CHF 100'000" });
  await put(5, 'mid2.ch', 'wordpress', { company: 'Gamma AG', size_hint: 'audited', founded: '2020-12-15' });
  const order = async (key?: SortKey, dir?: 'asc' | 'desc', tool?: string) =>
    (await store.results(jobId, { offset: 0, limit: 10, tool, sort: key ? { key, dir: dir ?? SORTS[key].dir } : undefined })).map((r) => r.row.domain);
  expect(await order()).toEqual(['big.ch', 'small.ch', 'none.ch', 'mid.ch', 'mid2.ch']);
  expect(await order('rank', 'desc')).toEqual(['mid2.ch', 'mid.ch', 'none.ch', 'small.ch', 'big.ch']);
  // Largest first; ties by rank; no value last.
  expect(await order('size')).toEqual(['big.ch', 'mid.ch', 'mid2.ch', 'small.ch', 'none.ch']);
  expect(await order('size', 'asc')).toEqual(['small.ch', 'mid.ch', 'mid2.ch', 'big.ch', 'none.ch']);
  expect(await order('capital')).toEqual(['big.ch', 'mid.ch', 'small.ch', 'none.ch', 'mid2.ch']);
  expect(await order('founded')).toEqual(['small.ch', 'mid2.ch', 'mid.ch', 'big.ch', 'none.ch']);
  expect(await order('founded', 'asc')).toEqual(['big.ch', 'mid.ch', 'mid2.ch', 'small.ch', 'none.ch']);
  expect(await order('tools')).toEqual(['small.ch', 'mid.ch', 'big.ch', 'none.ch', 'mid2.ch']);
  expect(await order('company')).toEqual(['small.ch', 'mid.ch', 'mid2.ch', 'big.ch', 'none.ch']);
  expect(await order('domain', 'desc')).toEqual(['small.ch', 'none.ch', 'mid2.ch', 'mid.ch', 'big.ch']);
  expect(await order('size', 'desc', 'wordpress')).toEqual(['big.ch', 'mid.ch', 'mid2.ch', 'small.ch']);
  // Rows with at least one of these tools (the plugin filter).
  expect((await store.results(jobId, { anyOf: ['mailchimp', 'shopify'], offset: 0, limit: 10 })).map((r) => r.row.domain)).toEqual(['small.ch', 'none.ch']);
  expect(await store.resultCount(jobId, undefined, ['mailchimp', 'shopify'])).toBe(2);
  expect(await store.resultCount(jobId, 'wordpress', ['hubspot'])).toBe(2);
}

describe('sorting results', () => {
  it('sorts in memory', async () => {
    await checkSorting(new MemoryScanStore(), 'scan-sort');
  });

  it('takes sort and dir on the API and refuses unknown ones', async () => {
    const r = await rig();
    await refreshed(r, 'tranco');
    const { job: j } = (await (await post(r, API + '/jobs', { list: 'tranco', enrich: true })).json()) as { job: Job };
    await waitFor(() => job(r, j.id), (x) => x.status === 'done', 'scan');
    const res = await r.call(`${API}/jobs/${j.id}/results?sort=tools`);
    expect(res.status).toBe(200);
    const { rows } = (await res.json()) as { rows: Record<string, string>[] };
    const counts = rows.map((x) => x.tools.split(' ').length);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect((await r.call(`${API}/jobs/${j.id}/results.csv?sort=size&dir=asc`)).status).toBe(200);
    const bad = await r.call(`${API}/jobs/${j.id}/results?sort=row->>'x'`);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe('invalid_sort');
    expect((await r.call(`${API}/jobs/${j.id}/results?sort=size&dir=sideways`)).status).toBe(400);
  });
});

describe('Supertext plugin filter', () => {
  const page = (tiles: string) => `<html><body>${tiles}</body></html>`;
  const tile = (slug: string, cls: string) => `<a class="${cls}" href="/en/integrations/${slug}"><span>${slug}</span></a>`;
  const many = Array.from({ length: 12 }, (_, i) => tile(`live-${i}`, 'tile integration')).join('');

  it('reads live, planned and requested integrations from the integrations page', () => {
    const m = parseIntegrationsPage(page(tile('typo3', 'tile integration') + tile('sanity', 'tile integration planned') + tile('notion', 'chip request')));
    expect([...m]).toEqual([['typo3', 'live'], ['sanity', 'planned'], ['notion', 'request']]);
    // A plain "wordpress" tile is WordPress, no longer read as Polylang (that tile moved to wordpress-polylang).
    expect([...parseIntegrationsPage(page(tile('wordpress', 'tile integration')))]).toEqual([['wordpress', 'live']]);
    expect(SNAPSHOT.get('wordpress')).toBeUndefined();
    expect(SNAPSHOT.get('wordpress-polylang')).toBe('live');
  });

  it('reads the integrations page as it looks since December 2026 (cards and the search list)', () => {
    const card = (slug: string, name: string, note = '') =>
      `<article class="app-card" data-search="${name.toLowerCase()} cms"><span class="mark" aria-hidden="true"><svg></svg></span>` +
      `<div><h3><a href="/en/integrations/${slug}">${name}</a></h3><p>Translates pages</p></div>${note ? `<span class="app-card-note">${note}</span>` : ''}</article>`;
    // The search box's list sits in the page's script data, with escaped quotes.
    const known = String.raw`<script>self.__next_f.push([1,"{"known":[["Contentful","roadmap","contentful"],["Notion","request","notion"],["TYPO3","roadmap","typo3"]]}"])</script>`;
    const html = page(card('typo3', 'TYPO3') + card('webflow', 'Webflow', 'In development') + card('xperience-by-kentico', 'Xperience by Kentico') + card('typo3', 'TYPO3') + known);
    const { status, slugs } = readIntegrationsPage(html);
    expect([...status]).toEqual([['typo3', 'live'], ['webflow', 'planned'], ['kentico', 'live'], ['contentful', 'planned'], ['notion', 'request']]);
    expect(slugs.get('kentico')).toBe('xperience-by-kentico');
  });

  it('refreshes from the page, keeps the list when the page fails or looks wrong', async () => {
    let html = page(many + tile('notion', 'tile integration'));
    let status = 200;
    const fake = (async () => new Response(html, { status })) as unknown as typeof fetch;
    const catalog = new PluginCatalog('https://integrations.test/en/integrations', fake);
    expect(catalog.status('typo3')).toBe('live'); // snapshot
    expect(catalog.status('notion')).toBe('request');
    expect(await catalog.refresh()).toBe(true);
    expect(catalog.status('notion')).toBe('live');
    expect(catalog.status('typo3')).toBe('request'); // not on that page
    status = 500;
    expect(await catalog.refresh()).toBe(false);
    expect(catalog.status('notion')).toBe('live');
    status = 200;
    html = page(tile('one', 'tile integration')); // a redesign or error page: too few tiles
    expect(await catalog.refresh()).toBe(false);
    expect(catalog.status('notion')).toBe('live');
    expect(catalog.tools('planned', ['notion', 'typo3'])).toEqual(['notion']);
  });

  it('links each plugin to its tile’s own address on the integrations page', async () => {
    const catalog = new PluginCatalog('https://integrations.supertext.com/en/integrations', (async () => new Response('')) as unknown as typeof fetch);
    expect(catalog.link('strapi')).toBe('https://integrations.supertext.com/en/integrations/strapi'); // snapshot: the id
    expect(catalog.link('notion')).toBeNull(); // no plugin
    const html = page(many + tile('xperience-by-kentico', 'tile integration') + tile('sanity', 'tile integration planned') + tile('notion', 'chip request'));
    const read = new PluginCatalog('https://integrations.supertext.com/en/integrations', (async () => new Response(html)) as unknown as typeof fetch);
    expect(await read.refresh()).toBe(true);
    expect(read.link('kentico')).toBe('https://integrations.supertext.com/en/integrations/xperience-by-kentico');
    expect(read.link('sanity')).toBe('https://integrations.supertext.com/en/integrations/sanity');
    expect(read.link('notion')).toBeNull();
  });

  it('filters results to sites with a Supertext plugin', async () => {
    const store = new MemoryScanStore();
    const { emptyRow } = await import('../src/scan/detect.js');
    const put = (rank: number, domain: string, tools: string) => store.putResult('scan-p', { rank, enriched: false, row: { ...emptyRow(), domain, rank: String(rank), tools } });
    await put(1, 'typo3.ch', 'typo3 microsoft-365');
    await put(2, 'notion.ch', 'notion zendesk');
    await put(3, 'sanity.ch', 'sanity');
    const live = [...SNAPSHOT].filter(([, s]) => s === 'live').map(([id]) => id);
    expect((await store.results('scan-p', { anyOf: live, offset: 0, limit: 10 })).map((r) => r.row.domain)).toEqual(['typo3.ch']);
    expect(await store.resultCount('scan-p', undefined, live)).toBe(1);
    const planned = [...SNAPSHOT.keys()];
    expect((await store.results('scan-p', { anyOf: planned, offset: 0, limit: 10 })).map((r) => r.row.domain)).toEqual(['typo3.ch', 'notion.ch', 'sanity.ch']);
  });

  it('takes plugin=live|planned on the API and lists each tool\'s plugin status', async () => {
    const r = await rig();
    await refreshed(r, 'tranco');
    const tools = (await (await r.call(API + '/tools')).json()) as { tools: { id: string; plugin: string }[] };
    expect(tools.tools.find((t) => t.id === 'typo3')?.plugin).toBe('live');
    expect(tools.tools.find((t) => t.id === 'notion')?.plugin).toBe('request');
    const { job: j } = (await (await post(r, API + '/jobs', { list: 'tranco', enrich: false })).json()) as { job: Job };
    await waitFor(() => job(r, j.id), (x) => x.status === 'done', 'scan');
    const { rows, total } = (await (await r.call(`${API}/jobs/${j.id}/results?plugin=live`)).json()) as { rows: Record<string, string>[]; total: number };
    expect(total).toBe(rows.length);
    for (const row of rows) expect(row.tools.split(' ').some((t) => SNAPSHOT.get(t) === 'live')).toBe(true);
    expect((await r.call(`${API}/jobs/${j.id}/results.csv?plugin=planned`)).status).toBe(200);
    expect((await r.call(`${API}/jobs/${j.id}/results?plugin=maybe`)).status).toBe(400);
  });
});

/** Imports into the permanent list, scans over it, and the subdomains: the same for memory and Postgres. */
async function checkRegistry(r: Rig, store: ScanStore) {
  await refreshed(r, 'tranco');
  await refreshed(r, 'commoncrawl');
  const csv = 'Website;Company;Kundenstatus;E-Mail;Vorname;Notes\n' +
    'https://www.chimp.ch/;Chimp AG;Kunde;anna@chimp.ch;Anna;+41 44 123 45 67\n' +
    'plain.ch;"Plain; GmbH";Prospect;;;\n';
  const up = await r.call(API + '/lists?name=CRM', { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: csv });
  expect(up.status).toBe(201);
  const { list: crm } = (await up.json()) as { list: { id: string; origin: string } };
  // Columns about a person are dropped, and so are values that are e-mail addresses or phone numbers.
  expect(crm.origin).toBe('Uploaded list, kept columns: Company, Kundenstatus, Notes');

  const { lists, known } = (await (await r.call(API + '/lists')).json()) as {
    lists: { id: string; count: number }[]; known: { total: number; bySource: Record<string, number>; scanned: number };
  };
  expect(lists[0]).toMatchObject({ id: 'all' });
  // Tranco 6 + Common Crawl 6 (pimco, wp, switch, admin, davidoff, liechtenstein) + the upload, each once.
  expect(known.bySource.tranco).toBe(6);
  expect(known.bySource.commoncrawl).toBe(6);
  expect(known.bySource[crm.id]).toBe(2);
  expect(lists[0].count).toBe(known.total);
  const chimp = await store.knownDomain('chimp.ch');
  expect(chimp).toMatchObject({ sources: ['tranco', crm.id], tags: { Company: 'Chimp AG', Kundenstatus: 'Kunde' } });
  expect(chimp?.tags).not.toHaveProperty('Notes'); // the phone number was dropped
  const wp = (await (await r.call(API + '/domains/www.wp.ch')).json()) as { domain: { sources: string[]; cc_rank: number; cc_hosts: number; tranco_rank: number } };
  expect(wp.domain).toMatchObject({ sources: ['tranco', 'commoncrawl'], cc_rank: 4, cc_hosts: 3 });
  expect((await r.call(API + '/domains/unknown.ch')).status).toBe(404);
  // A second import adds nothing twice and keeps the tags.
  await refreshed(r, 'tranco');
  expect((await store.registryStats()).total).toBe(known.total);
  expect((await store.knownDomain('chimp.ch'))?.tags.Kundenstatus).toBe('Kunde');

  // Subdomains: noise (www, mail) dropped.
  await refreshed(r, 'commoncrawl-hosts');
  expect(await store.hostsOf('pimco.ch')).toEqual(['produkte']);
  expect(await store.hostsOf('wp.ch')).toEqual(['en.blog', 'shop']);
  expect((await store.registryStats()).hosts).toBe(4);
  expect((await post(r, API + '/jobs', { list: 'commoncrawl-hosts' })).status).toBe(400);

  // A scan of everything from the upload, then only what's left unscanned.
  expect((await post(r, API + '/jobs', { list: 'tranco', unscanned: true })).status).toBe(400);
  expect((await post(r, API + '/jobs', { list: 'all', source: 'nowhere' })).status).toBe(400);
  const { job: j } = (await (await post(r, API + '/jobs', { list: 'all', source: 'upload', enrich: false })).json()) as { job: Job };
  expect(j.total).toBe(2);
  expect(j.name).toContain('All known domains from uploads');
  await waitFor(() => job(r, j.id), (x) => x.status === 'done', 'scan of the upload');
  const { rows } = (await (await r.call(`${API}/jobs/${j.id}/results`)).json()) as { rows: Record<string, string>[] };
  expect(rows.find((x) => x.domain === 'chimp.ch')).toMatchObject({ sources: `tranco ${crm.id}`, tags: 'Company: Chimp AG; Kundenstatus: Kunde', tranco_rank: expect.any(String) });
  const after = await store.knownDomain('plain.ch');
  expect(after?.lastScan).toBe(j.id);
  expect(after?.lastTools).toEqual([]); // scanned, nothing found
  expect((await store.knownDomain('chimp.ch'))?.lastTools).toContain('mailchimp');
  const rest = (await (await post(r, API + '/jobs', { list: 'all', unscanned: true, trial: 100, enrich: false })).json()) as { job: Job };
  expect(rest.job.total).toBe(known.total - 2);
  await waitFor(() => job(r, rest.job.id), (x) => x.status === 'done', 'unscanned');
  expect((await post(r, API + '/jobs', { list: 'all', unscanned: true })).status).toBe(400); // nothing left
  // Again, only the domains with a result (after new detections), in list order; not with "unscanned".
  expect((await post(r, API + '/jobs', { list: 'all', unscanned: true, found: true })).status).toBe(400);
  expect((await post(r, API + '/jobs', { list: 'tranco', found: true })).status).toBe(400);
  const withResult = await store.resultCount(null);
  expect(withResult).toBeGreaterThan(0);
  expect(withResult).toBeLessThan(known.total);
  const again = (await (await post(r, API + '/jobs', { list: 'all', found: true, enrich: false })).json()) as { job: Job };
  expect(again.job.total).toBe(withResult);
  expect(again.job.name).toContain('with a result');
  const picked = await store.jobDomains(again.job.id, 0, 1000);
  for (const d of picked) expect(await store.latestResult(d.domain)).toBeTruthy();
  await waitFor(() => job(r, again.job.id), (x) => x.status === 'done', 'with a result');
  // Only the domains scanned with nothing found (to look for a system detected since); one of the three at a time.
  expect((await post(r, API + '/jobs', { list: 'all', found: true, nothing: true })).status).toBe(400);
  expect((await post(r, API + '/jobs', { list: 'all', unscanned: true, nothing: true })).status).toBe(400);
  expect((await post(r, API + '/jobs', { list: 'tranco', nothing: true })).status).toBe(400);
  const scanned = (await store.registryStats()).scanned;
  const nothing = (await (await post(r, API + '/jobs', { list: 'all', nothing: true, enrich: false })).json()) as { job: Job };
  expect(nothing.job.total).toBe(scanned - (await store.resultCount(null)));
  expect(nothing.job.total).toBeGreaterThan(0);
  expect(nothing.job.name).toContain('scanned with nothing found');
  for (const d of await store.jobDomains(nothing.job.id, 0, 1000)) {
    expect(await store.latestResult(d.domain)).toBeFalsy();
    expect((await store.knownDomain(d.domain))?.lastScannedAt).toBeTruthy();
  }
  await waitFor(() => job(r, nothing.job.id), (x) => x.status === 'done', 'nothing found');
  const perCountry = (await (await post(r, API + '/jobs', { list: 'all', nothing: true, perCountry: true, trial: 1000, enrich: false })).json()) as { job: Job };
  expect(perCountry.job.total).toBe(nothing.job.total);
  await waitFor(() => job(r, perCountry.job.id), (x) => x.status === 'done', 'nothing found per country');
  const random = (await (await post(r, API + '/jobs', { list: 'all', trial: 3, pick: 'random', enrich: false })).json()) as { job: Job };
  expect((await store.jobDomains(random.job.id, 0, 10)).map((d) => d.idx)).toEqual([0, 1, 2]);
  await waitFor(() => job(r, random.job.id), (x) => x.status === 'done', 'random');
}

describe('a run that skips checks', () => {
  it('keeps what earlier scans found with them (subdomains, Akeneo certificates)', async () => {
    const store = new MemoryScanStore();
    const r = await rig({ store });
    await refreshed(r, 'tranco');
    // plain.ch: an earlier, full scan found Zendesk on support.plain.ch (only there).
    const earlier = { ...emptyRow(), domain: 'plain.ch', tools: 'zendesk', support: 'zendesk', evidence: 'zendesk:cname(support→plain.zendesk.com)', details: 'zendesk: support.plain.ch points to plain.zendesk.com (DNS CNAME), a host of this service' };
    await store.putResult('earlier', { rank: 8, row: earlier, enriched: true });
    expect((await store.latestResult('plain.ch'))?.row.tools).toBe('zendesk');
    const { job: j } = (await (await post(r, API + '/jobs', { list: 'all', found: true, subdomains: false, ct: false, enrich: false })).json()) as { job: Job };
    await waitFor(() => job(r, j.id), (x) => x.status === 'done', 'run without subdomains');
    expect((await store.latestResult('plain.ch'))?.row.tools).toBe('zendesk');
  });
});

describe('permanent list of known domains', () => {
  it('imports, tags, subdomains and scans of all known domains (memory)', async () => {
    const store = new MemoryScanStore();
    await checkRegistry(await rig({ store }), store);
  });

  it('reads CSV uploads with a header, keeps company columns only', () => {
    expect(uploadColumns(['chimp.ch', 'plain.ch'])).toBeNull();
    expect(uploadColumns(['domain', 'chimp.ch'])).toBeNull();
    expect(uploadColumns(['Firma,Web,Telefon,Status', 'Chimp AG,chimp.ch,044,Kunde'])).toEqual({
      delimiter: ',', domainCol: 1, tagCols: [{ index: 0, name: 'Firma' }, { index: 3, name: 'Status' }],
    });
  });

  it('probes promising subdomains first, at most eight', () => {
    expect(pickKnownSubdomains(['blog', 'produkte', 'pim', 'support', 'jobs', 'a.b', 'kundenportal'])).toEqual(['produkte', 'kundenportal', 'blog', 'jobs']);
    expect(pickKnownSubdomains(Array.from({ length: 20 }, (_, i) => `x${i}`))).toHaveLength(8);
  });
});

describe('activity log and disk guard', () => {
  const messages = async (r: Rig) => (await r.activity.recent({ limit: 500 })).entries.map((e) => `${e.level} ${e.message}`);

  it('logs a download from start to end, with the size for a percentage', async () => {
    const r = await rig();
    await refreshed(r, 'commoncrawl');
    const log = await messages(r);
    expect(log.some((m) => /^info Common Crawl: download started/.test(m))).toBe(true);
    expect(log.some((m) => /^info Common Crawl: done, \d+ domains in /.test(m))).toBe(true);
    const res = await r.call(API + '/activity');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { entries: { source: string; level: string }[]; stored: boolean; disk: unknown };
    expect(body.entries[0].source).toBe('web-stack-atlas');
    expect(body.stored).toBe(true);
    expect(body.disk).toBeNull();
  });

  it('needs a signed-in person and filters by level and source', async () => {
    const r = await rig();
    expect((await r.app.request(API + '/activity', { headers: { 'X-Web-Stack-Atlas-UI': '1' } })).status).toBe(401);
    expect((await r.app.request(API + '/activity')).status).toBe(403);
    r.activity.info('service', 'a');
    r.activity.warn('web-stack-atlas', 'b');
    r.activity.error('web-stack-atlas', 'c');
    const get = async (q: string) => ((await (await r.call(`${API}/activity${q}`)).json()) as { entries: { message: string }[] }).entries.map((e) => e.message);
    expect(await get('')).toEqual(['c', 'b', 'a']);
    expect(await get('?level=warn')).toEqual(['c', 'b']);
    expect(await get('?level=error')).toEqual(['c']);
    expect(await get('?source=service')).toEqual(['a']);
    const all = (await r.activity.recent()).entries;
    expect(await get(`?before=${all[0].id}`)).toEqual(['b', 'a']);
  });

  it('refuses to download when the database disk is nearly full, and says why', async () => {
    const disk = new FixedDiskMeter({ databases: [{ name: 'railway', bytes: 450 * MiB }], walBytes: 0, usedBytes: 450 * MiB, volumeBytes: 500 * MiB, share: 0.9 });
    const r = await rig({ disk });
    expect((await post(r, API + '/lists/commoncrawl/refresh')).status).toBe(202);
    const l = (await waitFor(() => list(r, 'commoncrawl'), (x) => Boolean(x?.refresh && !x.refresh.running), 'failed refresh')) as unknown as { refresh: { error: string } };
    expect(l.refresh.error).toMatch(/database disk is 90 % full \(450 MB of 500 MB\)/);
    expect(r.standIn.log.some((x) => x.path.includes('domain-ranks'))).toBe(false);
    expect((await messages(r)).some((m) => m.startsWith('error Common Crawl: download failed'))).toBe(true);
    const body = (await (await r.call(API + '/activity')).json()) as { disk: { share: number } };
    expect(body.disk.share).toBe(0.9);
    // Uploads too.
    const up = await r.call(API + '/lists?name=x', { method: 'POST', body: 'a.ch\n' });
    expect(up.status).toBe(507);
    expect(((await up.json()) as { error: { code: string } }).error.code).toBe('disk_full');
  });

  it('stops a running import when the disk fills up', async () => {
    const disk = new FixedDiskMeter({ databases: [], walBytes: 0, usedBytes: 0, volumeBytes: 100, share: 0.5 });
    async function* source() {
      yield [1];
      disk.usage.share = 0.95;
      yield [2];
      yield [3];
    }
    const got: number[][] = [];
    await expect(async () => {
      for await (const b of diskGuard(source(), disk, 0)) got.push(b);
    }).rejects.toThrow(/95 % full/);
    expect(got).toEqual([[1]]);
  });

  it('logs scans and says when a download was cut off by a restart', async () => {
    const store = new MemoryScanStore();
    await store.saveList({ id: 'commoncrawl', name: 'Common Crawl', kind: 'commoncrawl', count: 0, refreshedAt: null, origin: '', refresh: { running: true, read: 17400000, error: null, startedAt: new Date().toISOString() } });
    const r = await rig({ store, startScan: true });
    await waitFor(() => messages(r), (m) => m.some((x) => x.includes('interrupted by a restart')), 'restart warning');
    expect((await store.list('commoncrawl'))?.refresh?.running).toBe(false);
    await refreshed(r, 'tranco');
    const created = (await (await post(r, API + '/jobs', { list: 'tranco', trial: 3, enrich: false })).json()) as { job: Job };
    await waitFor(() => job(r, created.job.id), (j) => j.status === 'done', 'job');
    const log = await messages(r);
    expect(log.some((m) => m.includes('started: 3 domains'))).toBe(true);
    expect(log.some((m) => /done: \d+ sites found in 3 domains/.test(m))).toBe(true);
  });
});

/**
 * One result per domain (since 12 November 2026): a newer scan replaces the result of each domain
 * it covers, removes it when it finds nothing there any more, keeps company data it didn't look up
 * again, and deleting a scan keeps the results. Runs on the memory store and on Postgres.
 */
async function oneResultPerDomain(r: Rig, zone: NonNullable<ScanStandInOptions['zone']>) {
  const scanOf = async (body: Record<string, unknown>) => {
    const created = (await (await post(r, API + '/jobs', { list: 'tranco', enrich: false, ...body })).json()) as { job: Job };
    return waitFor(() => job(r, created.job.id), (j) => j.status === 'done', 'scan');
  };
  await refreshed(r, 'tranco');
  const first = await scanOf({ enrich: true });
  expect((await r.store.latestResult('chimp.ch'))?.jobId).toBe(first.id);
  const firstCount = await r.store.resultCount(first.id);
  expect(firstCount).toBeGreaterThan(1);
  // Pretend the first scan found the company of hubby.ch: a scan without enrichment keeps it.
  const hubby = (await r.store.latestResult('hubby.ch'))!;
  await r.store.putResult(first.id, { ...hubby, row: { ...hubby.row, company: 'Hubby AG', uid: 'CHE-111.222.333' } }, { sameJobOnly: true });

  // chimp.ch drops Mailchimp.
  zone['chimp.ch'] = { TXT: ['v=spf1 -all'] };
  delete zone['k2._domainkey.chimp.ch'];
  const second = await scanOf({});
  expect(await r.store.latestResult('chimp.ch')).toBeUndefined();
  const hubbyNow = (await r.store.latestResult('hubby.ch'))!;
  expect(hubbyNow.jobId).toBe(second.id);
  expect(hubbyNow.row.company).toBe('Hubby AG');
  expect(hubbyNow.row.uid).toBe('CHE-111.222.333');
  // The first scan no longer owns any result; the second owns them all, one less.
  expect(await r.store.resultCount(first.id)).toBe(0);
  expect(await r.store.resultCount(second.id)).toBe(firstCount - 1);
  expect(second.matches).toBe(firstCount - 1);
  // One run: the second replaced the first in the list.
  expect((await r.call(`${API}/jobs/${first.id}`)).status).toBe(404);
  expect(((await (await r.call(API + '/jobs')).json()) as { jobs: Job[] }).jobs.map((j) => j.id)).toEqual([second.id]);
  // Enriching for the first scan now must not undo the second.
  await r.store.putResult(first.id, { ...hubbyNow, row: { ...hubbyNow.row, company: 'Old' } }, { sameJobOnly: true });
  expect((await r.store.latestResult('hubby.ch'))?.row.company).toBe('Hubby AG');

  // "Only": the scan's view has just those rows, the stored result every tool found.
  const onlyHub = await scanOf({ only: ['hubspot'] });
  expect(onlyHub.matches).toBe(1);
  expect(((await (await r.call(`${API}/jobs/${onlyHub.id}/results`)).json()) as { total: number }).total).toBe(1);
  expect(Object.keys((await job(r, onlyHub.id)).counts)).toEqual(['hubspot']);
  expect((await r.store.latestResult('wp.ch'))?.jobId).toBe(onlyHub.id);

  // Deleting a scan keeps its results (they're the domains' latest).
  expect((await r.call(`${API}/jobs/${onlyHub.id}`, { method: 'DELETE' })).status).toBe(200);
  expect((await r.store.latestResult('wp.ch'))?.jobId).toBe(onlyHub.id);

  // The Domains view.
  type Page = { total: number; rows: { domain: string; tools: string[]; lastScannedAt: string | null; result: { company: string } | null }[] };
  const domains = async (q = '') => (await (await r.call(`${API}/domains${q}`)).json()) as Page;
  const all = await domains();
  expect(all.total).toBe(6);
  expect(all.rows.map((d) => d.domain)[0]).toBe('switch.ch'); // Tranco order
  const found = await domains('?scanned=found');
  expect(found.total).toBe(firstCount - 1);
  expect(found.rows.every((d) => d.tools.length > 0)).toBe(true);
  // How many each status shows, with the other filters; the total is the chosen status's.
  const counts = ((await (await r.call(API + '/domains')).json()) as { statusCounts: Record<string, number> }).statusCounts;
  expect(counts).toEqual({ all: 6, found: firstCount - 1, nothing: 6 - (firstCount - 1), yes: 6, no: 0 });
  const narrowed = (await (await r.call(API + '/domains?scanned=found&tool=hubspot')).json()) as { total: number; statusCounts: Record<string, number> };
  expect(narrowed.statusCounts).toMatchObject({ all: 1, found: 1, nothing: 0 });
  expect(narrowed.total).toBe(1);
  const nothing = await domains('?scanned=nothing');
  expect(nothing.rows.map((d) => d.domain)).toContain('chimp.ch');
  expect((await domains('?scanned=no')).total).toBe(0);
  expect((await domains('?tool=hubspot')).rows.map((d) => d.domain)).toEqual(['hubby.ch']);
  expect((await domains('?q=hubby%20ag')).rows.map((d) => d.domain)).toEqual(['hubby.ch']);
  expect((await domains('?q=SHOP')).rows.map((d) => d.domain)).toEqual(['shop.ch']);
  expect((await domains('?q=%25')).total).toBe(0); // % is a character, not a wildcard
  expect((await domains('?source=tranco&limit=2&offset=2')).rows.length).toBe(2);
  const byName = await domains('?sort=domain');
  expect(byName.rows.map((d) => d.domain)).toEqual([...byName.rows.map((d) => d.domain)].sort());
  const byCompany = await domains('?sort=company');
  expect(byCompany.rows[0].result?.company).toBe('Hubby AG');
  expect((await r.call(API + '/domains?scanned=maybe')).status).toBe(400);
  expect((await r.call(API + '/domains?sort=nope')).status).toBe(400);
  // CSV: every match, the list's numbers first, then the latest result's columns.
  const csv = await (await r.call(API + '/domains.csv?scanned=found')).text();
  const lines = csv.replace(/^\ufeff/, '').trim().split('\r\n');
  expect(lines[0].startsWith('domain,sources,tranco_rank,cc_rank,cc_hosts,tags,last_scanned_at,scanned_by,tools,cms')).toBe(true);
  expect(lines.length - 1).toBe(firstCount - 1);
  expect(csv).toContain('Hubby AG');
  // The scan as a whole: every domain's latest result, in list order.
  const whole = (await (await r.call(API + '/results?limit=50')).json()) as { total: number; rows: Record<string, string>[] };
  expect(whole.total).toBe(found.total);
  expect(whole.rows[0].domain).toBe(found.rows[0].domain);
  expect(((await (await r.call(API + '/results?sort=company')).json()) as { rows: Record<string, string>[] }).rows[0].company).toBe('Hubby AG');
  const summary = (await (await r.call(API + '/summary')).json()) as { found: number; scanned: number; companies: number };
  expect(summary).toMatchObject({ found: found.total, scanned: 6 });
  // Hubby AG (set above) and the Zefix match the first run found.
  expect(summary.companies).toBe(found.rows.filter((d) => d.result?.company).length);
  // One domain: its latest result too.
  const one = (await (await r.call(API + '/domains/hubby.ch')).json()) as { result: { company: string; scan: string } };
  expect(one.result.company).toBe('Hubby AG');
}

/** Language filters and sorts, the same on both stores. */
async function languageFilters(store: ScanStore) {
  const sites: [string, string][] = [['de.ch', 'de'], ['dfi.ch', 'de fr it'], ['en.ch', 'en'], ['all.ch', 'de fr it en'], ['none.ch', '']];
  await store.mergeDomains('tranco', sites.map(([domain], i) => ({ rank: i + 1, domain, info: { tranco_rank: i + 1 } })));
  for (const [i, [domain, langs]] of sites.entries()) {
    await store.putResult('lang-job', { rank: i + 1, enriched: true, row: { ...emptyRow(), domain, tools: 'wordpress', languages: langs, lang: langs.split(' ')[0] ?? '' } });
  }
  const names = (rows: { row: { domain: string } }[]) => rows.map((r) => r.row.domain);
  const base = { offset: 0, limit: 10 };
  expect(names(await store.results('lang-job', { ...base, lang: ['fr'] }))).toEqual(['dfi.ch', 'all.ch']);
  expect(names(await store.results('lang-job', { ...base, minLangs: 3 }))).toEqual(['dfi.ch', 'all.ch']);
  expect(names(await store.results('lang-job', { ...base, lang: ['en'], minLangs: 2 }))).toEqual(['all.ch']);
  expect(await store.resultCount('lang-job', undefined, undefined, { minLangs: 1 })).toBe(4);
  // Several languages: sites in any of them.
  expect(names(await store.results('lang-job', { ...base, lang: ['en', 'it'] }))).toEqual(['dfi.ch', 'en.ch', 'all.ch']);
  expect(names(await store.results('lang-job', { ...base, sort: { key: 'languages', dir: 'desc' } }))).toEqual(['all.ch', 'dfi.ch', 'de.ch', 'en.ch', 'none.ch']);
  expect(await store.languageCounts('lang-job')).toEqual({ de: 3, fr: 2, it: 2, en: 2 });
  expect(await store.languageCounts()).toEqual({ de: 3, fr: 2, it: 2, en: 2 });
  const dom = async (q: Partial<DomainQuery>) => (await store.domains({ sort: { key: 'rank', dir: 'asc' }, offset: 0, limit: 10, ...q })).rows.map((d) => d.domain);
  expect(await dom({ lang: ['it'] })).toEqual(['dfi.ch', 'all.ch']);
  expect(await dom({ lang: ['fr', 'en'], minLangs: 4 })).toEqual(['all.ch']);
  expect(await dom({ minLangs: 2 })).toEqual(['dfi.ch', 'all.ch']);
  expect(await dom({ sort: { key: 'languages', dir: 'desc' } })).toEqual(['all.ch', 'dfi.ch', 'de.ch', 'en.ch', 'none.ch']);
  // The domain search of the Scans tab: part of the domain, with the other filters; % and _ are plain text.
  expect(names(await store.results('lang-job', { ...base, q: 'de' }))).toEqual(['de.ch']);
  expect(names(await store.results(null, { ...base, q: 'f' }))).toEqual(['dfi.ch']);
  expect(names(await store.results('lang-job', { ...base, q: 'l', lang: ['de'] }))).toEqual(['all.ch']);
  expect(await store.resultCount(null, undefined, undefined, { q: 'n' })).toBe(2);
  expect(await store.resultCount(null, undefined, undefined, { q: '%' })).toBe(0);
  expect(await store.resultCount(null, undefined, undefined, { q: '_' })).toBe(0);
  // The Domains tab's search still matches more than the domain when combined with a language.
  expect(await dom({ q: 'dfi', lang: ['de'] })).toEqual(['dfi.ch']);
}

describe('languages', () => {
  it('filters and sorts by language and number of languages (memory)', async () => {
    await languageFilters(new MemoryScanStore());
  });

  it('checks the parameters and lists the languages', async () => {
    const r = await rig();
    await refreshed(r, 'tranco');
    const created = (await (await post(r, API + '/jobs', { list: 'tranco', enrich: false })).json()) as { job: Job };
    await waitFor(() => job(r, created.job.id), (j) => j.status === 'done', 'scan');
    expect((await r.call(`${API}/jobs/${created.job.id}/results?lang=German`)).status).toBe(400);
    expect((await r.call(`${API}/jobs/${created.job.id}/results?langs=0`)).status).toBe(400);
    expect((await r.call(API + '/domains?langs=x')).status).toBe(400);
    expect((await r.call(`${API}/jobs/${created.job.id}/results?lang=de&langs=1&sort=languages`)).status).toBe(200);
    expect((await r.call(`${API}/results?lang=de,fr,it`)).status).toBe(200);
    expect((await r.call(`${API}/results?lang=de,French`)).status).toBe(400);
    expect((await r.call(`${API}/results?q=${'x'.repeat(101)}`)).status).toBe(400);
    const searched = (await (await r.call(API + '/results?q=NOTHING-LIKE-THIS')).json()) as { total: number };
    expect(searched.total).toBe(0);
    const csv = await r.call(`${API}/results.csv?q=${encodeURIComponent('a"b')}`);
    expect(csv.headers.get('content-disposition')).toMatch(/filename="scan-[0-9-]+-ab\.csv"/);
    expect((await r.call(API + '/languages?job=nope')).status).toBe(404);
    const langs = (await (await r.call(`${API}/languages?job=${created.job.id}`)).json()) as { languages: Record<string, number> };
    expect(typeof langs.languages).toBe('object');
  });
});

describe('the scan as a whole', () => {
  it('adds every run: 3 domains, then 3 more not scanned yet, make one scan of 6', async () => {
    const r = await rig();
    await refreshed(r, 'tranco');
    const runOf = async (body: Record<string, unknown>) => {
      const created = (await (await post(r, API + '/jobs', { list: 'all', trial: 3, enrich: false, ...body })).json()) as { job: Job };
      return waitFor(() => job(r, created.job.id), (j) => j.status === 'done', 'run');
    };
    const first = await runOf({});
    const second = await runOf({ unscanned: true });
    type Page = { total: number; rows: Record<string, string>[] };
    const all = (await (await r.call(API + '/results?limit=50')).json()) as Page;
    expect(all.total).toBe(first.matches + second.matches);
    // In list order (Tranco rank), whatever run found them.
    const ranks = all.rows.map((row) => Number(row.tranco_rank));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    const summary = (await (await r.call(API + '/summary')).json()) as { found: number; scanned: number; companies: number; counts: Record<string, number> };
    expect(summary).toMatchObject({ found: all.total, scanned: 6 });
    expect(Object.values(summary.counts).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(all.total);
    // Filters work on the whole scan; the CSV numbers its rows.
    const wp = (await (await r.call(API + '/results?tool=wordpress')).json()) as Page;
    expect(wp.rows.map((row) => row.domain)).toEqual(['wp.ch']);
    // A category: sites with a tool in it; with the plugin filter, tools in both.
    const shops = (await (await r.call(API + '/results?category=ecommerce')).json()) as Page;
    expect(shops.rows.map((row) => row.domain)).toEqual(['shop.ch']);
    expect(((await (await r.call(API + '/results?category=cms')).json()) as Page).rows.map((row) => row.domain)).toContain('wp.ch');
    expect((await r.call(API + '/results?category=shops')).status).toBe(400);
    expect((await r.call(API + '/domains?category=cms&scanned=found')).status).toBe(200);
    const csv = (await (await r.call(API + '/results.csv')).text()).replace(/^\ufeff/, '').trim().split('\r\n');
    expect(csv).toHaveLength(all.total + 1);
    expect(csv[1].split(',')[1]).toBe('1');
    // Only the newest run is listed; the scan keeps what the first found.
    expect(((await (await r.call(API + '/jobs')).json()) as { jobs: Job[] }).jobs.map((j) => j.id)).toEqual([second.id]);
  });
});

describe('one run', () => {
  it('keeps the newest run at start-up and never removes one still going', async () => {
    const store = new MemoryScanStore();
    const make = (id: string, status: Job['status'], createdAt: string) => ({
      id, name: id, list: 'tranco', listName: 'Tranco', trial: 10, pick: 'top', only: [], enrich: false, subdomains: false, ct: false,
      status, total: 10, checkpoint: 10, processed: 10, matches: 0, errors: 0, companies: 0, enriched: 0, enrichTotal: 0,
      createdAt, startedAt: createdAt, finishedAt: createdAt, error: null,
    }) as unknown as Job;
    await store.saveJob(make('old', 'done', '2026-11-10T08:00:00Z'));
    await store.saveJob(make('older', 'cancelled', '2026-11-09T08:00:00Z'));
    await store.saveJob(make('paused', 'paused', '2026-11-08T08:00:00Z'));
    await store.saveJob(make('newest', 'done', '2026-11-12T08:00:00Z'));
    const r = await rig({ store, startScan: true });
    await waitFor(() => store.jobs(), (jobs) => jobs.length === 2, 'pruned');
    expect((await store.jobs()).map((j) => j.id).sort()).toEqual(['newest', 'paused']);
    expect((await r.activity.recent()).entries.some((e) => e.message.startsWith('Run "old" removed'))).toBe(true);
  });
});

describe('one result per domain', () => {
  it('replaces, removes, keeps company data, and the Domains view (memory)', async () => {
    const zone = structuredClone(DEFAULT_ZONE);
    const r = await rig({ standIn: await startScanStandIn({ zone }) });
    await oneResultPerDomain(r, zone);
  });
});

// With a Postgres (TEST_DATABASE_URL=postgres://…/web_stack_atlas_test): the same flows on the real store.
describe.skipIf(!process.env.TEST_DATABASE_URL)('scan on Postgres', () => {
  const url = process.env.TEST_DATABASE_URL ?? '';
  const fresh = async () => {
    await ensureDatabase(url);
    const store = new PostgresScanStore(url);
    await store.migrate();
    return store;
  };

  it('marks a run\'s scanned domains when the writes during the run failed', async () => {
    class FlakyPg extends PostgresScanStore {
      override async markScanned(): Promise<void> {
        throw new Error('database unavailable');
      }
    }
    await ensureDatabase(url);
    const store = new FlakyPg(url);
    await store.migrate();
    const r = await rig({ store });
    await refreshed(r, 'tranco');
    const { job: j } = (await (await post(r, API + '/jobs', { list: 'tranco', enrich: false })).json()) as { job: Job };
    await waitFor(() => job(r, j.id), (x) => x.status === 'done', 'flaky Postgres run');
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    const marked = async () => Number((await admin.query(
      'SELECT count(*) AS n FROM scan_job_domains j JOIN scan_domains d ON d.domain = j.domain WHERE j.job_id = $1 AND d.last_scanned_at IS NOT NULL', [j.id])).rows[0].n);
    expect(await marked()).toBe(6);
    // Lost again: the first three (before a checkpoint), then the rest.
    await admin.query('UPDATE scan_domains d SET last_scanned_at = NULL FROM scan_job_domains j WHERE j.job_id = $1 AND j.domain = d.domain', [j.id]);
    expect(await store.markJobScanned(j.id, 3)).toEqual({ picked: 3, repaired: 3 });
    expect(await marked()).toBe(3);
    expect(await store.markJobScanned(j.id, null)).toEqual({ picked: 6, repaired: 3 });
    expect(await store.markJobScanned(j.id, null)).toEqual({ picked: 6, repaired: 0 });
    await admin.end();
  });

  it('keeps the Access list across a restart', async () => {
    await ensureDatabase(url);
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query('DROP TABLE IF EXISTS scan_access');
    await admin.end();
    const first = new AccessList();
    await first.usePostgres(url);
    await first.add('ada@supertext.com', 'Remy');
    await first.add('@supertext.ch', null);
    expect((await first.add('ADA@supertext.com', 'x')).added).toBe(false);
    await first.close();
    const second = new AccessList();
    await second.usePostgres(url);
    expect(second.list().map((e) => e.entry)).toEqual(['@supertext.ch', 'ada@supertext.com']);
    expect(second.list()[1].addedBy).toBe('Remy');
    expect(second.allows('someone@supertext.ch')).toBe(true);
    expect(second.allows('someone@supertext.ch.evil.io')).toBe(false);
    expect(await second.remove('ada@supertext.com')).toBe(true);
    await second.close();
    const third = new AccessList();
    await third.usePostgres(url);
    expect(third.allows('ada@supertext.com')).toBe(false);
    await third.close();
  });

  it('keeps the activity log across a restart and measures the disk', async () => {
    await ensureDatabase(url);
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query('DROP TABLE IF EXISTS scan_activity');
    await admin.end();
    const first = new Activity({ console: false });
    await first.usePostgres(url);
    first.info('web-stack-atlas', 'one');
    first.error('web-stack-atlas', 'two');
    await first.close();
    const second = new Activity({ console: false });
    await second.usePostgres(url);
    second.info('service', 'three');
    await second.flush();
    const { entries, stored } = await second.recent();
    expect(entries.map((e) => e.message)).toEqual(['three', 'two', 'one']);
    expect(entries[0].id).toBeGreaterThan(entries[1].id);
    expect(stored).toBe(true);
    await second.close();

    const disk = new PostgresDiskMeter(url, 100000);
    const u = await disk.measure();
    expect(u.databases.some((d) => d.name === new URL(url).pathname.slice(1))).toBe(true);
    expect(u.usedBytes).toBeGreaterThan(0);
    expect(u.share).toBeGreaterThan(0);
    expect(u.share).toBeLessThan(0.85);
    await disk.check();
    await disk.close();
    // A tiny volume: the check refuses.
    const tiny = new PostgresDiskMeter(url, 1);
    await expect(tiny.check()).rejects.toThrow(/database disk is \d+ % full/);
    await tiny.close();
  });

  it('one result per domain on Postgres (same scenario)', async () => {
    const store = await fresh();
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query('TRUNCATE scan_results, scan_domains, scan_jobs, scan_job_domains, scan_lists, scan_list_domains');
    await admin.end();
    const zone = structuredClone(DEFAULT_ZONE);
    const r = await rig({ store, standIn: await startScanStandIn({ zone }) });
    try {
      await oneResultPerDomain(r, zone);
    } finally {
      await store.close();
    }
  });

  it('language filters on Postgres', async () => {
    const store = await fresh();
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query('TRUNCATE scan_results, scan_domains');
    await admin.end();
    try {
      await languageFilters(store);
    } finally {
      await store.close();
    }
  });

  it('moves results kept per scan to one per domain, the newest', async () => {
    await ensureDatabase(url);
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    try {
      await admin.query('DROP TABLE IF EXISTS scan_results');
      await admin.query('TRUNCATE scan_domains, scan_jobs');
      // The table as it was until 12 November 2026.
      await admin.query(`CREATE TABLE scan_results (job_id TEXT NOT NULL, domain TEXT NOT NULL, rank INTEGER NOT NULL, tools TEXT[] NOT NULL,
        enriched BOOLEAN NOT NULL DEFAULT false, row JSONB NOT NULL, PRIMARY KEY (job_id, domain))`);
      const jobData = (id: string, startedAt: string) => JSON.stringify({ id, startedAt });
      await admin.query("INSERT INTO scan_jobs (id, created_at, data) VALUES ('old', '2026-11-10', $1), ('new', '2026-11-11', $2), ('later', '2026-11-12', $3)",
        [jobData('old', '2026-11-10T08:00:00Z'), jobData('new', '2026-11-11T08:00:00Z'), jobData('later', '2026-11-12T08:00:00Z')]);
      const row = (domain: string, company: string) => JSON.stringify({ domain, tools: 'wordpress', company });
      await admin.query(`INSERT INTO scan_results (job_id, domain, rank, tools, row) VALUES
        ('old', 'a.ch', 1, '{wordpress}', $1), ('new', 'a.ch', 1, '{wordpress}', $2),
        ('old', 'b.ch', 2, '{wordpress}', $3),
        ('gone', 'c.ch', 3, '{wordpress}', $4), ('old', 'c.ch', 3, '{wordpress}', $5),
        ('old', 'd.ch', 4, '{wordpress}', $6)`,
        [row('a.ch', 'A old'), row('a.ch', 'A new'), row('b.ch', 'B'), row('c.ch', 'C deleted scan'), row('c.ch', 'C old'), row('d.ch', 'D')]);
      // d.ch: a later scan found nothing there.
      await admin.query("INSERT INTO scan_domains (domain, sources, last_scanned_at, last_scan, last_tools) VALUES ('d.ch', '{tranco}', '2026-11-12T09:00:00Z', 'later', '{}')");
      // a.ch was scanned before scans were recorded on the permanent list.
      await admin.query("INSERT INTO scan_domains (domain, sources) VALUES ('a.ch', '{tranco}')");
      const store = new PostgresScanStore(url);
      await store.migrate();
      await store.migrate(); // runs once
      const a = await store.knownDomain('a.ch');
      expect(a?.lastScan).toBe('new');
      expect(a?.lastScannedAt).toBe('2026-11-11T08:00:00.000Z');
      expect(a?.lastTools).toEqual(['wordpress']);
      expect((await store.knownDomain('d.ch'))?.lastScan).toBe('later');
      expect((await store.latestResult('a.ch'))?.row.company).toBe('A new');
      expect((await store.latestResult('b.ch'))?.jobId).toBe('old');
      expect((await store.latestResult('c.ch'))?.row.company).toBe('C old');
      expect(await store.latestResult('d.ch')).toBeUndefined();
      const { rows } = await admin.query("SELECT count(*)::int AS n FROM scan_results");
      expect(rows[0].n).toBe(3);
      await store.close();
    } finally {
      await admin.query('DROP TABLE IF EXISTS scan_results');
      await admin.end();
    }
  });

  it('survives a connection the server drops (it used to end the process)', async () => {
    const store = await fresh();
    try {
      const pool = (store as unknown as { pool: pg.Pool }).pool;
      expect(() => pool.emit('error', new Error('Connection terminated unexpectedly'))).not.toThrow();
      expect((await store.lists()).length).toBeGreaterThanOrEqual(0);
    } finally {
      await store.close();
    }
  });

  it('keeps the permanent list in Postgres', async () => {
    const store = await fresh();
    try {
      // The permanent list outlives jobs: start from an empty one.
      const client = new pg.Client({ connectionString: url });
      await client.connect();
      // Results too: a domain with a result counts as scanned (other tests in this database leave some).
      await client.query('TRUNCATE scan_domains, scan_hosts, scan_results');
      await client.end();
      await checkRegistry(await rig({ store }), store);
    } finally {
      for (const id of (await store.jobs()).map((x) => x.id)) await store.deleteJob(id);
      for (const l of await store.lists()) await store.deleteList(l.id);
      await store.close();
    }
  });

  it('fills the permanent list once from the lists already in the database', async () => {
    const store = await fresh();
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      await client.query('TRUNCATE scan_domains');
      await client.query(`DELETE FROM scan_list_domains WHERE list_id IN ('tranco', 'commoncrawl')`);
      await client.query(`INSERT INTO scan_list_domains (list_id, rank, domain) VALUES ('tranco', 5, 'a.ch'), ('commoncrawl', 9, 'a.ch'), ('commoncrawl', 3, 'b.ch')`);
      await store.migrate();
      expect(await store.knownDomain('a.ch')).toMatchObject({ sources: ['commoncrawl', 'tranco'], tranco_rank: 5, cc_rank: 9 });
      expect(await store.knownDomain('b.ch')).toMatchObject({ sources: ['commoncrawl'], cc_rank: 3 });
      await client.query(`INSERT INTO scan_list_domains (list_id, rank, domain) VALUES ('tranco', 6, 'c.ch')`);
      await store.migrate(); // not again: the list isn't empty any more
      expect(await store.knownDomain('c.ch')).toBeUndefined();
    } finally {
      await client.query(`DELETE FROM scan_list_domains WHERE list_id IN ('tranco', 'commoncrawl')`);
      await client.query('TRUNCATE scan_domains');
      await client.end();
      await store.close();
    }
  });

  it('sorts in Postgres the same way as in memory', async () => {
    const store = await fresh();
    try {
      await checkSorting(store, 'scan-sort-pg');
    } finally {
      await store.deleteJob('scan-sort-pg');
      await store.close();
    }
  });

  it('lists, trial with Zefix, random sample, pause/resume, CSV, restart', async () => {
    const store = await fresh();
    try {
      const r = await rig({ store, delayMs: 15 });
      expect((await refreshed(r, 'tranco'))?.count).toBe(6);
      expect((await refreshed(r, 'tranco'))?.count).toBe(6); // a second refresh replaces, doesn't add
      expect((await refreshed(r, 'commoncrawl'))?.count).toBe(6);

      const { job: j } = (await (await post(r, API + '/jobs', { list: 'tranco', trial: 6 })).json()) as { job: Job };
      await waitFor(() => job(r, j.id), (x) => x.processed >= 2, 'two domains');
      await post(r, `${API}/jobs/${j.id}/pause`);
      await waitFor(() => job(r, j.id), (x) => x.status === 'paused', 'pause');
      await post(r, `${API}/jobs/${j.id}/resume`);
      const done = await waitFor(() => job(r, j.id), (x) => x.status === 'done', 'done');
      expect(done.matches).toBe(4);
      expect(done.counts).toMatchObject({ mailchimp: 1, wordpress: 1, shopify: 1, hubspot: 1 });
      const { rows, total } = (await (await r.call(`${API}/jobs/${j.id}/results?tool=wordpress`)).json()) as { rows: Record<string, string>[]; total: number };
      expect(total).toBe(1);
      expect(rows[0]).toMatchObject({ domain: 'wp.ch', company: 'Supertext AG', rank: '4' });
      const csv = await (await r.call(`${API}/jobs/${j.id}/results.csv`)).text();
      expect(csv.split('\r\n').filter(Boolean)).toHaveLength(5);

      // Restart in the middle of a run: j as it was (a new run removes finished ones from the list).
      const saved = (await store.job(j.id)) as Job;
      const sample = (await (await post(r, API + '/jobs', { list: 'commoncrawl', trial: 3, pick: 'random', enrich: false })).json()) as { job: Job };
      expect(sample.job.total).toBe(3);
      await waitFor(() => job(r, sample.job.id), (x) => x.status === 'done', 'sample');
      const idx = await store.jobDomains(sample.job.id, 0, 10);
      expect(idx.map((d) => d.idx)).toEqual([0, 1, 2]);

      expect(await store.job(j.id)).toBeUndefined();
      await store.saveJob({ ...saved, status: 'running', checkpoint: 2, processed: 2, finishedAt: null });
      const again = await rig({ store, standIn: r.standIn, startScan: true });
      const resumed = await waitFor(() => job(again, j.id), (x) => x.status === 'done', 'resumed');
      // It went on from its checkpoint to the end. (The random sample may have taken over some of its
      // domains' results meanwhile: one result per domain, the latest. So count what it owns now.)
      expect(resumed.processed).toBe(resumed.total);
      expect(resumed.matches).toBe(await store.resultCount(j.id));
      expect(resumed.matches).toBeGreaterThanOrEqual(2);
      expect((await r.call(`${API}/jobs/${j.id}`, { method: 'DELETE' })).status).toBe(200);
      // Deleting a scan keeps its results: they are the domains' latest results.
      expect(await store.job(j.id)).toBeUndefined();
      expect(await store.resultCount(j.id)).toBe(resumed.matches);
    } finally {
      for (const id of (await store.jobs()).map((x) => x.id)) await store.deleteJob(id);
      for (const l of await store.lists()) await store.deleteList(l.id);
      await store.close();
    }
  });
});

describe('Swiss web hosts', async () => {
  const { CONTEXT_TOOLS, signalsFor } = await import('../src/scan/fingerprints.js');
  const site = (url: string) => ({ html: '<html><head><meta name="generator" content="WordPress 6.7"></head></html>', url, status: 200, headers: {}, cookies: [] }) as Page;
  const deps = (zone: Parameters<typeof mapDns>[0], url: string) => ({
    dns: mapDns(zone), fetchSite: (async (u: string) => (u === url ? site(url) : null)) as SiteFetcher, akeneoCt: new Map(), subdomains: [], findUid: false,
  });

  it('reads the nameservers and the reverse DNS name of the site', async () => {
    const row = await scanDomain('beck.ch', deps({
      'beck.ch': { NS: ['ns1.cyon.ch', 'ns2.cyon.ch'], A: ['192.0.2.10'] },
      '192.0.2.10': { PTR: 's123.cyon.net' },
    }, 'https://beck.ch/'));
    expect(row?.hosting.split(' ')).toContain('cyon');
    expect(row?.evidence).toContain('cyon:ns(ns1.cyon.ch)+ptr(s123.cyon.net)');
    expect(row?.details).toContain('a server named s123.cyon.net');
  });

  it('tells DNS and server apart when they are at different hosts', async () => {
    const row = await scanDomain('mix.ch', deps({
      'mix.ch': { NS: ['ns.hostpoint.ch', 'ns2.hostpoint.ch', 'ns3.hostpoint.ch'] },
      'www.mix.ch': { A: ['192.0.2.20'] },
      '192.0.2.20': { PTR: 'web01.nine.ch' },
    }, 'https://www.mix.ch/'));
    expect(row?.evidence).toContain('hostpoint:ns(ns.hostpoint.ch)');
    expect(row?.evidence).toContain('nine:ptr(web01.nine.ch)');
  });

  it('is context only, skips www. behind a CNAME and ignores look-alike names', async () => {
    const only = await scanDomain('bare.ch', { ...deps({ 'bare.ch': { NS: ['ns11.infomaniak.ch'] } }, 'https://bare.ch/'), fetchSite: (async (u: string) => (u === 'https://bare.ch/' ? { ...site(u), html: '<html></html>' } : null)) as SiteFetcher });
    expect(only?.tools).toBe('infomaniak');
    expect(CONTEXT_TOOLS.has('infomaniak')).toBe(true);
    const cdn = await scanDomain('cdn.ch', deps({
      'cdn.ch': { NS: ['ns1.notcyon.ch'] },
      'www.cdn.ch': { CNAME: 'cdn.example.net', A: ['192.0.2.30'] },
      '192.0.2.30': { PTR: 's1.cyon.net' },
    }, 'https://www.cdn.ch/'));
    expect(cdn?.hosting ?? '').not.toContain('cyon');
    expect(signalsFor('hostpoint').map((s) => s.where).join(' ')).toContain('nameservers');
  });
});

describe('Lovable', async () => {
  const { Evidence, matchPage } = await import('../src/scan/fingerprints.js');
  it('reads Lovable from the server name when the page is blocked, and from /__l5e/ files', async () => {
    const row = await scanDomain('fest.ch', {
      dns: mapDns({ 'fest.ch': { A: ['185.158.133.1'] }, '185.158.133.1': { PTR: 'lovable-app-cd-1-4.p.l5e.io' } }),
      fetchSite: (async () => null) as SiteFetcher, akeneoCt: new Map(), subdomains: [], findUid: false,
    });
    expect(row?.hosting).toContain('lovable');
    expect(row?.evidence).toContain('lovable:ptr(lovable-app-cd-1-4.p.l5e.io)');
    const ev = new Evidence();
    matchPage(page('<link rel="preload" as="image" href="/__l5e/assets-v1/9b648936/gallery.jpg"/>'), ev);
    expect(ev.tools).toContain('lovable');
  });
});

describe('Cloudflare bot check and TanStack Start', async () => {
  const { Evidence, matchPage, CONTEXT_TOOLS } = await import('../src/scan/fingerprints.js');
  it('notes the bot check (cf-mitigated: challenge) and still reads the host from DNS', async () => {
    const seen: unknown[] = [];
    const row = await scanDomain('fest.ch', {
      dns: mapDns({ 'fest.ch': { A: ['185.158.133.1'] }, '185.158.133.1': { PTR: 'lovable-app-cd-1-4.p.l5e.io' } }),
      fetchSite: (async (u: string, o?: { anyStatus?: boolean }) => {
        seen.push(u);
        return o?.anyStatus ? { html: '<html><title>Just a moment...</title></html>', url: u, status: 403, headers: { 'cf-mitigated': 'challenge', server: 'cloudflare' }, cookies: [] } : null;
      }) as SiteFetcher,
      akeneoCt: new Map(), subdomains: [], findUid: false,
    });
    expect(row?.tools.split(' ')).toEqual(expect.arrayContaining(['cloudflare-bot-check', 'cloudflare', 'lovable']));
    expect(row?.details).toContain('cf-mitigated: challenge');
    expect(row?.title).toBe(''); // the challenge page is not the site
    expect(seen).toHaveLength(1); // the other addresses get the same check
    expect(CONTEXT_TOOLS.has('cloudflare-bot-check')).toBe(true);
  });

  it('ignores other error pages', async () => {
    const row = await scanDomain('err.ch', {
      dns: mapDns({ 'err.ch': {} }),
      fetchSite: (async (u: string) => ({ html: '<html></html>', url: u, status: 503, headers: { server: 'cloudflare' }, cookies: [] })) as SiteFetcher,
      akeneoCt: new Map(), subdomains: [], findUid: false,
    });
    expect(row).toBeNull();
  });

  it('recognises TanStack Start from its server-rendered stream', () => {
    const ev = new Evidence();
    matchPage(page('<script data-tsr-stream-part="">(self.$R=self.$R||{})["tsr"]=[];self.$_TSR={h(){}}</script><script>(function(){})("tsr-scroll-restoration-v1_3")</script>'), ev);
    expect(ev.tools).toContain('tanstack-start');
    const none = new Evidence();
    matchPage(page('<p>We use TanStack Query and the word tsr.</p>'), none);
    expect(none.tools).not.toContain('tanstack-start');
  });
});

describe('languages', async () => {
  const { detectLanguages } = await import('../src/scan/company.js');
  const at = (html: string) => detectLanguages({ html, url: 'https://example.com/', status: 200, headers: {}, cookies: [] }).all;
  it('counts every declared ISO 639-1 language (hreflang, html lang), as on vibesail.com', () => {
    const tags = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'nl', 'pt', 'ru', 'zh', 'x-default'].map((l) => `<link rel="alternate" hreflang="${l}" href="https://example.com/${l}/">`).join('');
    expect(at(`<html lang="en"><head>${tags}</head></html>`)).toEqual(['ar', 'de', 'en', 'es', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'nl', 'pt', 'ru', 'zh']);
    expect(at('<html lang="sv-SE">')).toEqual(['sv']);
    expect(at('<html lang="xx"><link hreflang="qq" href="/qq/">')).toEqual([]);
  });
  it('guesses from /xx/ links only for codes that are not usually something else', () => {
    expect(at('<a href="/ko/">한국어</a><a href="/sv/">Svenska</a><a href="/cs/">Čeština</a>')).toEqual(['cs', 'ko', 'sv']);
    expect(at('<a href="/id/123">Item</a><a href="/hr/">Jobs</a><a href="/uk/">UK</a><a href="/in/">India</a><a href="/me/">Me</a><a href="/ca/">Canada</a>')).toEqual([]);
  });
});
