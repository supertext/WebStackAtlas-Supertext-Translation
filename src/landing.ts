import { Hono } from 'hono';
import { CSP } from './scan/ui.js';

/**
 * The public page at /: what Web Stack Atlas does, Europe's website systems on a tile map (from
 * /public/api/stats), checking one website (/public/api/scan) and asking for access
 * (/public/api/access-request). Three static files, the same strict CSP as the staff page: no
 * inline script or style, values from the API set with textContent only. Fonts, logo and icon
 * come from the staff page's routes (/ui/web-stack-atlas/…).
 */

const HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Web Stack Atlas · Which systems run Europe’s websites</title>
<meta name="description" content="Web Stack Atlas by Supertext: which CMS, shops and site builders run the best-ranked websites of 32 European countries, and which systems a given website uses.">
<link rel="preload" href="/ui/web-stack-atlas/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/ui/web-stack-atlas/fonts/lexend-exa.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/landing.css">
<link rel="icon" type="image/svg+xml" href="/ui/web-stack-atlas/favicon.svg">
<script src="/landing.js" defer></script>
</head>
<body>
<header class="bar">
  <a class="brand" href="/"><img src="/ui/web-stack-atlas/logo.svg" alt="Supertext" width="110" height="20"><span>Web Stack Atlas</span></a>
  <nav aria-label="On this page">
    <a href="#atlas">Atlas</a>
    <a href="#check">Check a website</a>
    <a href="#what">What it does</a>
    <a href="/compare">Compare</a>
    <a href="/api/docs">API</a>
    <a href="#signup">Sign up</a>
  </nav>
  <a class="signin" href="/auth/login?next=/ui/web-stack-atlas">Sign in</a>
</header>

<main>
<section class="hero" id="atlas" aria-labelledby="hero-h">
  <div class="hero-text">
    <h1 id="hero-h">Which systems run Europe’s websites?</h1>
    <p class="lede">We read the best-ranked websites of 32 European countries and recognise the CMS, shop, PIM, site builder and the tools behind each one. Pick a system and see where it leads.</p>
    <p class="figures" id="figures" aria-live="polite"></p>
  </div>
  <div class="atlas">
    <div class="pick" id="pick" role="radiogroup" aria-label="System shown on the map"></div>
    <div class="map-wrap">
      <div class="map" id="map" role="group" aria-label="Share per country"></div>
      <aside class="detail" id="detail" aria-live="polite">
        <p class="detail-hint">Choose a country.</p>
      </aside>
    </div>
    <p class="scale" id="scale" aria-hidden="true"></p>
    <p class="note" id="note"></p>
  </div>
</section>

<section class="band" id="check" aria-labelledby="check-h">
  <div class="cols">
    <div>
      <h2 id="check-h">Check a website</h2>
      <p>Which CMS, shop or site builder does it run, in which languages, and is there a Supertext plugin for it? If we scanned it in the last 90 days you get our result at once; otherwise we scan it now, which takes up to half a minute.</p>
    </div>
    <div>
      <form id="check-form" class="check" novalidate>
        <label for="check-url">Website</label>
        <div class="row">
          <input id="check-url" name="url" type="text" inputmode="url" autocomplete="url" placeholder="example.ch" required maxlength="300">
          <button type="submit" id="check-go">Check</button>
        </div>
        <p class="msg" id="check-msg" role="status"></p>
      </form>
      <div class="result" id="result" hidden></div>
    </div>
  </div>
</section>

<section class="band" id="what" aria-labelledby="what-h">
  <h2 id="what-h">What Web Stack Atlas does</h2>
  <dl class="features">
    <div><dt>Recognises 90 systems</dt><dd>CMS from WordPress to TYPO3 and AEM, shops, PIM, help desks, newsletter tools, translation plugins and site generators such as Hugo and Next.js, each with the evidence that gave it away.</dd></div>
    <div><dt>Counts languages</dt><dd>Reads the language versions a site links to, so you see who already publishes in two, three or more languages, and in which.</dd></div>
    <div><dt>Names the company and the agency</dt><dd>Matches Swiss sites with the commercial register and finds the web agency credited on the site, so you know whom to talk to.</dd></div>
    <div><dt>Scores leads</dt><dd>Weighs whether Supertext has a plugin for the system, how many languages the site has, its size and rank, into one score from 0 to 100.</dd></div>
    <div><dt>Compares countries fairly</dt><dd>Every country’s best-ranked domains are scanned to the same depth, so a small country and a large one compare on the same terms.</dd></div>
    <div><dt>Scans at scale</dt><dd>More than two million known domains from Tranco and Common Crawl, scanned in batches or all at once, and exported as CSV.</dd></div>
  </dl>
</section>

<section class="band" id="signup" aria-labelledby="signup-h">
  <div class="cols">
    <div>
      <h2 id="signup-h">Sign up for free</h2>
      <p>Browse every site Web Stack Atlas has found: which CMS, shop or other system runs it, how that was recognised, and its languages. Filter by system, country and language, and scan a website yourself.</p>
      <p class="small">No password: we e-mail you a link to sign in, each time. Company data, agencies, lead scores and downloads stay with Supertext staff and partners (<a href="#access">request access</a>).</p>
    </div>
    <form id="signup-form" class="ask" novalidate>
      <label for="signup-email">E-mail</label>
      <input id="signup-email" name="email" type="email" autocomplete="email" required maxlength="200">
      <div class="trap" aria-hidden="true"><label for="signup-website">Website</label><input id="signup-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
      <button type="submit" id="signup-go">Send sign-in link</button>
      <p class="msg" id="signup-msg" role="status"></p>
    </form>
  </div>
</section>

<section class="band" id="access" aria-labelledby="access-h">
  <div class="cols">
    <div>
      <h2 id="access-h">Request access</h2>
      <p>The full Web Stack Atlas, with sites, companies, agencies and lead scores, is for Supertext staff and partners. Tell us who you are and what you’d use it for; we’ll get back to you by e-mail.</p>
      <p class="small">Supertext staff with a Supertext account can <a href="/auth/login?next=/ui/web-stack-atlas">sign in</a> right away.</p>
    </div>
    <form id="ask-form" class="ask" novalidate>
      <label for="ask-name">Name</label>
      <input id="ask-name" name="name" type="text" autocomplete="name" required maxlength="120">
      <label for="ask-email">E-mail</label>
      <input id="ask-email" name="email" type="email" autocomplete="email" required maxlength="200">
      <label for="ask-company">Company <span class="opt">(optional)</span></label>
      <input id="ask-company" name="company" type="text" autocomplete="organization" maxlength="160">
      <label for="ask-message">What would you use it for? <span class="opt">(optional)</span></label>
      <textarea id="ask-message" name="message" rows="4" maxlength="1000"></textarea>
      <div class="trap" aria-hidden="true"><label for="ask-website">Website</label><input id="ask-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
      <button type="submit" id="ask-go">Send request</button>
      <p class="msg" id="ask-msg" role="status"></p>
    </form>
  </div>
</section>
</main>

<footer class="foot">
  <p>A Supertext service. Domains from <a href="https://tranco-list.eu/">Tranco</a> and <a href="https://commoncrawl.org/">Common Crawl</a>; Swiss companies from <a href="https://www.zefix.ch/">Zefix</a>.</p>
  <p><a href="https://www.supertext.com/">supertext.com</a> · <a href="/compare">Compared with BuiltWith and others</a> · <a href="/auth/login?next=/ui/web-stack-atlas">Sign in</a></p>
</footer>
</body>
</html>
`;

/** /compare: how Web Stack Atlas differs from BuiltWith, Wappalyzer, W3Techs and Similarweb. Static, no script. */
const COMPARE_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Web Stack Atlas compared with BuiltWith, Wappalyzer and W3Techs</title>
<meta name="description" content="How Web Stack Atlas differs from BuiltWith, Wappalyzer, W3Techs and Similarweb: coverage, Europe and Switzerland, company and agency data, languages, prices. With sources, checked December 2026.">
<link rel="preload" href="/ui/web-stack-atlas/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/ui/web-stack-atlas/fonts/lexend-exa.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/landing.css">
<link rel="icon" type="image/svg+xml" href="/ui/web-stack-atlas/favicon.svg">
</head>
<body>
<header class="bar">
  <a class="brand" href="/"><img src="/ui/web-stack-atlas/logo.svg" alt="Supertext" width="110" height="20"><span>Web Stack Atlas</span></a>
  <nav aria-label="Site">
    <a href="/#atlas">Atlas</a>
    <a href="/#check">Check a website</a>
    <a href="/compare" aria-current="page">Compare</a>
    <a href="/api/docs">API</a>
    <a href="/#access">Request access</a>
  </nav>
  <a class="signin" href="/auth/login?next=/ui/web-stack-atlas">Sign in</a>
</header>

<main>
<section class="hero compare-hero" aria-labelledby="cmp-h">
  <div class="hero-text">
    <h1 id="cmp-h">Web Stack Atlas, BuiltWith and the others</h1>
    <p class="lede">They all read websites from the outside and say what runs them. They answer different questions. BuiltWith and Wappalyzer sell lead lists for the whole web, W3Techs publishes market shares, and Web Stack Atlas goes deep on European websites, the companies and agencies behind them, and their languages.</p>
  </div>
  <div class="answers">
    <h2 class="answers-h">Which one for what</h2>
    <dl>
      <div><dt>Lists of every site worldwide that runs a technology</dt><dd>BuiltWith or Wappalyzer</dd></div>
      <div><dt>Market shares of web technologies, free</dt><dd>W3Techs</dd></div>
      <div><dt>Technology data inside a sales-intelligence suite</dt><dd>Similarweb</dd></div>
      <div><dt>Which systems Swiss and European websites run, who builds them, and in how many languages</dt><dd>Web Stack Atlas</dd></div>
    </dl>
  </div>
</section>

<section class="band" aria-labelledby="table-h">
  <h2 id="table-h">Side by side</h2>
  <p class="small">From each vendor’s own pages, checked on 8 December 2026. Prices in US dollars per month as published, without tax; they change, so check the vendor before you buy.</p>
  <div class="cmp-wrap">
    <table class="cmp">
      <thead><tr><th scope="col"><span class="sr">Question</span></th><th scope="col" class="us">Web Stack Atlas</th><th scope="col">BuiltWith</th><th scope="col">Wappalyzer</th><th scope="col">W3Techs</th><th scope="col">Similarweb</th></tr></thead>
      <tbody>
        <tr><th scope="row">What it is for</th>
          <td class="us" data-tool="Web Stack Atlas">Finding European websites on systems Supertext integrates with, and the companies and agencies behind them</td>
          <td data-tool="BuiltWith">Technology lookups and lead lists for the whole web</td>
          <td data-tool="Wappalyzer">Browser extension, lead lists and an API</td>
          <td data-tool="W3Techs">Public statistics on technology use</td>
          <td data-tool="Similarweb">Technology data sold as datasets and inside its sales tools (formerly SimilarTech)</td></tr>
        <tr><th scope="row">Websites covered</th>
          <td class="us" data-tool="Web Stack Atlas">2.3 million known domains in 32 European countries; over 300,000 scanned</td>
          <td data-tool="BuiltWith">Over 370 million active domains, by its own count</td>
          <td data-tool="Wappalyzer">No figure published</td>
          <td data-tool="W3Techs">“Well over 20 million” sites with meaningful content</td>
          <td data-tool="Similarweb">100 million+ domains in 190+ countries</td></tr>
        <tr><th scope="row">Technologies recognised</th>
          <td class="us" data-tool="Web Stack Atlas">169, chosen for localization work: CMS, website builders, shops, PIM, translation tools, help desks, site generators, front-end frameworks, web servers and hosting (with 16 Swiss web hosts)</td>
          <td data-tool="BuiltWith">About 129,000, by its own count</td>
          <td data-tool="Wappalyzer">No figure published</td>
          <td data-tool="W3Techs">—</td>
          <td data-tool="Similarweb">8,000+</td></tr>
        <tr><th scope="row">Comparing countries</th>
          <td class="us" data-tool="Web Stack Atlas">Yes: each country’s best-ranked 2,000 domains, scanned to the same depth</td>
          <td data-tool="BuiltWith">Filters by country</td>
          <td data-tool="Wappalyzer">Filters by country and top-level domain</td>
          <td data-tool="W3Techs">Breakdowns by top-level domain</td>
          <td data-tool="Similarweb">190+ countries covered</td></tr>
        <tr><th scope="row">The company behind a site</th>
          <td class="us" data-tool="Web Stack Atlas">Swiss and Liechtenstein companies from the commercial register (Zefix), with size and status</td>
          <td data-tool="BuiltWith">Company names, phone numbers and e-mails in its exports; no personal data on EU residents</td>
          <td data-tool="Wappalyzer">Company and contact details in its lead lists</td>
          <td data-tool="W3Techs">No</td>
          <td data-tool="Similarweb">Data on 30 million+ companies</td></tr>
        <tr><th scope="row">The web agency that built it</th>
          <td class="us" data-tool="Web Stack Atlas">Yes, as credited on the site (footer, imprint, meta tag)</td>
          <td data-tool="BuiltWith">—</td>
          <td data-tool="Wappalyzer">—</td>
          <td data-tool="W3Techs">No</td>
          <td data-tool="Similarweb">—</td></tr>
        <tr><th scope="row">Languages and translation tools</th>
          <td class="us" data-tool="Web Stack Atlas">Every site’s languages, plus Weglot, WPML, Polylang, GTranslate and other translation tools</td>
          <td data-tool="BuiltWith">—</td>
          <td data-tool="Wappalyzer">Lists filter by language</td>
          <td data-tool="W3Techs">Content-language statistics</td>
          <td data-tool="Similarweb">—</td></tr>
        <tr><th scope="row">Check one website for free</th>
          <td class="us" data-tool="Web Stack Atlas">Yes, on this site, without an account</td>
          <td data-tool="BuiltWith">Free profile reports and browser extension; detailed lookups $144 a year</td>
          <td data-tool="Wappalyzer">Browser extension; 50 lookups a month with a free account</td>
          <td data-tool="W3Techs">—</td>
          <td data-tool="Similarweb">—</td></tr>
        <tr><th scope="row">Lists and exports</th>
          <td class="us" data-tool="Web Stack Atlas"><a href="/#access">Ask for access</a>: CSV and an <a href="/api/docs">API</a></td>
          <td data-tool="BuiltWith">CSV on every plan; API</td>
          <td data-tool="Wappalyzer">Lead lists, CRM enrichment, API</td>
          <td data-tool="W3Techs">No lists of sites</td>
          <td data-tool="Similarweb">Datasets, API, Salesforce</td></tr>
        <tr><th scope="row">Price</th>
          <td class="us" data-tool="Web Stack Atlas"><a href="https://github.com/supertext/WebStackAtlas-Supertext-Translation">Open source</a> (MIT); the data: <a href="/#access">ask for access</a></td>
          <td data-tool="BuiltWith">Basic $295, Pro $495, Team $950 a month</td>
          <td data-tool="Wappalyzer">Pro $250, Business $450, Enterprise from $850 a month</td>
          <td data-tool="W3Techs">Free</td>
          <td data-tool="Similarweb">On request</td></tr>
      </tbody>
    </table>
  </div>
  <p class="small">“—”: not described on the vendor’s pages we checked.</p>
</section>

<section class="band" aria-labelledby="diff-h">
  <div class="cols">
    <div>
      <h2 id="diff-h">Where Web Stack Atlas is different</h2>
      <p>It doesn’t try to know every technology on every website. It knows the systems that matter when a European company wants its website in more languages, and it looks at each site closely.</p>
    </div>
    <dl class="features">
      <div><dt>Built for Switzerland and Europe</dt><dd>Every Swiss and Liechtenstein domain we can find, and each European country’s best-ranked sites to the same depth, so a share in Lithuania means the same as one in Germany.</dd></div>
      <div><dt>Company and agency</dt><dd>The company from the Swiss commercial register, and the web agency credited on the site: who decides, and who would build it.</dd></div>
      <div><dt>Languages first</dt><dd>How many languages a site has, which ones, and which translation tool it uses already.</dd></div>
      <div><dt>Evidence you can check</dt><dd>Every finding comes with what gave it away: the file path, header, cookie or DNS record. The detection rules are <a href="https://github.com/supertext/WebStackAtlas-Supertext-Translation">open source</a>.</dd></div>
    </dl>
  </div>
</section>

<section class="band" aria-labelledby="other-h">
  <div class="cols">
    <div>
      <h2 id="other-h">Where the others are stronger</h2>
      <p>Pick one of them when you need what Web Stack Atlas doesn’t do.</p>
    </div>
    <dl class="features">
      <div><dt>The whole web</dt><dd>BuiltWith and Similarweb cover hundreds of millions of domains worldwide and thousands of technologies.</dd></div>
      <div><dt>Contacts and CRM</dt><dd>BuiltWith and Wappalyzer add names, e-mail addresses and phone numbers; Wappalyzer and Similarweb feed CRMs. Web Stack Atlas has no contact data.</dd></div>
      <div><dt>Tools for developers</dt><dd>Browser extensions and APIs. Web Stack Atlas has neither; it’s a website.</dd></div>
      <div><dt>History and market reports</dt><dd>BuiltWith reports technology use back to 2009; W3Techs publishes long-running statistics with a documented method, free for everyone.</dd></div>
    </dl>
  </div>
</section>

<section class="band cta" aria-labelledby="try-h">
  <h2 id="try-h">See for yourself</h2>
  <p>Check any website for free, or ask for access to the full atlas with sites, companies, agencies and lead scores.</p>
  <p class="cta-links"><a class="btn-mint" href="/#check">Check a website</a> <a class="btn-line" href="/#access">Request access</a></p>
</section>

<section class="band sources" aria-labelledby="src-h">
  <h2 id="src-h">Sources</h2>
  <ul>
    <li>BuiltWith: <a href="https://kb.builtwith.com/general-questions/plans-and-pricing-explained">Plans and pricing explained</a>, <a href="https://builtwith.com/lead-generation">Lead generation</a>, <a href="https://builtwith.com/all-features">All features</a>.</li>
    <li>Wappalyzer: <a href="https://wappalyzer.com/pricing">Pricing</a>, <a href="https://www.wappalyzer.com/faq/lists/">Lead lists FAQ</a>.</li>
    <li>W3Techs: <a href="https://w3techs.com/technologies">Technologies overview</a>, <a href="https://w3techs.com/faq">FAQ</a>, <a href="https://w3techs.com/technologies/history_overview/content_language">Content languages</a>.</li>
    <li>Similarweb: <a href="https://www.similarweb.com/corp/daas/datasets/technologies">Technologies dataset</a>.</li>
    <li>Web Stack Atlas: its own figures, December 2026.</li>
  </ul>
  <p class="small">All checked on 8 December 2026. Names are trademarks of their owners; Web Stack Atlas isn’t affiliated with any of them.</p>
</section>
</main>

<footer class="foot">
  <p>A Supertext service. Domains from <a href="https://tranco-list.eu/">Tranco</a> and <a href="https://commoncrawl.org/">Common Crawl</a>; Swiss companies from <a href="https://www.zefix.ch/">Zefix</a>.</p>
  <p><a href="https://www.supertext.com/">supertext.com</a> · <a href="/compare">Compared with BuiltWith and others</a> · <a href="/auth/login?next=/ui/web-stack-atlas">Sign in</a></p>
</footer>
</body>
</html>
`;

const CSS = String.raw`@font-face { font-family: Inter; font-style: normal; font-display: swap; font-weight: 100 900; src: url(/ui/web-stack-atlas/fonts/inter.woff2) format("woff2"); }
@font-face { font-family: "Lexend Exa"; font-style: normal; font-display: swap; font-weight: 100 900; src: url(/ui/web-stack-atlas/fonts/lexend-exa.woff2) format("woff2"); }
:root {
  /* Supertext: deep green and mint on warm white. The atlas sits on the deep green. */
  --bg: #F7F5F3; --ink: #171923; --heading: #003230; --ink-2: #3D4544; --muted: #505252; --line: #DFE1DF; --field: #FFFFFF;
  --night: #003230; --night-2: #0E4441; --night-line: #2A5552; --night-text: #C7DCD9; --night-faint: #8FB2AE;
  --mint: #78FFAF; --mint-hover: #5EF09A; --link-hover: #00756B; --bad: #B42318; --ok: #00756B;
  /* Sequential, light to strong on the deep green (validated against #003230). */
  --s0: #0E4441; --s1: #2F6F63; --s2: #3C8F7B; --s3: #52B092; --s4: #7DD0AE; --s5: #B6F0D1;
  --display: "Lexend Exa", Inter, system-ui, sans-serif;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #0B1615; --ink: #E8F0EF; --heading: #E8F0EF; --ink-2: #C5D3D1; --muted: #9FB3B0; --line: #24403D; --field: #11201F;
    --link-hover: #78FFAF; --bad: #F59A8F; --ok: #78FFAF; color-scheme: dark; }
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html { -webkit-text-size-adjust: 100%; scroll-behavior: smooth; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } * { transition: none !important; } }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.55 Inter, system-ui, -apple-system, "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
h1, h2 { margin: 0; font-family: var(--display); font-weight: 400; letter-spacing: -0.04em; color: var(--heading); }
h1 { font-size: clamp(34px, 5.4vw, 64px); line-height: 1.04; color: #FFFFFF; max-width: 14ch; }
h2 { font-size: clamp(24px, 3vw, 32px); line-height: 1.15; margin-bottom: 14px; }
p { margin: 0 0 12px; max-width: 62ch; }
a { color: var(--heading); text-underline-offset: 3px; }
a:hover { color: var(--link-hover); }
:focus-visible { outline: 2px solid var(--mint); outline-offset: 2px; }
.small { font-size: 14px; color: var(--muted); }

/* Top bar: on the deep green, part of the hero. */
.bar { display: flex; align-items: center; gap: 24px; padding: 18px clamp(16px, 4vw, 56px); background: var(--night); color: var(--night-text); }
.brand { display: flex; align-items: center; gap: 12px; color: #FFFFFF; text-decoration: none; font-family: var(--display); font-size: 15px; letter-spacing: -0.02em; }
.brand img { filter: brightness(0) invert(1); }
.brand span { padding-left: 12px; border-left: 1px solid var(--night-line); }
.bar nav { display: flex; gap: 20px; margin-left: auto; font-size: 14px; }
.bar nav a { color: var(--night-text); text-decoration: none; }
.bar nav a:hover { color: var(--mint); }
.signin { white-space: nowrap; color: var(--night); background: var(--mint); padding: 8px 16px; border-radius: 999px; text-decoration: none; font-weight: 600; font-size: 14px; }
.signin:hover { background: var(--mint-hover); color: var(--night); }
@media (max-width: 760px) { .bar nav { display: none; } .signin { margin-left: auto; } .bar { gap: 12px; } .brand span { font-size: 13px; white-space: nowrap; } }
@media (max-width: 380px) { .brand span { display: none; } }

/* Hero: the atlas itself. */
.hero { background: var(--night); color: var(--night-text); padding: clamp(24px, 5vw, 64px) clamp(16px, 4vw, 56px) clamp(32px, 5vw, 72px); display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: clamp(24px, 4vw, 64px); align-items: start; }
@media (max-width: 980px) { .hero { grid-template-columns: minmax(0, 1fr); } }
.lede { font-size: 18px; color: var(--night-text); margin-top: 20px; }
.figures { display: flex; flex-wrap: wrap; gap: 8px 28px; margin-top: 28px; max-width: none; }
.figures span { display: block; font-size: 13px; color: var(--night-faint); }
.figures b { display: block; font-family: var(--display); font-weight: 400; font-size: 30px; letter-spacing: -0.04em; color: #FFFFFF; }
.pick { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 16px; }
.pick button { font: inherit; font-size: 14px; color: var(--night-text); background: transparent; border: 1px solid var(--night-line); border-radius: 999px; padding: 6px 12px; cursor: pointer; }
.pick button:hover { border-color: var(--night-faint); color: #FFFFFF; }
.pick button[aria-checked="true"] { background: var(--mint); border-color: var(--mint); color: var(--night); font-weight: 600; }
.map-wrap { display: grid; grid-template-columns: minmax(0, 1fr) 220px; gap: 20px; align-items: start; }
@media (max-width: 640px) { .map-wrap { grid-template-columns: minmax(0, 1fr); } }
.map { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); gap: 4px; }
.map button { aspect-ratio: 1; min-width: 0; border: 0; border-radius: 6px; background: var(--s0); color: var(--night-text); font: inherit; padding: 4px 5px; text-align: left; display: flex; flex-direction: column; justify-content: space-between; cursor: pointer; }
.map button b { font-family: var(--display); font-weight: 400; font-size: clamp(11px, 1.3vw, 15px); text-transform: uppercase; letter-spacing: 0; }
.map button span { font-size: clamp(9px, 1vw, 12px); }
.map button.s1 { background: var(--s1); color: #FFFFFF; }
.map button.s2 { background: var(--s2); color: #FFFFFF; }
.map button.s3 { background: var(--s3); color: var(--night); }
.map button.s4 { background: var(--s4); color: var(--night); }
.map button.s5 { background: var(--s5); color: var(--night); }
.map button.on { outline: 2px solid #FFFFFF; outline-offset: 1px; }
.map .gap { aspect-ratio: 1; }
.detail { border-top: 1px solid var(--night-line); padding-top: 12px; min-height: 180px; }
.detail h3 { margin: 0 0 4px; font-family: var(--display); font-weight: 400; font-size: 20px; letter-spacing: -0.03em; color: #FFFFFF; }
.detail p { font-size: 14px; color: var(--night-faint); margin-bottom: 10px; }
.detail ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.detail li { font-size: 14px; color: var(--night-text); }
.detail li div { display: flex; justify-content: space-between; gap: 8px; }
.detail .track { height: 4px; background: var(--night-2); border-radius: 4px; margin-top: 4px; }
.detail .fill { height: 4px; background: var(--mint); border-radius: 4px; }
.detail-hint { color: var(--night-faint); }
.scale { display: flex; align-items: center; gap: 4px; margin: 14px 0 0; font-size: 12px; color: var(--night-faint); }
.scale i { display: inline-block; width: 22px; height: 8px; border-radius: 2px; }
.scale .c1 { background: var(--s1); } .scale .c2 { background: var(--s2); } .scale .c3 { background: var(--s3); } .scale .c4 { background: var(--s4); } .scale .c5 { background: var(--s5); }
.note { font-size: 13px; color: var(--night-faint); margin-top: 8px; }

/* Sections below: quiet, on warm white. */
.band { padding: clamp(40px, 6vw, 80px) clamp(16px, 4vw, 56px); border-top: 1px solid var(--line); }
.cols { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: clamp(24px, 4vw, 64px); }
@media (max-width: 860px) { .cols { grid-template-columns: minmax(0, 1fr); } }
label { display: block; font-size: 14px; font-weight: 600; color: var(--ink-2); margin: 14px 0 6px; }
label:first-child { margin-top: 0; }
.opt { font-weight: 400; color: var(--muted); }
input, textarea { width: 100%; font: inherit; color: var(--ink); background: var(--field); border: 1px solid var(--line); border-radius: 10px; padding: 11px 14px; }
input:focus, textarea:focus { border-color: var(--heading); outline: none; box-shadow: 0 0 0 3px rgba(120, 255, 175, .45); }
.row { display: flex; gap: 8px; }
button[type="submit"] { font: inherit; font-weight: 600; color: var(--night); background: var(--mint); border: 0; border-radius: 999px; padding: 11px 22px; cursor: pointer; white-space: nowrap; }
button[type="submit"]:hover { background: var(--mint-hover); }
button[type="submit"]:disabled { opacity: .6; cursor: progress; }
.ask button[type="submit"] { margin-top: 18px; }
.msg { margin: 10px 0 0; font-size: 14px; min-height: 1.5em; }
.msg.bad { color: var(--bad); }
.msg.ok { color: var(--ok); }
.trap { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }

.result { margin-top: 20px; border-top: 2px solid var(--heading); padding-top: 16px; }
.result h3 { margin: 0; font-family: var(--display); font-weight: 400; font-size: 22px; letter-spacing: -0.03em; color: var(--heading); overflow-wrap: anywhere; }
.result .when { font-size: 13px; color: var(--muted); margin: 4px 0 14px; }
.result dl { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); }
.result dl > div { display: grid; grid-template-columns: 180px minmax(0, 1fr); gap: 12px; padding: 10px 0; border-top: 1px solid var(--line); }
@media (max-width: 520px) { .result dl > div { grid-template-columns: minmax(0, 1fr); gap: 2px; } }
.result dt { font-size: 14px; color: var(--muted); }
.result dd { margin: 0; }
.result .plugin { display: inline-block; margin-left: 8px; font-size: 12px; font-weight: 600; color: var(--night); background: var(--mint); border-radius: 999px; padding: 1px 8px; }
.result .plugin.planned { background: transparent; color: var(--heading); border: 1px solid var(--heading); }
.result a.plugin { text-decoration: none; }
.result .example { max-width: none; display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin: 0 0 6px; font-size: 13px; color: var(--muted); }
.result .another { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--heading); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.result .another:hover { color: var(--link-hover); }
.result .again:disabled { opacity: .5; cursor: progress; }
.result a.plugin:hover { text-decoration: underline; text-underline-offset: 2px; }

.features { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 28px 40px; margin: 24px 0 0; }
.features div { border-top: 2px solid var(--heading); padding-top: 12px; }
.features dt { font-family: var(--display); font-size: 17px; letter-spacing: -0.03em; color: var(--heading); margin-bottom: 6px; }
.features dd { margin: 0; color: var(--ink-2); font-size: 15px; }

.foot { padding: 28px clamp(16px, 4vw, 56px) 40px; border-top: 1px solid var(--line); font-size: 14px; color: var(--muted); }
.foot p { max-width: none; }

/* /compare */
.bar nav a[aria-current="page"] { color: #FFFFFF; }
.compare-hero { grid-template-columns: minmax(0, 6fr) minmax(0, 5fr); }
@media (max-width: 980px) { .compare-hero { grid-template-columns: minmax(0, 1fr); } }
.compare-hero h1 { max-width: 16ch; }
.answers { border-top: 1px solid var(--night-line); padding-top: 14px; }
.answers-h { font-size: 20px; color: #FFFFFF; margin-bottom: 8px; }
.answers dl { margin: 0; }
.answers dl > div { padding: 12px 0; border-bottom: 1px solid var(--night-line); }
.answers dt { font-size: 15px; color: var(--night-text); }
.answers dd { margin: 2px 0 0; font-family: var(--display); font-size: 17px; letter-spacing: -0.03em; color: var(--mint); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.cmp-wrap { margin: 20px 0 12px; container-type: inline-size; }
.cmp { width: 100%; border-collapse: collapse; font-size: 14px; }
.cmp th, .cmp td { text-align: left; vertical-align: top; padding: 12px 14px; border-top: 1px solid var(--line); }
.cmp thead th { font-family: var(--display); font-weight: 400; font-size: 15px; letter-spacing: -0.02em; color: var(--heading); border-top: 0; padding-bottom: 10px; }
.cmp tbody th { font-weight: 600; color: var(--heading); width: 15%; }
.cmp td { color: var(--ink-2); }
.cmp .us { background: color-mix(in srgb, var(--mint) 22%, transparent); color: var(--ink); }
.cmp thead .us { border-radius: 10px 10px 0 0; }
@container (max-width: 820px) {
  .cmp, .cmp tbody, .cmp tr, .cmp th, .cmp td { display: block; width: 100%; }
  .cmp thead { display: none; }
  .cmp tr { padding: 14px 0 6px; border-top: 2px solid var(--heading); }
  .cmp tbody th { border: 0; padding: 0 0 6px; width: auto; font-family: var(--display); font-weight: 400; font-size: 17px; letter-spacing: -0.03em; }
  .cmp td { border: 0; padding: 6px 10px; display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 10px; }
  .cmp td::before { content: attr(data-tool); font-weight: 600; color: var(--heading); }
  .cmp td.us { border-radius: 8px; }
}
@media (max-width: 420px) { .cmp td { grid-template-columns: minmax(0, 1fr); gap: 0; } }
.cta-links { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 18px; }
/* The API documentation (/api/docs). */
.doc-hero { grid-template-columns: minmax(0, 1fr); }
.doc-hero h1 { max-width: none; }
.doc-hero .small, .doc-hero code { color: var(--night-text); }
.doc-hero a { color: var(--mint); }
.doc code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: .9em; overflow-wrap: anywhere; }
.doc pre { max-width: 100%; overflow-x: auto; margin: 0 0 16px; padding: 14px 16px; border-radius: 10px; background: var(--night); color: #E8F0EF; font-size: 13px; line-height: 1.5; }
.doc pre code { overflow-wrap: normal; white-space: pre; }
.doc h3 { margin: 36px 0 10px; font-size: 18px; color: var(--heading); }
.doc h3 code { font-size: 1em; }
.steps { margin: 0 0 16px; padding-left: 22px; max-width: 62ch; }
.steps li { margin-bottom: 6px; }
.fields { margin: 0 0 12px; max-width: 80ch; }
.fields div { display: grid; grid-template-columns: 210px minmax(0, 1fr); gap: 12px; padding: 8px 0; border-top: 1px solid var(--line); }
.fields dt { font-weight: 600; color: var(--heading); }
.fields dd { margin: 0; color: var(--ink-2); }
@media (max-width: 640px) { .fields div { grid-template-columns: minmax(0, 1fr); gap: 2px; } }
.errs tbody th { width: 22%; }
.signin-link { max-width: 560px; margin: 0 auto; }
.signin-link .doc-h { color: var(--heading); font-size: clamp(28px, 4vw, 40px); margin-bottom: 12px; }
.btn-mint, .btn-line { display: inline-block; font-weight: 600; border-radius: 999px; padding: 11px 22px; text-decoration: none; }
.btn-mint { background: var(--mint); color: var(--night); }
.btn-mint:hover { background: var(--mint-hover); color: var(--night); }
.btn-line { border: 1px solid var(--heading); color: var(--heading); }
.btn-line:hover { color: var(--link-hover); border-color: var(--link-hover); }
.sources ul { margin: 0 0 12px; padding-left: 20px; max-width: 80ch; }
.sources li { margin-bottom: 6px; }
`;

const JS = String.raw`'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v === null || v === undefined) continue;
      if (k === 'class') el.className = v; else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(typeof kid === 'string' || typeof kid === 'number' ? String(kid) : kid);
    return el;
  };
  const fmt = (n) => Number(n).toLocaleString('de-CH');
  const pct = (n) => (n > 0 && n < 1 ? '<1' : String(Math.round(n))) + ' %';
  const post = async (path, body) => {
    const res = await fetch('/public/api' + path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Web-Stack-Atlas-Public': '1' }, body: JSON.stringify(body) });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) throw new Error((data.error && data.error.message) || 'Something went wrong. Please try again.');
    return data;
  };

  // ---- The atlas ----
  const TILE = { is: [0, 0], no: [4, 0], se: [5, 0], fi: [6, 0], ee: [6, 1], ie: [1, 2], uk: [2, 2], dk: [4, 2], lv: [6, 2],
    nl: [3, 3], de: [4, 3], pl: [5, 3], lt: [6, 3], be: [2, 4], lu: [3, 4], cz: [4, 4], sk: [5, 4],
    fr: [2, 5], ch: [3, 5], li: [4, 5], at: [5, 5], hu: [6, 5], ro: [7, 5],
    pt: [0, 6], es: [1, 6], it: [4, 6], si: [5, 6], hr: [6, 6], bg: [7, 6], mt: [4, 7], gr: [7, 7], cy: [8, 7] };
  let stats = null;
  let system = null;
  let chosen = null;

  function figures() {
    const t = stats.totals;
    $('figures').replaceChildren(
      h('span', {}, h('b', {}, fmt(t.known)), 'known domains'),
      h('span', {}, h('b', {}, fmt(t.sitesFoundEver)), 'websites with a known system'),
      h('span', {}, h('b', {}, String(t.countries)), 'countries'),
    );
  }

  function picker() {
    const top = stats.systems.slice(0, 6);
    system = system || (top[0] && top[0].id);
    $('pick').replaceChildren(...top.map((s) => {
      const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(s.id === system) }, s.name + ' ' + pct(s.share));
      b.addEventListener('click', () => { system = s.id; picker(); map(); });
      return b;
    }));
  }

  function map() {
    const byTld = new Map(stats.countries.map((c) => [c.tld, c]));
    const values = stats.countries.map((c) => c.shares[system] || 0);
    const min = Math.min(...values), max = Math.max(...values);
    const step = (v) => (max === min ? 3 : 1 + Math.min(4, Math.floor(((v - min) / (max - min)) * 5)));
    const cells = [];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) {
      const tld = Object.keys(TILE).find((k) => TILE[k][0] === x && TILE[k][1] === y);
      const c = tld && byTld.get(tld);
      if (!c) { cells.push(h('div', { class: 'gap' })); continue; }
      const v = c.shares[system] || 0;
      const b = h('button', { type: 'button', class: 's' + step(v) + (chosen === tld ? ' on' : ''), 'aria-label': c.name + ': ' + pct(v) }, h('b', {}, tld), h('span', {}, pct(v)));
      b.addEventListener('click', () => { chosen = tld; map(); detail(); });
      b.addEventListener('mouseenter', () => detail(tld));
      b.addEventListener('focus', () => detail(tld));
      cells.push(b);
    }
    $('map').replaceChildren(...cells);
    const name = (stats.systems.find((s) => s.id === system) || {}).name || '';
    $('scale').replaceChildren(pct(min), ...[1, 2, 3, 4, 5].map((i) => h('i', { class: 'c' + i })), pct(max), ' of sites found run ' + name);
    detail();
  }

  function detail(hover) {
    const tld = hover || chosen;
    const c = tld && stats.countries.find((x) => x.tld === tld);
    if (!c) { $('detail').replaceChildren(h('p', { class: 'detail-hint' }, 'Choose a country to see its leading systems.')); return; }
    $('detail').replaceChildren(
      h('h3', {}, c.name),
      h('p', {}, fmt(c.found) + ' sites found · ' + pct(c.multilingual) + ' multilingual'),
      h('ol', {}, ...c.systems.map((s) => h('li', {}, h('div', {}, h('span', {}, s.name), h('span', {}, pct(s.share))),
        (() => { const t = h('div', { class: 'track' }); const f = h('div', { class: 'fill' }); f.style.width = Math.min(100, s.share) + '%'; t.append(f); return t; })()))),
    );
  }

  async function loadStats() {
    try {
      const res = await fetch('/public/api/stats', { credentials: 'same-origin' });
      if (!res.ok) throw new Error();
      stats = await res.json();
    } catch {
      $('note').textContent = 'The statistics aren’t available right now. Please try again later.';
      return;
    }
    if (!stats.countries.length) { $('note').textContent = 'No statistics yet.'; return; }
    figures();
    picker();
    map();
    $('note').textContent = 'Each country’s ' + fmt(stats.depth) + ' best-ranked domains (Tranco and Common Crawl); the CMS and site builders found on them. As of ' + new Date(stats.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) + '.';
  }

  // The plugin badge links to the integration's page (only ever on integrations.supertext.com).
  function badge(s) {
    if (s.plugin !== 'live' && s.plugin !== 'planned') return null;
    const text = s.plugin === 'live' ? 'Supertext plugin' : 'Plugin planned';
    const cls = s.plugin === 'live' ? 'plugin' : 'plugin planned';
    if (typeof s.link === 'string' && s.link.startsWith('https://integrations.supertext.com/')) {
      return h('a', { class: cls, href: s.link, target: '_blank', rel: 'noopener', 'aria-label': text + ' for ' + s.name + ' (integrations.supertext.com, opens in a new tab)' }, text);
    }
    return h('span', { class: cls }, text);
  }

  // ---- Check a website ----
  function showResult(r, example) {
    const when = new Date(r.scannedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    const rows = [];
    const blocked = r.systems.some((s) => s.id === 'cloudflare-bot-check');
    if (blocked) {
      rows.push(h('div', { class: 'blocked' }, h('dt', {}, 'Note'), h('dd', {}, 'Cloudflare’s bot check stopped our scanner on this site, so we couldn’t read the page itself. What’s below comes from DNS only; the CMS and languages may be missing.')));
    }
    if (!r.found && !blocked) {
      rows.push(h('div', {}, h('dt', {}, 'Systems'), h('dd', {}, 'We didn’t recognise a system on this site. It may be hand-built, behind a login, or not reachable from our scanner.')));
    }
    {
      const groups = new Map();
      for (const s of r.systems.filter((x) => x.id !== 'cloudflare-bot-check')) { if (!groups.has(s.categoryName)) groups.set(s.categoryName, []); groups.get(s.categoryName).push(s); }
      for (const [cat, list] of groups) {
        rows.push(h('div', {}, h('dt', {}, cat), h('dd', {}, ...list.map((s, i) => h('span', {}, i ? ', ' : '', s.name,
          badge(s))))));
      }
    }
    rows.push(h('div', {}, h('dt', {}, 'Languages'), h('dd', {}, r.languages.length ? r.languages.map((l) => l.toUpperCase()).join(', ') : 'One, or none we could tell')));
    const another = example ? h('button', { type: 'button', class: 'another' }, 'Show another') : null;
    if (another) another.addEventListener('click', loadExample);
    // Scan again: a fresh scan instead of the stored result (counts against the new scans per hour).
    const again = h('button', { type: 'button', class: 'another again' }, 'Scan again');
    again.addEventListener('click', () => runCheck(r.domain, true));
    $('result').replaceChildren(
      ...(example ? [h('p', { class: 'example' }, 'An example from our scans', another)] : []),
      h('h3', {}, r.domain),
      h('p', { class: 'when' }, example ? 'Scanned on ' + when + '. ' : (r.stored ? 'From our scan of ' : 'Scanned just now, ') + when + '. ', again),
      h('dl', {}, ...rows),
    );
    $('result').hidden = false;
  }

  // On load, one of the best ranked sites we scanned, at random, so the section isn't empty.
  let checked = false;
  async function loadExample() {
    try {
      const res = await fetch('/public/api/example', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.example && !checked) showResult(data.example, true);
    } catch { /* the section works without it */ }
  }

  async function runCheck(url, fresh) {
    const msg = $('check-msg');
    msg.className = 'msg';
    if (!url) { msg.className = 'msg bad'; msg.textContent = 'Enter a website address, such as example.ch.'; return; }
    $('check-go').disabled = true;
    for (const b of $('result').querySelectorAll('button.again')) b.disabled = true;
    msg.textContent = fresh ? 'Scanning ' + url + ' again… this takes up to half a minute.' : 'Looking it up… a new scan takes up to half a minute.';
    try {
      const r = await post('/scan', fresh ? { url, fresh: true } : { url });
      checked = true;
      msg.textContent = '';
      showResult(r);
    } catch (err) {
      msg.className = 'msg bad';
      msg.textContent = err.message;
    } finally {
      $('check-go').disabled = false;
      for (const b of $('result').querySelectorAll('button.again')) b.disabled = false;
    }
  }
  $('check-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runCheck($('check-url').value.trim(), false);
  });

  // ---- Sign up / sign in by e-mail ----
  $('signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('signup-msg');
    const email = $('signup-email').value.trim();
    msg.className = 'msg';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { msg.className = 'msg bad'; msg.textContent = 'Please enter your e-mail address.'; return; }
    $('signup-go').disabled = true;
    try {
      const res = await fetch('/auth/email/start', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Web-Stack-Atlas-Public': '1' }, body: JSON.stringify({ email, website: $('signup-website').value }) });
      let data = {};
      try { data = await res.json(); } catch {}
      if (!res.ok) throw new Error((data.error && data.error.message) || 'Something went wrong. Please try again.');
      msg.className = 'msg ok';
      msg.textContent = 'Check your inbox: we’ve sent you a link to sign in. It works once, for 15 minutes.';
    } catch (err) {
      msg.className = 'msg bad';
      msg.textContent = err.message;
    } finally {
      $('signup-go').disabled = false;
    }
  });

  // ---- Request access ----
  $('ask-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('ask-msg');
    const body = { name: $('ask-name').value, email: $('ask-email').value, company: $('ask-company').value, message: $('ask-message').value, website: $('ask-website').value };
    msg.className = 'msg';
    if (body.name.trim().length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email.trim())) { msg.className = 'msg bad'; msg.textContent = 'Please enter your name and e-mail address.'; return; }
    $('ask-go').disabled = true;
    try {
      await post('/access-request', body);
      $('ask-form').reset();
      msg.className = 'msg ok';
      msg.textContent = 'Thank you. We’ve received your request and will reply by e-mail.';
    } catch (err) {
      msg.className = 'msg bad';
      msg.textContent = err.message;
    } finally {
      $('ask-go').disabled = false;
    }
  });

  loadStats();
  loadExample();
})();
`;

export function landingRoutes(): Hono {
  const r = new Hono();
  const headers = (type: string) => ({
    'Content-Type': type,
    'Content-Security-Policy': CSP,
    'Referrer-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache',
  });
  r.get('/', (c) => c.body(HTML, 200, headers('text/html; charset=utf-8')));
  r.get('/compare', (c) => c.body(COMPARE_HTML, 200, headers('text/html; charset=utf-8')));
  r.get('/landing.js', (c) => c.body(JS, 200, headers('text/javascript; charset=utf-8')));
  r.get('/landing.css', (c) => c.body(CSS, 200, headers('text/css; charset=utf-8')));
  return r;
}
