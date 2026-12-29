import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Hono } from 'hono';
import { FAVICON_SVG, LOGO_SVG } from './logo.js';

// Inter and Lexend Exa (SIL Open Font License 1.1, @fontsource-variable), served from the
// service itself: the page loads nothing from other hosts, and the CSP stays same-origin.
const require = createRequire(import.meta.url);
const FONTS: Record<string, Buffer> = {
  'inter.woff2': readFileSync(require.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')),
  'lexend-exa.woff2': readFileSync(require.resolve('@fontsource-variable/lexend-exa/files/lexend-exa-latin-wght-normal.woff2')),
};

/**
 * Web Stack Atlas page: three static files under /ui/web-stack-atlas. No data and no secrets in
 * them; the person signs in with Supertext (/auth) and the page calls /ui/web-stack-atlas/api with
 * the session cookie and the X-Web-Stack-Atlas-UI header. Strict CSP: only same-origin
 * script, style and fetch; values from scanned websites are set with textContent.
 */

export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data: blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="same-origin">
<title>Web Stack Atlas</title>
<link rel="preload" href="/ui/web-stack-atlas/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/ui/web-stack-atlas/fonts/lexend-exa.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/ui/web-stack-atlas/app.css">
<link rel="icon" type="image/svg+xml" href="/ui/web-stack-atlas/favicon.svg">
<script src="/ui/web-stack-atlas/app.js" defer></script>
</head>
<body>
<header class="top">
  <div class="top-in">
    <a class="wordmark" href="/ui/web-stack-atlas"><img src="/ui/web-stack-atlas/logo.svg" alt="Supertext" width="122" height="22"></a>
    <span class="divider" aria-hidden="true"></span>
    <div class="title">
      <h1 id="page-h">Web Stack Atlas</h1>
      <p class="lede"><svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><rect width="14" height="14" rx="2" fill="#DA291C"/><path d="M5.6 2.8h2.8v2.8h2.8v2.8H8.4v2.8H5.6V8.4H2.8V5.6h2.8z" fill="#fff"/></svg>Websites in Switzerland and Europe running a tool Supertext integrates with.</p>
    </div>
    <nav id="tabs" class="tabs" aria-label="Web Stack Atlas" hidden>
      <a class="tab" href="#scans" data-view="scans">Scans</a>
      <a class="tab" href="#domains" data-view="domains">Domains</a>
      <a class="tab staff-only" href="#agencies" data-view="agencies">Agencies</a>
      <a class="tab staff-only" href="#reports" data-view="reports">Reports</a>
      <a class="tab staff-only" href="#activity" data-view="activity">Activity<span id="act-badge" class="badge" hidden></span></a>
      <a class="tab staff-only" href="#api" data-view="api">API</a>
      <a class="tab" href="#access" data-view="access" id="tab-access" hidden>Access</a>
      <button type="button" id="how-open" class="tab tab-btn">How it works</button>
    </nav>
    <div class="top-actions">
      <details class="usermenu" id="usermenu" hidden>
        <summary class="avatar" id="avatar" aria-label="Account"></summary><span id="avatar-dot" class="avatar-dot" aria-hidden="true" hidden></span>
        <div class="usermenu-pop">
          <nav class="menu-nav" aria-label="Web Stack Atlas (menu)">
            <a href="#scans" data-view="scans">Scans</a>
            <a href="#domains" data-view="domains">Domains</a>
            <a href="#agencies" data-view="agencies" class="staff-only">Agencies</a>
            <a href="#reports" data-view="reports" class="staff-only">Reports</a>
            <a href="#activity" data-view="activity" class="staff-only">Activity<span id="menu-act-badge" class="badge" hidden></span></a>
            <a href="#api" data-view="api" class="staff-only">API</a>
            <a href="#access" data-view="access" id="menu-access" hidden>Access</a>
            <button type="button" id="menu-how">How it works</button>
          </nav>
          <p class="um-name" id="who"></p>
          <p class="um-mail" id="who-mail"></p>
          <button type="button" id="menu-signout" class="um-item">Sign out</button>
        </div>
      </details>
    </div>
  </div>
</header>

<div id="offline" class="offline" role="status" hidden><div class="offline-in"><strong>Web Stack Atlas isn’t answering.</strong> <span id="offline-text"></span></div></div>

<section id="signin" class="gate" hidden>
  <div class="signin card">
    <h2>Sign in</h2>
    <p>Supertext staff: sign in with your Supertext account.</p>
    <a id="signin-link" class="btn btn-primary" href="/auth/login?next=/ui/web-stack-atlas">Sign in with Supertext</a>
    <p id="signin-error" class="error" role="alert"></p>
    <form id="signin-email" class="signin-email" hidden>
      <p>Everyone else: get a sign-in link by e-mail. A new address signs you up.</p>
      <label class="sr-only" for="signin-email-addr">E-mail address</label>
      <input id="signin-email-addr" class="field" type="email" autocomplete="email" maxlength="200" placeholder="you@example.com" required>
      <button type="submit" class="btn">Send sign-in link</button>
      <p id="signin-email-msg" class="hint" role="status"></p>
    </form>
  </div>
</section>

<main id="app" hidden>
  <nav class="jump staff-only" id="jump" aria-label="Sections of this page">
    <button type="button" data-jump="results-card">Results</button>
    <button type="button" data-jump="new-card" id="jump-new">New scan</button>
    <button type="button" data-jump="runs-card">Runs</button>
    <button type="button" data-jump="lists-card">Domain lists</button>
    <button type="button" data-jump="countries-card">Countries</button>
    <button type="button" data-jump="updates-card">List updates</button>
  </nav>
  <aside class="rail staff-only">
    <section class="card pad" aria-labelledby="lists-h" id="lists-card">
      <h2 id="lists-h">Domain lists</h2>
      <p class="sub-h">Every import adds to the list of all known domains; nothing drops out.</p>
      <div id="known" class="known"></div>
    </section>

    <section class="card pad" aria-labelledby="new-h" id="new-card">
      <h2 id="new-h">New scan</h2>
      <form id="scan-form">
        <div class="group">
          <label for="scan-list" class="lbl">List</label>
          <select id="scan-list" class="field" required></select>
          <div id="all-opts" class="all-opts" hidden>
            <label for="all-source" class="lbl">From</label>
            <select id="all-source" class="field">
              <option value="">Every source</option>
              <option value="tranco">Tranco</option>
              <option value="commoncrawl">Common Crawl</option>
              <option value="upload">Any upload</option>
            </select>
            <label class="choice"><input type="checkbox" id="all-unscanned" checked> Only domains not scanned yet</label>
            <label class="choice"><input type="checkbox" id="all-found"> <span>Only domains with a result<br><span class="hint">To scan them again, e.g. after new detections</span></span></label>
            <label class="choice"><input type="checkbox" id="all-nothing"> <span>Only domains scanned, nothing found<br><span class="hint">To look for a system added since, e.g. Kentico</span></span></label>
            <div class="pick-block"><span id="f-country-l" class="lbl">Countries</span>
              <details class="langpick" id="f-country">
                <summary class="field" aria-labelledby="f-country-l f-country-v"><span id="f-country-v" class="langpick-v">Every country</span></summary>
                <div class="langpick-pop" role="group" aria-labelledby="f-country-l">
                  <button type="button" class="link langpick-all">Every country</button>
                  <div class="langpick-list"></div>
                </div>
              </details></div>
            </div>
        </div>

        <fieldset class="group size">
          <legend class="lbl">Size</legend>
          <div class="segmented">
            <label><input type="radio" name="size" value="trial" checked><span>Batch</span></label>
            <label><input type="radio" name="size" value="full"><span>Everything</span></label>
          </div>
          <div class="trial-opts" id="trial-opts">
            <input id="trial-n" class="field" type="number" min="1" max="50000" value="200" aria-label="Number of domains">
            <select id="trial-pick" class="field" aria-label="Which domains">
              <option value="top">best ranked</option>
              <option value="country">best ranked, per country</option>
              <option value="random">random sample</option>
            </select>
          </div>
        </fieldset>

        <fieldset class="group">
          <legend class="lbl">Keep sites with</legend>
          <label class="choice strong"><input type="checkbox" id="only-all" checked> Any integration</label>
          <p class="hint">Microsoft 365, Google Workspace, Atlassian Cloud, Salesforce and the Adobe account record are on a large share of all domains: they're shown as context, and only make a result when you select them here.</p>
          <div id="only-tools" class="tools" hidden></div>
        </fieldset>

        <fieldset class="group">
          <legend class="lbl">Options</legend>
          <label class="choice"><input type="checkbox" id="opt-enrich" checked> Company data from Zefix</label>
          <label class="choice"><input type="checkbox" id="opt-sub" checked> Probe subdomains (pim., cms., api. and the ones Common Crawl saw)</label>
          <label class="choice"><input type="checkbox" id="opt-ct" checked> Akeneo Cloud certificates</label>
        </fieldset>

        <div class="group">
          <label for="scan-name" class="lbl">Name <span class="opt">(optional)</span></label>
          <input id="scan-name" class="field" maxlength="100" placeholder="e.g. Banks, November">
        </div>

        <button type="submit" class="btn btn-primary" id="scan-submit">Scan 200 domains</button>
        <p id="scan-msg" class="msg" role="status"></p>
      </form>
    </section>

    <section class="card pad" aria-labelledby="countries-h" id="countries-card">
      <h2 id="countries-h">Countries</h2>
      <p class="hint">The list updates keep the domains of the ticked countries: every .ch and .li domain; elsewhere all of Tranco's and the best ranked from Common Crawl. Company data from the commercial register only for Switzerland and Liechtenstein. A site's country is its domain ending: a German company on .com isn't covered.</p>
      <form id="countries-form">
        <div class="country-actions"><button type="button" class="link" id="countries-all">Tick all</button><button type="button" class="link" id="countries-none">Untick all but Switzerland</button></div>
        <div class="country-grid" id="country-grid" role="group" aria-labelledby="countries-h"></div>
        <label class="lbl" for="per-country">Common Crawl domains per country outside Switzerland</label>
        <input id="per-country" class="field num" type="number" min="0" max="1000000" step="1000" inputmode="numeric">
        <p class="hint">The best ranked ones. The database disk is shared with the CMS demos: 50,000 for each of 30 countries is 1.5 million domains.</p>
        <div class="country-save"><button class="btn btn-primary btn-sm" type="submit" id="countries-save">Save countries</button><span id="countries-msg" class="hint" role="status"></span></div>
      </form>
    </section>
    <section class="card pad" aria-labelledby="updates-h" id="updates-card">
      <h2 id="updates-h">List updates</h2>
      <ul id="lists" class="lists"></ul>
      <details class="upload" id="upload-box">
        <summary class="btn btn-ghost"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg> Upload a list</summary>
        <form id="upload-form">
          <label for="upload-name" class="lbl">Name</label>
          <input id="upload-name" class="field" required maxlength="100" placeholder="CRM export November">
          <label for="upload-file" class="lbl">File</label>
          <input id="upload-file" class="field file" type="file" accept=".txt,.csv,text/plain,text/csv" required>
          <p class="hint">One domain per line, a CSV or URLs. Domains of every supported country are kept (.ch, .li, .de, .fr, …, whatever is ticked under Countries), and they join the list of all known domains. A CSV with a header keeps its other columns (e.g. company, customer status) as tags; columns about people (names, e-mail, phone, address) are never stored.</p>
          <button type="submit" class="btn">Upload</button>
          <p id="upload-msg" class="msg" role="status"></p>
        </form>
      </details>
    </section>

    <section class="runs" aria-labelledby="jobs-h" id="runs-card">
    <div class="section-head">
      <h2 id="jobs-h">Runs</h2>
      <span id="jobs-count" class="muted"></span>
    </div>
    <p id="jobs-empty" class="empty card pad" hidden>No runs yet. Pick a list on the left and start a batch of a few hundred domains first. Every run adds to the scan.</p>
    <ol id="jobs" class="jobs"></ol>
    </section>
  </aside>

  <section class="main" aria-label="The scan">
    <section class="card pad site-check" aria-labelledby="sc-h">
      <h2 id="sc-h">Scan a website</h2>
      <form id="sc-form" class="acc-form">
        <label class="sr-only" for="sc-domain">Website address</label>
        <input id="sc-domain" class="field" type="text" inputmode="url" autocomplete="off" spellcheck="false" maxlength="300" placeholder="example.ch" required>
        <button type="submit" class="btn btn-primary">Scan</button>
      </form>
      <p id="sc-msg" class="hint" role="status"></p>
      <div id="sc-result"></div>
    </section>
    <article id="detail" class="detail" hidden>
      <section class="card pad-l detail-card">
        <div class="detail-head">
          <div class="detail-title">
            <span class="lbl accent">The scan</span>
            <h2 id="d-name">All results</h2>
            <p id="d-meta" class="meta"></p>
          </div>
          <div class="actions" id="d-actions"></div>
        </div>
        <dl class="figures" id="d-figures"></dl>
        <div class="tally-wrap">
          <div class="tally-head">
            <div>
              <h3>Integrations found</h3>
              <p class="hint">Select one to filter the table. Select a tool in the results to see what found it. <button type="button" id="how-open-2" class="link">How is each one detected?</button></p>
            </div>
            <label class="sort-by"><span>Show</span>
              <select id="d-plugin" class="field">
                <option value="">All integrations</option>
                <option value="live">Only where Supertext has a plugin</option>
                <option value="planned">Plugin available or planned</option>
              </select>
            </label>
          </div>
          <div id="d-cats" class="catchips" role="group" aria-label="Category"></div>
          <ul id="d-tally" class="tally"></ul>
        </div>
      </section>

      <section class="card results-card" id="results-card">
        <div class="results-head">
          <div class="results-title">
            <h3 id="d-results-h">Results</h3>
            <span id="d-total" class="chip"></span>
            <button type="button" id="d-clear" class="btn btn-ghost btn-sm" hidden>Show all</button>
          </div>
          <div class="actions">
            <label class="d-search" role="search"><span class="sr-only">Search domains</span>
              <input id="d-q" class="field" type="search" placeholder="Search domains" autocomplete="off" spellcheck="false" maxlength="100"></label>
<div class="sort-by"><span id="d-country-l">Country</span>
              <details class="langpick" id="d-country">
                <summary class="field" aria-labelledby="d-country-l d-country-v"><span id="d-country-v" class="langpick-v">Every country</span></summary>
                <div class="langpick-pop" role="group" aria-labelledby="d-country-l">
                  <button type="button" class="link langpick-all">Every country</button>
                  <div class="langpick-list"></div>
                </div>
              </details></div>
            <div class="sort-by"><span id="d-lang-l">Language</span>
              <details class="langpick" id="d-lang">
                <summary class="field" aria-labelledby="d-lang-l d-lang-v"><span id="d-lang-v" class="langpick-v">Every language</span></summary>
                <div class="langpick-pop" role="group" aria-labelledby="d-lang-l">
                  <button type="button" class="link langpick-all">Every language</button>
                  <div class="langpick-list"></div>
                </div>
              </details></div>
            <label class="sort-by"><span>Languages, at least</span>
              <input id="d-langs" class="field num" type="number" min="1" max="20" step="1" inputmode="numeric" placeholder="Any"></label>
            <label class="sort-by staff-only"><span>Lead score, at least</span>
              <input id="d-minscore" class="field num" type="number" min="0" max="100" step="5" inputmode="numeric" placeholder="Any"></label>
            <label class="sort-by"><span>Sort by</span>
              <select id="d-sort" class="field">
                <option value="lead" data-staff="1">Lead score (best first)</option>
                <option value="rank">Rank (most visited first)</option>
                <option value="size" data-staff="1">Company size (largest first)</option>
                <option value="capital" data-staff="1">Share capital (highest first)</option>
                <option value="founded" data-staff="1">Registered (newest first)</option>
                <option value="founded:asc" data-staff="1">Registered (oldest first)</option>
                <option value="tools">Number of integrations</option>
                <option value="languages">Most languages</option>
                <option value="hosts">Most subdomains (largest web presence)</option>
                <option value="company" data-staff="1">Company (A–Z)</option>
                <option value="domain">Domain (A–Z)</option>
              </select>
            </label>
            <button type="button" id="d-download" class="btn btn-dark staff-only"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg> Download CSV</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="results sites">
            <colgroup><col class="c-num"><col class="c-dom"><col class="c-lead"><col class="c-tools"><col class="c-co"><col class="c-lang"></colgroup>
            <thead><tr><th class="num">#</th><th>Domain</th><th>Lead</th><th>Integrations</th><th>Company</th><th>Languages</th></tr></thead>
            <tbody id="d-rows"></tbody>
          </table>
        </div>
        <div class="pager"><button type="button" id="d-prev" class="btn btn-sm">Previous</button><span id="d-page"></span><button type="button" id="d-next" class="btn btn-sm">Next</button></div>
      </section>
    </article>
  </section>
</main>

<main id="domains-view" hidden>
  <section class="card dom-card country-report" aria-labelledby="cr-h">
    <div class="dom-head">
      <div class="results-title"><h2 id="cr-h">By country</h2><span id="cr-total" class="chip"></span></div>
      <p class="hint">Known domains per country, how many are scanned, and what the scans found. Hit rate: sites found among the scanned domains. A country's name filters the list below.</p>
    </div>
    <div class="table-wrap">
      <table class="results countries" aria-describedby="cr-h">
        <thead><tr><th>Country</th><th class="n">Known</th><th class="n">Scanned</th><th class="n">Sites found</th><th class="n">Hit rate</th><th class="n">Multilingual</th><th class="n">Leads ≥ 60</th></tr></thead>
        <tbody id="cr-rows"></tbody>
        <tfoot id="cr-foot"></tfoot>
      </table>
    </div>
  </section>
  <section class="card dom-card" aria-labelledby="dom-h">
    <div class="dom-head">
      <div class="results-title"><h2 id="dom-h">Domains</h2><span id="dom-total" class="chip"></span></div>
      <p class="hint" id="dom-hint">Every domain from Tranco, Common Crawl and your uploads, with its latest scan result. A new scan replaces the result of each domain it covers.</p>
      <div class="dom-filters" role="search">
        <label class="dom-search"><span class="sr-only">Search</span>
          <input id="dom-q" class="field" type="search" placeholder="Search domain, company or tag" autocomplete="off" maxlength="100"></label>
        <label class="sort-by"><span>From</span>
          <select id="dom-source" class="field"><option value="">Every source</option></select></label>
        <label class="sort-by"><span>Status</span>
          <select id="dom-scanned" class="field">
            <option value="">Every domain</option>
            <option value="found">Integration found</option>
            <option value="nothing">Scanned, nothing found</option>
            <option value="yes">Scanned</option>
            <option value="no">Not scanned yet</option>
          </select></label>
        <label class="sort-by"><span>Integration</span>
          <select id="dom-tool" class="field"><option value="">Any</option></select></label>
<div class="sort-by"><span id="dom-country-l">Country</span>
              <details class="langpick" id="dom-country">
                <summary class="field" aria-labelledby="dom-country-l dom-country-v"><span id="dom-country-v" class="langpick-v">Every country</span></summary>
                <div class="langpick-pop" role="group" aria-labelledby="dom-country-l">
                  <button type="button" class="link langpick-all">Every country</button>
                  <div class="langpick-list"></div>
                </div>
              </details></div>
            <div class="sort-by"><span id="dom-lang-l">Language</span>
              <details class="langpick" id="dom-lang">
                <summary class="field" aria-labelledby="dom-lang-l dom-lang-v"><span id="dom-lang-v" class="langpick-v">Every language</span></summary>
                <div class="langpick-pop" role="group" aria-labelledby="dom-lang-l">
                  <button type="button" class="link langpick-all">Every language</button>
                  <div class="langpick-list"></div>
                </div>
              </details></div>
            <label class="sort-by"><span>Languages, at least</span>
              <input id="dom-langs" class="field num" type="number" min="1" max="20" step="1" inputmode="numeric" placeholder="Any"></label>
        <label class="sort-by"><span>Sort by</span>
          <select id="dom-sort" class="field">
            <option value="rank">Rank (most visited first)</option>
            <option value="lead" data-staff="1">Lead score (best first)</option>
            <option value="scanned">Last scanned (newest first)</option>
            <option value="hosts">Most subdomains</option>
            <option value="tools">Number of integrations</option>
            <option value="languages">Most languages</option>
            <option value="size" data-staff="1">Company size (largest first)</option>
            <option value="company" data-staff="1">Company (A–Z)</option>
            <option value="domain">Domain (A–Z)</option>
          </select></label>
        <button type="button" id="dom-download" class="btn btn-dark staff-only"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg> Download CSV</button>
      </div>
    </div>
    <div class="table-wrap">
      <table class="results domains" aria-describedby="dom-h">
        <colgroup><col class="c-dom"><col class="c-from"><col class="c-scan"><col class="c-tools"><col class="c-lang"><col class="c-co"><col class="c-tags"></colgroup>
        <thead><tr><th>Domain</th><th>From</th><th>Last scan</th><th>Integrations</th><th>Languages</th><th>Company</th><th>Tags</th></tr></thead>
        <tbody id="dom-rows"></tbody>
      </table>
    </div>
    <p id="dom-empty" class="dom-empty" hidden></p>
    <div class="pager"><button type="button" id="dom-prev" class="btn btn-sm">Previous</button><span id="dom-range"></span><button type="button" id="dom-next" class="btn btn-sm">Next</button></div>
  </section>
</main>

<main id="reports-view" hidden>
  <div class="rp-head">
    <div>
      <h1 class="rp-title">Reports</h1>
      <p class="hint" id="rp-scope-text">All countries. Pick a country on the map to see its numbers.</p>
    </div>
    <div class="rp-scope">
      <label class="sort-by"><span>Compare</span>
        <select id="rp-depth" class="field">
          <option value="">All sites found</option>
          <option value="1000">Each country's top 1,000</option>
          <option value="2000">Each country's top 2,000</option>
          <option value="5000">Each country's top 5,000</option>
          <option value="20000">Each country's top 20,000</option>
        </select></label>
      <span id="rp-scope" class="chip" hidden></span><button type="button" class="btn btn-sm" id="rp-all" hidden>Show all countries</button>
    </div>
  </div>
  <dl class="figures rp-figures" id="rp-figures"></dl>
  <div class="rp-grid">
    <section class="card pad rp-map-card" aria-labelledby="rp-map-h">
      <div class="rp-card-head">
        <h2 id="rp-map-h">Countries</h2>
        <div class="seg" role="radiogroup" aria-label="Colour the countries by" id="rp-metric">
          <button type="button" role="radio" data-metric="found" aria-checked="true">Sites found</button>
          <button type="button" role="radio" data-metric="rate" aria-checked="false">Hit rate</button>
          <button type="button" role="radio" data-metric="leads60" aria-checked="false">Leads ≥ 60</button>
          <button type="button" role="radio" data-metric="scannedShare" aria-checked="false">Scanned</button>
          <button type="button" role="radio" data-metric="avgLangs" aria-checked="false">Avg. languages</button>
        </div>
      </div>
      <div class="tilemap" id="rp-map" role="group" aria-label="Countries, roughly where they are on the map"></div>
      <div class="rp-legend" id="rp-legend" aria-hidden="true"></div>
    </section>
    <section class="card pad rp-wide" aria-labelledby="rp-cms-h">
      <div class="rp-card-head">
        <div><h2 id="rp-cms-h">CMS by country</h2>
          <p class="hint" id="rp-cms-hint">Share of each country's sites found that run the CMS. The strongest shade marks where a CMS is strongest.</p></div>
        <div class="seg" role="radiogroup" aria-label="Show" id="rp-cms-mode">
          <button type="button" role="radio" data-mode="share" aria-checked="true">Share</button>
          <button type="button" role="radio" data-mode="count" aria-checked="false">Sites</button>
        </div>
      </div>
      <div class="heat-wrap"><table class="heat" id="rp-heat"></table></div>
      <div class="rp-legend" id="rp-heat-legend" aria-hidden="true"></div>
    </section>
    <section class="card pad rp-wide" aria-labelledby="rp-lh-h">
      <div class="rp-card-head">
        <div><h2 id="rp-lh-h">Languages</h2>
          <p class="hint" id="rp-lh-hint">Share of each country's sites found in each language.</p></div>
        <div class="seg" role="radiogroup" aria-label="Languages per" id="rp-lh-mode">
          <button type="button" role="radio" data-mode="country" aria-checked="true">Per country</button>
          <button type="button" role="radio" data-mode="system" aria-checked="false">Per system</button>
        </div>
      </div>
      <div class="heat-wrap"><table class="heat" id="rp-lheat"></table></div>
      <div class="rp-legend" id="rp-lheat-legend" aria-hidden="true"></div>
    </section>
    <section class="card pad" aria-labelledby="rp-funnel-h">
      <h2 id="rp-funnel-h">From domain to lead</h2>
      <p class="hint">Each step as a share of the one before.</p>
      <div class="hbars funnel" id="rp-funnel"></div>
    </section>
    <section class="card pad" aria-labelledby="rp-tools-h">
      <div class="rp-card-head"><h2 id="rp-tools-h">Integrations</h2>
        <div class="seg" role="radiogroup" aria-label="Which integrations" id="rp-cat">
          <button type="button" role="radio" data-cat="main" aria-checked="true">CMS, shop, PIM</button>
          <button type="button" role="radio" data-cat="all" aria-checked="false">All</button>
        </div></div>
      <div class="hbars" id="rp-tools"></div>
    </section>
    <section class="card pad" aria-labelledby="rp-lead-h">
      <h2 id="rp-lead-h">Lead scores</h2>
      <p class="hint">Sites per score band. 60 and more are the strong leads.</p>
      <div class="cols" id="rp-leads"></div>
    </section>
    <section class="card pad" aria-labelledby="rp-comp-h">
      <h2 id="rp-comp-h">Competitors</h2>
      <p class="hint">Sites that translate with another tool (or WPML and Polylang, which Supertext plugs into).</p>
      <div class="hbars" id="rp-comp"></div>
    </section>
    <section class="card pad" aria-labelledby="rp-lang-h">
      <h2 id="rp-lang-h">Languages per site</h2>
      <div class="hbars" id="rp-langcount"></div>
      <h3 class="rp-sub">Most used</h3>
      <div class="hbars" id="rp-langs"></div>
    </section>
    <section class="card pad" aria-labelledby="rp-ag-h">
      <h2 id="rp-ag-h">Top agencies</h2>
      <p class="hint">Agencies credited on the most sites found. The Agencies tab has all of them.</p>
      <div class="hbars" id="rp-ag"></div>
    </section>
    <section class="card pad rp-wide" aria-labelledby="rp-days-h">
      <h2 id="rp-days-h">Scan activity</h2>
      <p class="hint">Sites found per day, by the day of their latest scan (last 60 days).</p>
      <div class="cols days" id="rp-days"></div>
    </section>
    <section class="card rp-wide" aria-labelledby="rp-table-h">
      <div class="rp-card-head pad-x"><h2 id="rp-table-h">All countries</h2><p class="hint">Click a column to sort.</p></div>
      <div class="table-wrap">
        <table class="results countries rp-table">
          <thead><tr id="rp-table-head"></tr></thead>
          <tbody id="rp-table"></tbody>
        </table>
      </div>
    </section>
  </div>
  <p class="hint rp-at" id="rp-at"></p>
  <div class="rp-tip" id="rp-tip" role="tooltip" hidden></div>
</main>

<main id="agencies-view" hidden>
  <section class="card dom-card" aria-labelledby="ag-h">
    <div class="dom-head">
      <div class="results-title"><h2 id="ag-h">Agencies</h2><span id="ag-total" class="chip"></span></div>
      <p class="hint">Web agencies credited on the sites found: in the footer (“Webdesign by …”), on the imprint, in an HTML comment or a designer meta tag. An agency often looks after many sites, so one partner can bring you all of them. Sites scanned before agencies were detected (14 November 2026) show theirs after their next scan.</p>
      <div class="dom-filters" role="search">
        <label class="dom-search"><span class="sr-only">Search agencies</span>
          <input id="ag-q" class="field" type="search" placeholder="Search agency name or domain" autocomplete="off" maxlength="100"></label>
        <label class="sort-by"><span>System</span>
          <select id="ag-tool" class="field"><option value="">Every system</option></select></label>
        <div class="sort-by"><span id="ag-country-l">Country</span>
              <details class="langpick" id="ag-country">
                <summary class="field" aria-labelledby="ag-country-l ag-country-v"><span id="ag-country-v" class="langpick-v">Every country</span></summary>
                <div class="langpick-pop" role="group" aria-labelledby="ag-country-l">
                  <button type="button" class="link langpick-all">Every country</button>
                  <div class="langpick-list"></div>
                </div>
              </details></div>
            
      </div>
    </div>
    <div class="table-wrap">
      <table class="results agencies" aria-describedby="ag-h">
        <thead><tr><th>Agency</th><th class="n">Sites</th><th class="n">Multilingual</th><th class="n">Best lead</th><th>Integrations on its sites</th><th>Best leads</th></tr></thead>
        <tbody id="ag-rows"></tbody>
      </table>
    </div>
    <p id="ag-empty" class="dom-empty" hidden></p>
    <div class="pager"><button type="button" id="ag-prev" class="btn btn-sm">Previous</button><span id="ag-range"></span><button type="button" id="ag-next" class="btn btn-sm">Next</button></div>
  </section>
</main>

<main id="activity-view" hidden>
  <aside class="rail">
    <section class="card pad" aria-labelledby="disk-h">
      <h2 id="disk-h">Database disk</h2>
      <p class="sub-h">The Postgres volume is shared with the CMS demos. Downloads and uploads stop at 85 % so it never fills up.</p>
      <div id="disk" class="disk"></div>
    </section>
  </aside>
  <section class="main">
    <section class="card act-card" aria-labelledby="act-h">
      <div class="act-head">
        <div>
          <h2 id="act-h">Activity</h2>
          <p class="sub-h">Downloads, scans, uploads, restarts and problems, newest first. Updates every few seconds.</p>
        </div>
        <div class="act-filters">
          <label class="sr-only" for="act-level">Show</label>
          <select id="act-level" class="field">
            <option value="">Everything</option>
            <option value="warn">Warnings and errors</option>
            <option value="error">Errors only</option>
          </select>
          <label class="sr-only" for="act-source">Tool</label>
          <select id="act-source" class="field">
            <option value="">Every tool</option>
            <option value="web-stack-atlas">Scans and lists</option>
            <option value="service">Service</option>
          </select>
        </div>
      </div>
      <p id="act-note" class="act-note" hidden></p>
      <ol id="act-list" class="act-list"></ol>
      <div class="pager"><button type="button" id="act-more" class="btn btn-sm" hidden>Show older</button></div>
    </section>
  </section>
</main>

<main id="api-view" hidden>
  <aside class="rail">
    <section class="card pad" aria-labelledby="api-about-h">
      <h2 id="api-about-h">The API</h2>
      <p class="sub-h">Look up a domain’s stored result, scan a domain now and list what Web Stack Atlas detects, from your own scripts and tools. SuperAdmins can also create keys that start and stop scans. Send the key in the <code>Authorization</code> header: <code>Bearer wsa_…</code>.</p>
      <p class="api-links"><a href="/api/docs" target="_blank" rel="noopener">API documentation</a> · <a href="/api/v1/openapi.json" target="_blank" rel="noopener">OpenAPI file</a></p>
      <p class="hint">A key can see what you can see here, and it stops working when it expires or is revoked. Keep it like a password: never in an address, a chat or a repository.</p>
    </section>
  </aside>
  <section class="main">
    <section class="card pad" aria-labelledby="keys-h">
      <h2 id="keys-h">Your API keys</h2>
      <p class="sub-h">Name a key after where it’s used, so you know which one to revoke later.</p>
      <form id="key-form" class="acc-form key-form">
        <label class="sr-only" for="key-name">Name of the key</label>
        <input id="key-name" class="field" type="text" autocomplete="off" spellcheck="false" maxlength="80" placeholder="Name, e.g. CRM sync" required>
        <label class="sr-only" for="key-days">Valid for</label>
        <select id="key-days" class="field key-days">
          <option value="30">30 days</option>
          <option value="90" selected>90 days</option>
          <option value="365">1 year</option>
        </select>
        <button type="submit" class="btn btn-primary">Create key</button>
      </form>
      <label class="choice key-run" id="key-run-wrap" hidden><input type="checkbox" id="key-run"> <span>Allow starting and stopping scans<br><span class="hint">SuperAdmins only. The key keeps this right until it expires or is revoked, so give it a short life.</span></span></label>
      <label class="choice key-run" id="key-unlimited-wrap" hidden><input type="checkbox" id="key-unlimited"> <span>No hourly limit<br><span class="hint">SuperAdmins only. For your own scripts: the key isn’t held to the calls and scans per hour. At most three websites are still scanned at a time.</span></span></label>
      <div id="key-new" class="key-new" hidden>
        <p><strong>Copy your new key now.</strong> It won’t be shown again.</p>
        <div class="key-copy"><code id="key-value"></code><button type="button" id="key-copy" class="btn btn-sm">Copy</button></div>
      </div>
      <p id="key-error" class="error" role="alert"></p>
      <ul id="key-list" class="lists"></ul>
    </section>
    <section class="card pad" id="keys-all-card" aria-labelledby="keys-all-h" hidden>
      <h2 id="keys-all-h">Everyone’s keys</h2>
      <p class="sub-h">As a SuperAdmin you can revoke anyone’s key, e.g. when someone leaves Supertext.</p>
      <ul id="key-all" class="lists"></ul>
    </section>
  </section>
</main>

<main id="access-view" hidden>
  <aside class="rail">
    <section class="card pad" aria-labelledby="acc-always-h">
      <h2 id="acc-always-h">Always allowed</h2>
      <p class="sub-h">Roles from the Person Service and addresses set on Railway.</p>
      <ul id="acc-settings" class="lists"></ul>
    </section>
  </aside>
  <section class="main">
    <section class="card pad" aria-labelledby="req-h">
      <h2 id="req-h">Requests</h2>
      <p class="sub-h">People who asked for access on the public page. Approve puts their address on the list below; reject removes the request. Requests are kept for 90 days.</p>
      <p id="req-mail" class="hint"></p>
      <p id="req-error" class="error" role="alert"></p>
      <ul id="req-list" class="lists"></ul>
    </section>
    <section class="card pad" aria-labelledby="mem-h">
      <h2 id="mem-h">Members</h2>
      <p class="sub-h">People who signed up with their e-mail address. They see the systems found on each site, not company data, agencies, lead scores or uploads, and can't download or use the API. Blocking ends their session at once.</p>
      <p id="mem-note" class="hint"></p>
      <p id="mem-error" class="error" role="alert"></p>
      <ul id="mem-list" class="lists"></ul>
    </section>
    <section class="card pad" aria-labelledby="acc-h">
      <h2 id="acc-h">Access</h2>
      <p class="sub-h">Who else can sign in with their Supertext account: an address, or a domain for everyone with an address there. They can look at everything and download it; starting scans, changing lists and this list need the SuperAdmin role. Removing an entry signs them out at once.</p>
      <p id="acc-note" class="hint" hidden>Supertext sign-in isn’t set up here, so the list has no effect until it is.</p>
      <form id="acc-form" class="acc-form">
        <label class="sr-only" for="acc-entry">Address or domain</label>
        <input id="acc-entry" class="field" type="text" inputmode="email" autocomplete="off" spellcheck="false" maxlength="200" placeholder="ada@supertext.com or @supertext.com">
        <button type="submit" class="btn btn-primary">Add</button>
      </form>
      <p id="acc-error" class="error" role="alert"></p>
      <ul id="acc-list" class="lists"></ul>
    </section>
  </section>
</main>

<dialog id="how" aria-labelledby="how-h">
  <div class="how-head">
    <h2 id="how-h">How detection works</h2>
    <button type="button" id="how-close" class="btn btn-ghost" aria-label="Close">Close</button>
  </div>
  <div class="how-body">
    <p>Each domain is looked at from the outside, the way a visitor or a mail server sees it. Nothing is logged into and no form is sent.</p>
    <ul class="how-steps">
      <li><strong>DNS records.</strong> The domain’s SPF record and the verification records a company adds when it sets up an account with a vendor (<code>MS=…</code>, <code>anthropic-domain-verification-…</code>, <code>notion-domain-verification=…</code>), the DKIM keys that Mailchimp, Mandrill and HubSpot set up for sending, and where <code>www.</code>, <code>support.</code>, <code>help.</code>, <code>docs.</code> and similar names point (CNAME).</li>
      <li><strong>The homepage.</strong> Its generator tag, typical file paths in the HTML, links to a tool’s own hosts (a <code>sharepoint.com</code> tenant, a <code>notion.site</code> page), response headers (including the services it allows embedding) and the names of the cookies it sets.</li>
      <li><strong>Subdomains.</strong> <code>pim.</code>, <code>cms.</code>, <code>api.</code>, <code>docs.</code>, <code>help.</code>, <code>jira.</code>, <code>confluence.</code>, <code>wiki.</code>, <code>n8n.</code> and a few more are opened when they exist: headless CMS, PIM systems and documentation tools live there. Skipped for domains where every name exists (wildcard DNS).</li>
      <li><strong>Certificate logs.</strong> Akeneo Cloud instances are named after the customer; their names are public.</li>
      <li><strong>The company.</strong> The CHE number from the homepage or the imprint, looked up in the commercial register (Zefix). Without one, the company name the imprint gives (“Muster Informatik AG, 8001 Zürich”) is looked up, and used when exactly one registered company has that name (the town decides between namesakes). Failing that, the register is searched for the domain’s name and a single, clear match is used: shown as <em>name match</em>, check those.</li>
    </ul>
    <h3>How sure is it?</h3>
    <p>A generator tag, a header, a DKIM key or a CNAME is definite. A single file path in the HTML is strong. An SPF entry can be left over from earlier use, and a certificate name can belong to the parent group. Tap or click a tool in the results to see what exactly was found, e.g. “support.acme.ch points to acme.zendesk.com (DNS CNAME)” or “The subdomain cms.acme.ch exists and its page https://cms.acme.ch/admin shows &lt;title&gt;Strapi Admin&lt;/title&gt;”. The CSV has the same sentences in <code>details</code>, and short labels in <code>evidence</code>.</p>
    <p>Microsoft 365, Google Workspace, Atlassian Cloud and Salesforce are on a large share of all domains. They’re shown as context and only make a site a result when you select them under <em>Keep sites with</em>. The Adobe record (InDesign, Illustrator) is context too, and so are front-end frameworks (React, Vue.js, Angular, Svelte, …, from markers in the page the server sends) and web servers (nginx, Apache, IIS, LiteSpeed, Caddy, …, from the <code>Server</code> header; behind a CDN like Cloudflare the header names the CDN, so no server is shown). Desktop tools (Trados, MultiTerm, CorelDRAW), terminology servers, most AI models and internal systems leave no trace on a website and aren’t scanned.</p>
    <h3>Per integration</h3>
    <label for="how-filter" class="sr-only">Find an integration</label>
    <input id="how-filter" class="field" type="search" placeholder="Find an integration" autocomplete="off">
    <div id="how-tools" class="how-tools"></div>
  </div>
</dialog>
</body>
</html>`;

const CSS = `@font-face { font-family: Inter; font-style: normal; font-display: swap; font-weight: 100 900; src: url(/ui/web-stack-atlas/fonts/inter.woff2) format("woff2"); }
@font-face { font-family: "Lexend Exa"; font-style: normal; font-display: swap; font-weight: 100 900; src: url(/ui/web-stack-atlas/fonts/lexend-exa.woff2) format("woff2"); }
:root {
  /* Supertext: deep green and mint on warm white, Lexend Exa for headings and figures. */
  --bg: #F7F5F3; --card: #FFFFFF; --line: #DFE1DF; --line-soft: #ECEBE7; --field: #DFE1DF;
  --ink: #171923; --heading: #003230; --ink-2: #3D4544; --muted: #505252; --faint: #8C8F8F;
  --chip: #F2F0EC; --tile: #F9F8F6; --hover: #F9F8F6;
  --night: #003230; --night-2: #0E4441; --night-line: #2A5552; --night-text: #A7C4C0; --night-faint: #4E7D79;
  --mint: #78FFAF; --mint-hover: #5EF09A; --mint-soft: #D9FCE7; --link-hover: #00756B;
  /* Lines, selection, checkboxes and the leading bars: deep green (mint in dark mode). */
  --accent: #003230; --accent-ink: #FFFFFF; --accent-ring: rgba(120, 255, 175, .5);
  --ok: #003230; --ok-bg: #D9FCE7; --warn: #9A4A06; --warn-dot: #D97706; --warn-bg: #FDF1E3; --bad: #B42318; --bad-bg: #FDECEA;
  --bar: #7FA3A0; --shadow: none;
  --display: "Lexend Exa", Inter, system-ui, sans-serif;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #0B1615; --card: #11201F; --line: #24403D; --line-soft: #1B302E; --field: #2E4A47;
    --ink: #E8F0EF; --heading: #E8F0EF; --ink-2: #C5D3D1; --muted: #9FB3B0; --faint: #7E9592;
    --chip: #1B302E; --tile: #152625; --hover: #172A28;
    --night: #003230; --night-2: #0E4441; --night-line: #2A5552;
    --mint-soft: #123B2B; --link-hover: #78FFAF;
    --accent: #78FFAF; --accent-ink: #003230; --accent-ring: rgba(120, 255, 175, .25);
    --ok: #78FFAF; --ok-bg: #123B2B; --warn: #F0A33A; --warn-dot: #F0A33A; --warn-bg: #33250F; --bad: #F59A8F; --bad-bg: #3A1A17;
    --bar: #4E7D79; color-scheme: dark; }
}
* { box-sizing: border-box; }
/* Elements with display rules below must still hide with the hidden attribute. */
[hidden] { display: none !important; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 Inter, system-ui, -apple-system, "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
h1, h2, h3 { margin: 0; font-family: var(--display); font-weight: 400; letter-spacing: -0.04em; color: var(--heading); }
h1 { font-size: 44px; line-height: 1.1; }
h2 { font-size: 19px; line-height: 1.25; }
h3 { font-size: 19px; }
p { margin: 0; }
button, input, select { font: inherit; color: inherit; }
a { color: var(--heading); }
a:hover { color: var(--link-hover); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: .88em; background: var(--chip); padding: 1px 5px; border-radius: 5px; overflow-wrap: anywhere; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* Building blocks */
.card { background: var(--card); border: 1px solid var(--line); border-radius: 20px; box-shadow: var(--shadow); }
.pad { padding: 24px; }
.pad-l { padding: 28px; }
.lbl { font-size: 11.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.lbl.accent { color: var(--link-hover); }
.muted, .sub-h { color: var(--muted); font-size: 13px; }
.hint { color: var(--muted); font-size: 12.5px; line-height: 1.5; }
.msg { font-size: 13px; min-height: 1.5em; }
.error { color: var(--bad); font-size: 13px; min-height: 1.5em; }
.chip { display: inline-flex; align-items: center; min-height: 26px; padding: 0 11px; border-radius: 999px; background: var(--chip); color: var(--heading); font-size: 12.5px; font-weight: 500; white-space: nowrap; border: 0; }
.chip:empty { display: none; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 40px; padding: 0 18px; border-radius: 999px; border: 1px solid var(--heading); background: transparent; color: var(--heading); font-weight: 500; font-size: 14px; cursor: pointer; text-decoration: none; white-space: nowrap; }
.btn:hover { background: var(--heading); color: var(--bg); }
.btn:disabled, .btn:disabled:hover { color: var(--faint); border-color: var(--line); background: transparent; cursor: default; }
.btn-sm { min-height: 34px; padding: 0 14px; font-size: 13px; }
.btn-ghost { border-color: transparent; background: transparent; color: var(--muted); }
.btn-ghost:hover { border-color: transparent; background: var(--chip); color: var(--heading); }
.btn-danger, .btn-danger:hover { color: var(--bad); }
/* Mint: the main action of a section (start a run, download). */
.btn-primary, .btn-dark { background: var(--mint); border-color: var(--mint); color: #003230; font-weight: 600; }
.btn-primary:hover, .btn-dark:hover { background: var(--mint-hover); border-color: var(--mint-hover); color: #003230; }
.btn-primary { min-height: 52px; width: 100%; font-size: 15px; }
.btn-dark { min-height: 44px; }
.btn-primary:disabled, .btn-primary:disabled:hover { background: var(--chip); border-color: var(--chip); color: var(--faint); }
/* On the deep-green header. */
.btn-night { background: var(--mint); border-color: var(--mint); color: #003230; }
.btn-night:hover { background: var(--mint-hover); border-color: var(--mint-hover); color: #003230; }
.btn-night-quiet { background: transparent; color: #F7F5F3; border-color: #F7F5F3; }
.btn-night-quiet:hover { background: #F7F5F3; color: #003230; border-color: #F7F5F3; }
button.link { all: unset; cursor: pointer; color: var(--ink); text-decoration: underline; text-decoration-color: var(--field); text-underline-offset: 3px; font-size: inherit; }
button.link:hover { text-decoration-color: var(--ink); }
button.link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.field { width: 100%; min-height: 44px; padding: 0 14px; border: 1px solid var(--field); border-radius: 12px; background: var(--card); font-weight: 500; font-size: 14px; color: var(--ink); }
.field.file { padding: 9px 12px; }
select.field { padding-right: 32px; }
.sort-by select.field, .act-filters select.field { border-radius: 999px; }
input[type=checkbox], input[type=radio] { accent-color: var(--accent); width: 18px; height: 18px; margin: 0; flex: 0 0 auto; }
/* One column that may shrink: an auto column grows to its widest content (a long option such as
   "All known domains (2'310'069)" or "best ranked, per country"), which pushed the fields out of the card. */
form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
form > *, .group { min-width: 0; }
select.field { min-width: 0; max-width: 100%; text-overflow: ellipsis; }
fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
legend { padding: 0; margin-bottom: 8px; }
.choice { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; line-height: 1.4; }
.choice input { margin-top: 1px; }
.choice.strong { font-weight: 500; }
.opt, .count { color: var(--muted); font-weight: 500; text-transform: none; letter-spacing: 0; }

/* Header: a floating deep-green bar, as on supertext.com */
.top { max-width: 1440px; margin: 0 auto; padding: 0 32px; }
.top-in { background: var(--night); color: #FFFFFF; border-radius: 0 0 20px 20px; padding: 18px 28px; display: flex; flex-wrap: wrap; align-items: center; gap: 16px 28px; }
.wordmark { display: inline-flex; align-items: center; line-height: 0; text-decoration: none; }
.wordmark img { display: block; width: 122px; height: 22px; }
.wordmark:hover { color: #78FFAF; }
.divider { width: 1px; height: 32px; background: var(--night-line); }
.title { display: flex; flex-direction: column; gap: 3px; flex: 1 1 320px; min-width: 0; }
.title h1 { font-size: 22px; line-height: 1.1; color: #FFFFFF; }
.title .lede { font-size: 13px; color: var(--night-text); display: flex; align-items: center; gap: 7px; }
.title .lede svg { flex: 0 0 auto; }
.top-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.tab-btn { all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; min-height: 36px; color: #FFFFFF; font-size: 15px; }
.tab-btn:hover { color: #78FFAF; }
.tab-btn:focus-visible { outline: 2px solid #78FFAF; outline-offset: 4px; border-radius: 4px; }
/* The account button: initials in a mint circle (as on supertext.com), a small menu below. */
.usermenu { position: relative; }
.usermenu > summary { list-style: none; }
.usermenu > summary::-webkit-details-marker { display: none; }
.avatar { width: 40px; height: 40px; border-radius: 50%; background: #78FFAF; color: #003230; display: grid; place-items: center; font-weight: 600; font-size: 14px; letter-spacing: .02em; cursor: pointer; user-select: none; }
.avatar:hover { background: var(--mint-hover); }
.avatar:focus-visible { outline: 2px solid #FFFFFF; outline-offset: 3px; }
.usermenu-pop { position: absolute; right: 0; top: calc(100% + 10px); z-index: 30; min-width: 240px; width: max-content; max-width: min(360px, calc(100vw - 32px)); padding: 14px; border-radius: 16px; background: var(--card); color: var(--ink); border: 1px solid var(--line); box-shadow: 0 12px 32px rgba(0, 50, 48, .18); }
/* Phones: the tabs live in this menu. */
.menu-nav { display: none; }
/* Phones: the page is one long column; this row jumps to its sections. */
.jump { display: none; }
.avatar-dot { display: none; }
.um-name { margin: 0; font-weight: 600; color: var(--heading); overflow-wrap: break-word; }
.um-name.is-mail { font-weight: 500; font-size: 14px; }
.um-mail { margin: 2px 0 12px; font-size: 13px; color: var(--muted); overflow-wrap: anywhere; }
.um-mail:empty { display: none; }
.um-item { all: unset; box-sizing: border-box; cursor: pointer; display: block; width: calc(100% + 16px); padding: 10px 8px; margin: 4px -8px 0; border-radius: 10px; font-size: 14px; font-weight: 500; color: var(--heading); }
.um-item:hover, .um-item:focus-visible { background: var(--tile); }

/* Sign-in */
.gate { display: grid; place-items: start center; padding: 72px 16px; }
.gate form, .gate .signin { width: min(440px, 100%); display: grid; gap: 10px; padding: 28px; }
.gate .signin h2 { font-size: 22px; }

/* Layout */
main { max-width: 1440px; margin: 0 auto; padding: 28px 32px 72px; display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
.rail { flex: 1 1 300px; max-width: 340px; min-width: 0; display: flex; flex-direction: column; gap: 20px; }
.main { flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 24px; }
.section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: -12px; }

/* Domain lists */
.sub-h { margin: 4px 0 18px; }
.known { padding: 18px; border-radius: 16px; background: var(--night); color: #FFFFFF; display: flex; flex-direction: column; gap: 6px; }
.known .lbl { color: var(--night-text); }
.known .big { font-family: var(--display); font-size: 34px; font-weight: 400; letter-spacing: -0.05em; line-height: 1.1; }
.known .split { display: flex; height: 6px; border-radius: 999px; overflow: hidden; margin-top: 8px; background: var(--night-2); }
.known .split span { display: block; height: 100%; }
.known .legend { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 12px; font-size: 12px; color: var(--night-text); }
.known .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 6px; vertical-align: 0; }
.known .foot { font-size: 12px; color: var(--night-text); }
.known .browse { color: #78FFAF; }
.known .browse:hover { color: #FFFFFF; }
.lists { list-style: none; margin: 4px 0 0; padding: 0; }
.lists li { display: flex; align-items: center; gap: 12px; padding: 14px 0; border-bottom: 1px solid var(--line-soft); }
.lists .body { flex: 1 1 auto; min-width: 0; }
.lists .name { font-weight: 600; font-size: 14px; color: var(--heading); display: flex; align-items: center; gap: 8px; }
.lists .sub { display: block; font-size: 12.5px; color: var(--muted); margin-top: 2px; line-height: 1.45; }
.lists .dot { width: 7px; height: 7px; border-radius: 50%; background: #1FC46A; }
.lists .dot.bad { background: var(--bad); }
.lists .prog { height: 4px; border-radius: 999px; background: var(--line-soft); margin-top: 8px; overflow: hidden; }
.lists .prog span { display: block; height: 100%; width: 35%; background: var(--accent); border-radius: 999px; }
.lists .prog.known-size span { transition: width .6s ease; }
@media (prefers-reduced-motion: no-preference) {
  .lists .prog span { animation: slide 1.6s ease-in-out infinite; }
  .lists .prog.known-size span { animation: none; }
  @keyframes slide { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }
}
.upload { margin-top: 8px; }
.upload summary { list-style: none; justify-content: flex-start; padding: 0 8px; margin-left: -8px; }
.upload summary::-webkit-details-marker { display: none; }
.upload form { margin-top: 10px; }

/* New scan */
#scan-form { gap: 18px; margin-top: 18px; }
.group { display: flex; flex-direction: column; gap: 8px; }
.all-opts { display: grid; gap: 8px; margin-top: 4px; padding-left: 12px; border-left: 2px solid var(--line); }
.segmented { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; padding: 4px; background: var(--chip); border-radius: 999px; }
.segmented label { position: relative; display: flex; }
.segmented input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.segmented span:first-of-type { flex: 1; display: flex; align-items: center; justify-content: center; text-align: center; gap: 4px; min-height: 40px; padding: 4px 8px; border-radius: 999px; font-size: 14px; font-weight: 500; color: var(--muted); cursor: pointer; line-height: 1.2; }
.segmented .count { font-size: 12px; }
.segmented input:checked + span { background: var(--accent); color: var(--accent-ink); font-weight: 600; }
.segmented input:checked + span .count { color: inherit; opacity: .75; }
.segmented input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: 1px; }
.trial-opts { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 8px; }
.tools { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; margin: 4px 0 0; }
.tools .cat { grid-column: 1 / -1; color: var(--muted); font-size: 11.5px; letter-spacing: .06em; text-transform: uppercase; margin-top: 8px; font-weight: 600; }
.tools .choice { font-size: 13px; }

/* Scans */
.empty { color: var(--muted); }
.runs { display: flex; flex-direction: column; gap: 12px; }
.runs .section-head { margin-bottom: 0; padding: 0 4px; }
.jobs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.jobs button.job { all: unset; box-sizing: border-box; width: 100%; height: 100%; cursor: pointer; display: flex; flex-direction: column; gap: 12px; padding: 18px;
  background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 16px 18px; gap: 10px; }
.jobs button.job:hover { border-color: var(--accent); }
.jobs button.job:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.jobs li.on button.job { border: 1.5px solid var(--accent); box-shadow: 0 0 0 4px var(--accent-ring); }
.job .jtop { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.job .jfoot { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--muted); }
.job .jname { font-weight: 600; font-size: 14px; line-height: 1.3; overflow-wrap: anywhere; color: var(--heading); }
.job .jname .src { color: var(--muted); font-weight: 500; }
.job .jtime { margin-top: -6px; font-size: 12.5px; line-height: 1.4; color: var(--muted); }
.job .jcount { display: flex; align-items: baseline; gap: 6px; font-size: 12.5px; color: var(--muted); }
.job .jcount strong { font-family: var(--display); font-size: 24px; font-weight: 400; letter-spacing: -0.05em; line-height: 1; color: var(--heading); }
.bar { height: 4px; border-radius: 999px; background: var(--line-soft); overflow: hidden; }
.bar > span { display: block; height: 100%; background: var(--faint); border-radius: 999px; }
.bar.running > span { background: var(--warn-dot); }
.bar.done { background: var(--line-soft); }
.bar.done > span { background: var(--accent); }
.pill { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 600; padding: 3px 9px; flex: 0 0 auto; border-radius: 999px; background: var(--chip); color: var(--ink-2); white-space: nowrap; }
.pill::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.pill.done { background: var(--ok-bg); color: var(--ok); }
/* Done: a check instead of the dot. */
.pill.done::before { width: 10px; height: 10px; border-radius: 0; background: none; border: solid currentColor; border-width: 0 1.6px 1.6px 0; width: 4px; height: 7px; transform: rotate(45deg) translate(-1px, -1px); }
.pill.running, .pill.enriching { background: var(--warn-bg); color: var(--warn); }
.pill.failed { background: var(--bad-bg); color: var(--bad); }
@media (prefers-reduced-motion: no-preference) {
  .pill.running::before, .pill.enriching::before { animation: pulse 1.4s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: .3; } }
  .bar > span { transition: width .6s ease; }
}

/* Scan detail */
.detail { display: flex; flex-direction: column; gap: 24px; scroll-margin-top: 16px; }
.detail-card { display: flex; flex-direction: column; gap: 28px; }
.detail-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; }
.detail-title { display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1 1 320px; max-width: 100%; }
.detail-head h2 { font-size: 30px; line-height: 1.15; overflow-wrap: anywhere; }
.detail-card { padding: 32px; gap: 30px; }
.meta { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; min-width: 0; }
/* A long run name wraps inside its chip instead of running past the card. */
.meta .chip { white-space: normal; max-width: 100%; padding: 4px 11px; line-height: 1.4; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin: 0; }
.figures > div { padding: 20px; border-radius: 16px; background: var(--tile); border: 1px solid var(--line-soft); min-width: 0; }
.figures > div.lead { background: var(--night); border-color: var(--night); color: #FFFFFF; display: flex; align-items: center; gap: 16px; }
.figures .ring { flex: 0 0 auto; }
.figures dt { font-size: 12px; color: var(--muted); font-weight: 500; }
.figures .lead dt, .figures .lead small { color: var(--night-text); }
.figures dd { margin: 4px 0 0; font-family: var(--display); font-size: 34px; font-weight: 400; letter-spacing: -0.05em; line-height: 1.15; color: var(--heading); }
.figures .lead dd { color: #FFFFFF; }
.figures .lead dd small { color: #78FFAF; }
.figures .lead dd { margin-top: 0; }
.figures dd small { font-family: Inter, system-ui, sans-serif; font-size: 15px; color: var(--muted); font-weight: 500; letter-spacing: 0; }
.figures .lead dd small { display: block; font-size: 12px; margin-top: 2px; color: #78FFAF; }
.figures dd.ok { color: var(--heading); }
.figures dd.bad { color: var(--bad); }
.tally-wrap { display: flex; flex-direction: column; gap: 14px; }
.tally-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; }
.tally-head .hint { margin-top: 4px; font-size: 13px; }
.tally-head > div { flex: 1 1 360px; min-width: 0; }
.sort-by { display: inline-flex; align-items: center; gap: 10px; font-size: 13px; color: var(--muted); white-space: nowrap; min-width: 0; max-width: 100%; }
.sort-by .field { width: auto; min-width: 220px; max-width: 100%; text-overflow: ellipsis; }
.tally { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); column-gap: 28px; row-gap: 2px; }
.tally li.hint { grid-column: 1 / -1; }
.tally li.more { display: none; }
.tally button { all: unset; box-sizing: border-box; cursor: pointer; width: calc(100% + 20px); margin: 0 -10px; display: flex; flex-direction: column; gap: 6px; padding: 10px; border-radius: 12px; }
.tally button:hover { background: var(--hover); }
.tally button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.tally button[aria-pressed=true] { background: var(--chip); }
.tally .trow { display: flex; justify-content: space-between; gap: 8px; font-size: 13.5px; font-weight: 500; color: var(--heading); }
.tally .n { font-weight: 600; }
.tally .tbar { display: block; height: 6px; border-radius: 999px; background: var(--line-soft); overflow: hidden; }
.tally .tbar span { display: block; height: 100%; border-radius: 999px; background: var(--bar); }
.tally li.lead-tool .tbar span, .tally button[aria-pressed=true] .tbar span { background: var(--accent); }

/* Results */
.results-card { padding: 0; overflow: hidden; }
.results-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 24px 32px; border-bottom: 1px solid var(--line-soft); }
.results-title { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.table-wrap { overflow-x: auto; }
table.results { width: 100%; min-width: 860px; border-collapse: collapse; font-size: 13.5px; }
.results th { text-align: left; padding: 12px; background: var(--tile); font-size: 11.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); white-space: nowrap; }
.results th:first-child, .results td:first-child { padding-left: 32px; }
.results th:last-child, .results td:last-child { padding-right: 32px; }
.results-title .chip { background: var(--mint-soft); }
.results td { padding: 14px 12px; border-top: 1px solid var(--line-soft); vertical-align: top; }
.results tbody tr:hover { background: var(--hover); }
.results td.num { color: var(--faint); font-weight: 500; padding-top: 18px; width: 40px; }
.results .dom-in { display: flex; align-items: flex-start; gap: 10px; }
/* The domain on one line; the line under it ("Tranco #2'526 · 4'757 subdomains") may wrap, so it doesn't widen the table. */
.results td.dom { min-width: 160px; }
.results td.dom a { white-space: nowrap; }
.results td.tools-cell { min-width: 220px; }
.results .avatar { width: 28px; height: 28px; border-radius: 999px; background: #003230; display: inline-flex; align-items: center; justify-content: center; font-weight: 600; font-size: 12px; text-transform: uppercase; color: #78FFAF; flex: 0 0 auto; }
/* With the site's own icon: on white, so dark and transparent icons stay visible. */
.results .avatar.has-icon { background: #FFFFFF; box-shadow: inset 0 0 0 1px var(--line); }
.results .avatar img { width: 64%; height: 64%; object-fit: contain; display: block; }
.results td.dom a { font-weight: 600; font-size: 14px; text-decoration: none; display: inline-block; padding-top: 4px; }
.results td.dom a:hover { color: var(--link-hover); }
.results td.dom .hint { margin-top: 2px; }
.results td.co { min-width: 170px; }
.results td.co .name { font-weight: 600; color: var(--heading); }
.results td.co .hint { margin-top: 3px; }
.results td.co .none { color: var(--faint); }
.results td.title { color: var(--ink-2); min-width: 140px; }
/* Lead score: the number, tinted by how good a lead it is, and why. */
.results td.lead-cell { min-width: 150px; max-width: 220px; }
.score { display: inline-block; min-width: 2.4em; text-align: center; font-weight: 700; font-size: 15px; line-height: 1; padding: 6px 9px; border-radius: 999px; background: var(--tile); color: var(--heading); }
.score.hi { background: #78FFAF; color: #003230; }
.score.mid { background: color-mix(in srgb, #78FFAF 35%, var(--card)); }
.score-why { margin-top: 6px; font-size: 12.5px; line-height: 1.4; color: var(--ink-2); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; }
.results td.co .agency { margin-top: 6px; }
.results.agencies th.n, .results.agencies td.n { text-align: right; white-space: nowrap; }
.results.agencies td.ag .name { font-weight: 600; color: var(--heading); }
.results.agencies td.ag .btn { margin-top: 8px; }
.results.agencies td.ex a { white-space: nowrap; }
.country-report { margin-bottom: 24px; }

/* ---- Reports ---- Sequential greens validated (light on the card, dark on the dark card). */
#reports-view { --seq-1: #76C3A7; --seq-2: #4DAF8D; --seq-3: #2A9073; --seq-4: #16705A; --seq-5: #0B5244; --bar: #16705A; --bar-soft: #76C3A7; --on-dark: #FFFFFF; --on-light: #003230; }
@media (prefers-color-scheme: dark) { #reports-view { --seq-1: #2F6F63; --seq-2: #3C8F7B; --seq-3: #52B092; --seq-4: #7DD0AE; --seq-5: #B6F0D1; --bar: #52B092; --bar-soft: #2F6F63; --on-dark: #0B1615; --on-light: #E8F0EF; } }
#reports-view { display: block; max-width: 1240px; margin: 0 auto; padding: 32px 32px 64px; }
.rp-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; }
.rp-title { font-family: var(--display); font-weight: 400; font-size: 34px; letter-spacing: -0.04em; margin: 0 0 6px; color: var(--heading); }
.rp-scope { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
.rp-figures { margin-bottom: 20px; }
.rp-figures dd .sub { display: block; margin-top: 6px; font-size: 13px; color: var(--muted); font-family: Inter, system-ui, sans-serif; letter-spacing: 0; }
.rp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.rp-grid > .card { min-width: 0; }
.rp-grid h2 { font-size: 17px; margin: 0 0 4px; }
.rp-grid .hint { margin: 0 0 16px; }
.rp-wide, .rp-map-card { grid-column: 1 / -1; }
.rp-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.rp-card-head.pad-x { padding: 24px 28px 0; }
.rp-sub { font-size: 13px; font-weight: 600; color: var(--heading); margin: 18px 0 10px; }
.seg { display: inline-flex; flex-wrap: wrap; gap: 4px; padding: 3px; border-radius: 999px; background: var(--chip); }
.seg button { all: unset; cursor: pointer; padding: 6px 12px; border-radius: 999px; font-size: 13px; font-weight: 500; color: var(--ink-2); }
.seg button[aria-checked=true] { background: var(--card); color: var(--heading); box-shadow: 0 1px 3px rgba(0, 50, 48, .18); }
.seg button:focus-visible { outline: 2px solid var(--heading); outline-offset: 2px; }
/* Tile map: one square per country, placed roughly where it is in Europe. */
.tilemap { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); grid-auto-rows: 1fr; gap: 6px; max-width: 640px; margin: 0 auto; }
.tilemap button { all: unset; box-sizing: border-box; cursor: pointer; aspect-ratio: 1; border-radius: 10px; padding: 8px; display: flex; flex-direction: column; justify-content: space-between; background: var(--tile); border: 1px solid var(--line-soft); color: var(--on-light); min-width: 0; transition: transform .12s ease; }
.tilemap button .code { font-family: var(--display); font-size: 15px; letter-spacing: -0.02em; text-transform: uppercase; }
.tilemap button .v { font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tilemap button.s1 { background: var(--seq-1); border-color: var(--seq-1); }
.tilemap button.s2 { background: var(--seq-2); border-color: var(--seq-2); }
.tilemap button.s3 { background: var(--seq-3); border-color: var(--seq-3); color: var(--on-dark); }
.tilemap button.s4 { background: var(--seq-4); border-color: var(--seq-4); color: var(--on-dark); }
.tilemap button.s5 { background: var(--seq-5); border-color: var(--seq-5); color: var(--on-dark); }
@media (prefers-color-scheme: dark) { .tilemap button.s1, .tilemap button.s2 { color: #E8F0EF; } .tilemap button.s3, .tilemap button.s4, .tilemap button.s5 { color: #0B1615; } }
.tilemap button:hover { transform: translateY(-2px); }
.tilemap button[aria-pressed=true] { outline: 3px solid var(--heading); outline-offset: 2px; }
.tilemap button:focus-visible { outline: 3px solid var(--heading); outline-offset: 2px; }
.tilemap button.off { opacity: .45; }
.rp-legend { display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 16px; font-size: 12px; color: var(--muted); flex-wrap: wrap; }
.rp-legend .sw { display: inline-block; width: 28px; height: 10px; border-radius: 3px; }
.rp-legend .sw.s0 { background: var(--tile); border: 1px solid var(--line); }
.rp-legend .sw.s1 { background: var(--seq-1); } .rp-legend .sw.s2 { background: var(--seq-2); } .rp-legend .sw.s3 { background: var(--seq-3); }
.rp-legend .sw.s4 { background: var(--seq-4); } .rp-legend .sw.s5 { background: var(--seq-5); }
/* Horizontal bars: label, thin bar with a rounded end, value. */
.hbars { display: grid; gap: 10px; }
.hbar { display: grid; grid-template-columns: minmax(90px, 34%) 1fr auto; align-items: center; gap: 10px; font-size: 13px; cursor: default; }
.hbar .lab { color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hbar .track { height: 10px; position: relative; }
.hbar .fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 0 4px 4px 0; background: var(--bar); min-width: 2px; }
.hbar.soft .fill { background: var(--bar-soft); }
.hbar .val { font-variant-numeric: tabular-nums; color: var(--heading); font-weight: 600; text-align: right; white-space: nowrap; }
.hbar .val .pct { font-weight: 400; color: var(--muted); margin-left: 6px; }
.hbar:hover .fill { filter: brightness(1.12); }
.funnel .hbar { grid-template-columns: minmax(110px, 30%) 1fr auto; }
/* Columns: lead bands and days. */
.cols { display: flex; align-items: flex-end; gap: 4px; height: 180px; padding-top: 8px; border-bottom: 1px solid var(--line); position: relative; }
.cols .col { flex: 1 1 0; display: flex; flex-direction: column; justify-content: flex-end; align-items: stretch; height: 100%; min-width: 0; cursor: default; }
.cols .col .fill { border-radius: 4px 4px 0 0; background: var(--bar); min-height: 2px; }
.cols .col.soft .fill { background: var(--bar-soft); }
.cols .col:hover .fill { filter: brightness(1.12); }
.cols-x { display: flex; gap: 4px; margin-top: 6px; font-size: 11.5px; color: var(--muted); }
.cols-x span { flex: 1 1 0; min-width: 0; overflow: visible; white-space: nowrap; }
.cols:not(.days) + .cols-x span { text-align: center; }
.cols.days { height: 150px; gap: 2px; }
.rp-tip { position: fixed; z-index: 60; pointer-events: none; background: var(--card); color: var(--ink); border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; font-size: 13px; line-height: 1.45; box-shadow: 0 16px 40px -16px rgba(0, 50, 48, .45); max-width: 260px; }
.rp-tip strong { display: block; color: var(--heading); margin-bottom: 2px; }
.rp-tip .row { display: flex; justify-content: space-between; gap: 16px; font-variant-numeric: tabular-nums; }
.rp-tip .row span:first-child { color: var(--muted); }
/* CMS by country: a heatmap, countries as rows, the most used CMS as columns. */
.heat-wrap { overflow-x: auto; margin: 0 -4px; }
.heat { border-collapse: separate; border-spacing: 3px; width: 100%; min-width: 720px; table-layout: fixed; font-size: 12.5px; font-variant-numeric: tabular-nums; }
.heat th { font-weight: 500; color: var(--ink-2); padding: 4px 6px; white-space: nowrap; }
.heat thead th { text-align: center; font-size: 12px; vertical-align: bottom; }
.heat tbody th { text-align: left; position: sticky; left: 0; background: var(--card); z-index: 1; white-space: normal; line-height: 1.3; }
.heat thead th:first-child { width: 170px; text-align: left; }
.heat thead th { overflow: hidden; text-overflow: ellipsis; }
.heat tbody th .link { font-weight: 600; }
.heat tbody th .hint { margin-left: 4px; }
.heat tbody tr.total th, .heat tbody tr.total td { font-weight: 700; }
.heat tbody tr.total th { color: var(--heading); }
.heat td { text-align: center; padding: 7px 4px; border-radius: 6px; background: var(--tile); color: var(--on-light); min-width: 52px; cursor: default; }
.heat td.zero { color: var(--faint); }
.heat td.s1 { background: var(--seq-1); } .heat td.s2 { background: var(--seq-2); }
.heat td.s3 { background: var(--seq-3); color: var(--on-dark); } .heat td.s4 { background: var(--seq-4); color: var(--on-dark); } .heat td.s5 { background: var(--seq-5); color: var(--on-dark); }
@media (prefers-color-scheme: dark) { .heat td.s1, .heat td.s2 { color: #E8F0EF; } .heat td.s3, .heat td.s4, .heat td.s5 { color: #0B1615; } }
.heat tbody tr.on th, .heat tbody tr.on td { outline: 2px solid var(--heading); outline-offset: -2px; }
.heat td.go { cursor: pointer; }
.heat.hovering td:not(.hl), .heat.hovering tbody tr:not(.hl) th { opacity: .72; }
.heat td.few { color: var(--ink-2); font-style: italic; }
.heat td.measure, .heat th.measure { font-weight: 700; }
.heat td.measure { box-shadow: 6px 0 0 var(--card); margin-right: 6px; }
.heat thead th.measure { white-space: normal; line-height: 1.2; }
.heat.hovering td.hl, .heat.hovering tr.hl th { opacity: 1; }
.heat thead th.sortable { cursor: pointer; }
.heat thead th.sortable:hover, .heat thead th[aria-sort] { color: var(--heading); }
.heat thead th.sortable:focus-visible { outline: 2px solid var(--heading); outline-offset: 2px; border-radius: 4px; }
.hbar.go, .cols .col.go { cursor: pointer; }
.hbar.go:hover .lab { color: var(--heading); text-decoration: underline; text-underline-offset: 3px; }
.hbar.go:focus-visible, .cols .col.go:focus-visible { outline: 2px solid var(--heading); outline-offset: 3px; border-radius: 4px; }
.rp-table th { cursor: pointer; user-select: none; }
.rp-table th[aria-sort] { color: var(--heading); }
.rp-table tr.on td { background: var(--hover); }
.rp-at { margin-top: 16px; text-align: right; }
@media (max-width: 900px) {
  #reports-view { padding: 20px 16px 48px; }
  .rp-grid { grid-template-columns: minmax(0, 1fr); }
  .tilemap { gap: 4px; }
  .tilemap button { padding: 4px; border-radius: 7px; }
  .tilemap button .code { font-size: 11px; }
  .tilemap button .v { display: none; }
  .hbar { grid-template-columns: minmax(80px, 38%) 1fr auto; }
  #reports-view .rp-figures { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .seg button { font-size: 12.5px; }
  .rp-card-head .seg { flex-wrap: nowrap; overflow-x: auto; max-width: 100%; scrollbar-width: none; }
  .seg button { padding: 6px 10px; white-space: nowrap; }
}
@media (prefers-reduced-motion: reduce) { .tilemap button { transition: none; } .tilemap button:hover { transform: none; } }
.results.countries th.n, .results.countries td.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.results.countries td.n .pct { margin-left: 6px; font-size: 12px; color: var(--muted); }
.results.countries tfoot td { font-weight: 600; color: var(--heading); border-top: 1px solid var(--line); }
.results.countries td .link { font-weight: 600; }
/* At most two lines, so a long title doesn't widen the table past the card; the whole title on hover. */
.results .site-title { margin-top: 6px; font-size: 12.5px; color: var(--ink-2); }
.results .site-title .clamp, .results td.title .clamp { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.tools-cell .chips { display: flex; flex-wrap: wrap; gap: 5px; max-width: 520px; }
button.chip { cursor: pointer; font: inherit; font-size: 12.5px; font-weight: 500; }
button.chip:hover { background: var(--line); }
button.chip[aria-expanded=true] { background: #003230; color: #78FFAF; }
.langs { display: flex; flex-wrap: wrap; gap: 4px; max-width: 150px; }
.lang[title] { cursor: help; }
/* Category chips above the integrations */
.catchips { display: flex; flex-wrap: wrap; gap: 8px; }
.catchip { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--heading); font-size: 14px; font-weight: 500; cursor: pointer; }
.catchip .count { color: var(--muted); font-weight: 400; }
.catchip:hover { border-color: var(--heading); }
.catchip[aria-pressed=true] { background: #003230; border-color: #003230; color: #FFFFFF; }
.catchip[aria-pressed=true] .count { color: #A7C4C0; }
@media (prefers-color-scheme: dark) { .catchip[aria-pressed=true] { background: #78FFAF; border-color: #78FFAF; color: #003230; } .catchip[aria-pressed=true] .count { color: #0E4441; } }
/* Language picker: checkboxes in a drop-down */
.langpick { position: relative; min-width: 0; }
.langpick summary { list-style: none; display: flex; align-items: center; gap: 8px; min-width: 200px; max-width: 280px; border-radius: 999px; cursor: pointer; padding-right: 36px; position: relative; }
.langpick summary::-webkit-details-marker { display: none; }
.langpick summary::after { content: ""; position: absolute; right: 16px; top: 50%; width: 7px; height: 7px; border: solid var(--heading); border-width: 0 1.6px 1.6px 0; transform: translateY(-70%) rotate(45deg); }
.langpick-v { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); }
.langpick-pop { position: absolute; z-index: 30; top: calc(100% + 6px); left: 0; width: 280px; max-height: 340px; overflow: auto; background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 10px 14px 12px; box-shadow: 0 16px 40px -16px rgba(0, 50, 48, .35); white-space: normal; color: var(--ink); }
.langpick-all { font-size: 13px; margin: 4px 0 8px; }
/* Countries card: two columns of checkboxes with the number of known domains. */
.country-actions { display: flex; gap: 16px; margin: 4px 0 8px; font-size: 13px; }
.country-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 2px 10px; margin-bottom: 14px; }
.country-grid .choice { align-items: flex-start; padding: 5px 2px; font-size: 14px; line-height: 1.25; }
.country-grid .choice .count { display: block; font-size: 12px; color: var(--muted); }
.country-save { display: grid; gap: 8px; margin-top: 12px; }
#per-country { max-width: 160px; }
/* The Countries picker of the new-scan form: under its label, the full width. */
.all-opts .pick-block { display: grid; gap: 6px; margin-top: 12px; }
.all-opts .pick-block .langpick summary { max-width: none; }
.all-opts .pick-block .langpick-pop { width: 100%; }
.langpick-list { display: grid; gap: 2px; }
.langpick-list .choice { align-items: center; padding: 6px 4px; border-radius: 8px; cursor: pointer; font-size: 14px; }
.langpick-list .choice:hover { background: var(--hover); }
.langpick-list .choice .count { margin-left: auto; font-size: 12.5px; }
.langpick-list .pick-note { margin: 0; padding: 2px 4px 0; text-align: right; font-size: 12px; color: var(--muted); }
.field.num { width: 96px; min-width: 0; border-radius: 999px; }
.act-lbl { font-size: 13px; }
.results.domains td.langs-cell:empty { padding: 0; }
.lang { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; padding: 3px 7px; border-radius: 999px; border: 1px solid var(--line); color: var(--heading); }
.why { font-size: 12.5px; color: var(--muted); margin-top: 8px; overflow-wrap: anywhere; padding: 10px 12px; background: var(--tile); border-radius: 10px; }
.why strong { color: var(--ink); font-weight: 600; }
.why ul { margin: 2px 0 0; padding-left: 18px; display: grid; gap: 2px; }
.pager { display: flex; gap: 12px; align-items: center; justify-content: flex-end; padding: 16px 28px; border-top: 1px solid var(--line-soft); color: var(--muted); font-size: 13px; }

/* How detection works */
dialog#how { width: min(880px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 1px solid var(--line); border-radius: 16px; background: var(--card); color: var(--ink); box-shadow: 0 24px 64px -24px rgba(20, 20, 19, .45); }
dialog#how::backdrop { background: rgba(20, 20, 19, .5); }
.how-head { position: sticky; top: 0; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 18px 24px; background: var(--night); color: #FFFFFF; z-index: 1; }
.how-head h2 { font-size: 22px; }
.how-head .btn-ghost { color: var(--night-text); }
.how-head .btn-ghost:hover { background: var(--night-2); color: #FFFFFF; }
.how-body { padding: 20px 24px 28px; display: grid; gap: 12px; max-width: 76ch; }
.how-body h3 { margin-top: 12px; font-size: 16px; }
.how-steps { margin: 0; padding-left: 18px; display: grid; gap: 8px; }
#how-filter { max-width: 320px; }
.how-tools { display: grid; gap: 4px; }
.how-tools .hcat { margin: 14px 0 4px; font-size: 11.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); font-weight: 600; }
.how-tools details { border-bottom: 1px solid var(--line-soft); padding: 6px 0; }
.how-tools summary { cursor: pointer; font-weight: 600; }
.how-tools summary .ctx { color: var(--muted); font-weight: 400; font-size: 12.5px; }
.how-tools ul { margin: 6px 0 4px; padding-left: 18px; display: grid; gap: 4px; font-size: 13.5px; }

/* Tabs in the header: nav links, the current one mint */
.tabs { display: flex; gap: 22px; flex-wrap: wrap; flex: 0 1 auto; }
.tab { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; color: #FFFFFF; font-size: 15px; text-decoration: none; }
.tab:hover { color: #78FFAF; }
.tab[aria-current="page"] { color: #78FFAF; }
/* Eight tabs: a little tighter until the window is wide, so the account button stays on the row. */
@media (max-width: 1400px) { .tabs { gap: 16px; } .tab { font-size: 14px; } }
.badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: #DA291C; color: #FFFFFF; font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }

/* The service isn't answering */
.offline { background: var(--bad-bg); color: var(--bad); border-bottom: 1px solid var(--line); }
.offline-in { max-width: 1440px; margin: 0 auto; padding: 12px 32px; font-size: 14px; }
.offline strong { font-weight: 700; }

/* Domains */
#domains-view { display: block; }
#domains-view[hidden] { display: none; }
.dom-card { overflow: hidden; }
.dom-head { display: flex; flex-direction: column; gap: 8px; padding: 22px 28px 20px; border-bottom: 1px solid var(--line-soft); }
.dom-head h2 { font-size: 22px; }
.dom-filters { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; margin-top: 10px; }
.dom-search { flex: 1 1 260px; min-width: 0; }
.scan-one { display: block; margin-top: 6px; padding: 4px 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--heading); font: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap; }
.scan-one:hover:not(:disabled) { border-color: var(--heading); }
.scan-one:disabled { cursor: progress; color: var(--muted); }
.scan-one:focus-visible { outline: 2px solid var(--focus, #78FFAF); outline-offset: 2px; }
.scan-err { display: block; margin-top: 4px; font-size: 12px; color: var(--danger, #B42318); }
.d-search { flex: 0 1 220px; min-width: 0; }
.d-search .field { min-height: 38px; }
.acc-form { display: flex; gap: 10px; margin-top: 18px; }
.member .staff-only { display: none !important; }
/* Members: no lead score or company columns, no leads per country, no tags (the server leaves them empty anyway). */
.member .results.sites col.c-lead, .member .results.sites th:nth-child(3), .member .results.sites td.lead-cell { display: none !important; }
.member .results.domains col.c-co, .member .results.domains col.c-tags, .member .results.domains th:nth-child(n+6), .member .results.domains td:nth-child(n+6) { display: none !important; }
.member .results.countries th:nth-child(7), .member .results.countries td:nth-child(7) { display: none !important; }
.member #app { grid-template-columns: minmax(0, 1fr); }
.gate form.signin-email { width: auto; margin-top: 12px; padding: 18px 0 0; border-top: 1px solid var(--line-soft); display: grid; gap: 10px; }
.signin-email p { margin: 0; }
.site-check { margin-bottom: 20px; }
.sc-sys { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 8px; }
.sc-sys li { border-bottom: 1px solid var(--line-soft); padding-bottom: 8px; }
.sc-sys .cat { color: var(--muted); font-size: 13px; }
.sc-sys .ev { color: var(--muted); font-size: 13px; margin-top: 2px; }
.sc-blocked { margin: 12px 0 0; padding: 10px 14px; border-radius: 10px; background: var(--chip); }
.key-form .key-days { flex: 0 0 9.5rem; width: 9.5rem; }
.key-run { margin-top: 12px; }
.key-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.key-runs { font-weight: 600; }
.key-new { margin-top: 16px; padding: 14px 16px; border-radius: 10px; background: var(--chip); }
.key-new p { margin: 0 0 8px; }
.key-copy { display: flex; gap: 10px; align-items: center; }
.key-copy code { flex: 1 1 auto; min-width: 0; padding: 8px 10px; background: var(--card); user-select: all; }
.api-links { margin: 12px 0; }
.acc-form .field { flex: 1 1 auto; min-width: 0; }
.acc-form .btn { flex: 0 0 auto; width: auto; padding-left: 28px; padding-right: 28px; }
.req-actions { display: flex; gap: 8px; flex: 0 0 auto; }
#req-list .sub { white-space: pre-line; overflow-wrap: anywhere; }
#req-list li { flex-wrap: wrap; gap: 10px; }
#req-list .body { flex: 1 1 260px; min-width: 0; }
#acc-error:empty { display: none; }
.dom-filters .sort-by .field { min-width: 0; max-width: 240px; }
.dom-filters .btn { margin-left: auto; }
table.domains tbody { transition: opacity .15s; }
table.domains.loading tbody { opacity: .45; }
.results.domains td.src .chips { flex-wrap: wrap; }
.results.domains td.scan { white-space: nowrap; color: var(--ink-2); }
.results.domains td.scan .none, .results.domains td.none-found { color: var(--muted); }
.results.domains td.tags { max-width: 260px; color: var(--muted); font-size: 12.5px; }
.results.domains .chip.src-chip { background: transparent; border: 1px solid var(--line); min-height: 22px; font-size: 12px; }
.dom-empty { padding: 36px 28px; color: var(--muted); text-align: center; }
.known .browse { font-weight: 600; font-size: 13px; text-decoration: underline; text-underline-offset: 3px; margin-top: 2px; }

/* Activity */
.disk { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; }
.disk .big { font-family: var(--display); font-size: 40px; font-weight: 400; letter-spacing: -0.05em; line-height: 1; color: var(--heading); }
.disk .big small { font-size: 15px; font-weight: 500; color: var(--muted); letter-spacing: 0; margin-left: 6px; }
.disk .meter { position: relative; height: 10px; border-radius: 999px; background: var(--line-soft); overflow: visible; }
.disk .meter span { display: block; height: 100%; border-radius: 999px; background: var(--accent); }
.disk .meter.warn span { background: var(--warn-dot); }
.disk .meter.bad span { background: var(--bad); }
.disk .meter i { position: absolute; top: -4px; bottom: -4px; width: 2px; background: var(--ink); border-radius: 1px; }
.disk .dbs { list-style: none; margin: 6px 0 0; padding: 0; font-size: 13px; }
.disk .dbs li { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px solid var(--line-soft); }
.disk .dbs li.own { font-weight: 600; }
.disk .dbs span:last-child { color: var(--muted); white-space: nowrap; }
.act-card { overflow: hidden; }
.act-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 14px; padding: 22px 24px 16px; border-bottom: 1px solid var(--line-soft); }
.act-filters { display: flex; gap: 8px; flex-wrap: wrap; }
.act-filters .field { width: auto; min-height: 38px; }
.act-note { padding: 12px 24px; font-size: 13px; color: var(--warn); background: var(--warn-bg); }
.act-list { list-style: none; margin: 0; padding: 0; }
.act-list li { display: grid; grid-template-columns: 150px 92px 1fr; gap: 4px 16px; align-items: baseline; padding: 12px 24px; border-bottom: 1px solid var(--line-soft); font-size: 14px; line-height: 1.45; }
.act-list li.day { display: block; padding: 18px 24px 8px; border-bottom: 0; font-size: 12px; font-weight: 600; color: var(--muted); }
.act-list time { color: var(--muted); font-size: 13px; white-space: nowrap; }
.act-list .src { justify-self: start; font-size: 12px; font-weight: 600; color: var(--ink-2); background: var(--chip); padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.act-list .what { min-width: 0; overflow-wrap: anywhere; }
.act-list li.warn .what { color: var(--warn); }
.act-list li.error { background: var(--bad-bg); }
.act-list li.error .what { color: var(--bad); font-weight: 500; }
.act-list li.empty { display: block; color: var(--muted); padding: 28px 24px; }

@media (max-width: 900px) {
  /* Phones: the scans and results first, lists and the form below. */
  main { padding: 16px 16px 48px; gap: 20px; }
  .jump { display: flex; order: -1; flex: 0 0 calc(100% + 32px); width: calc(100% + 32px); position: sticky; top: 0; z-index: 5; gap: 8px; overflow-x: auto; scrollbar-width: none;
    margin: -16px -16px 0; padding: 10px 16px; background: var(--bg); border-bottom: 1px solid var(--line-soft); }
  .jump::-webkit-scrollbar { display: none; }
  .jump button { all: unset; box-sizing: border-box; cursor: pointer; flex: 0 0 auto; padding: 7px 14px; border-radius: 999px; border: 1px solid var(--line); font-size: 14px; font-weight: 500; color: var(--heading); background: var(--card); }
  .jump button[hidden] { display: none; }
  .jump button:focus-visible { outline: 2px solid var(--heading); outline-offset: 2px; }
  #results-card, #new-card, #runs-card, #lists-card, #countries-card, #updates-card { scroll-margin-top: 64px; }
  .rail { max-width: none; flex-basis: 100%; order: 1; }
  .main { flex-basis: 100%; }
  .top { padding: 0 16px; }
  .top-in { padding: 14px 18px; gap: 10px 16px; }
  .divider { display: none; }
  .wordmark { flex: 1 1 auto; }
  .title { order: 3; flex-basis: 100%; }
  .tabs { order: 4; width: 100%; gap: 6px 16px; }
  .offline-in { padding: 10px 16px; }
  .act-head { padding: 18px 20px 14px; }
  .act-list li { grid-template-columns: auto 1fr; padding: 12px 20px; }
  .act-list li .what { grid-column: 1 / -1; }
  .pad-l { padding: 20px; }
  .detail-head h2 { font-size: 24px; }
  .figures { grid-template-columns: 1fr 1fr; }
  .figures > div.lead { grid-column: 1 / -1; }
  .results-head { padding: 18px 20px; }
  .results-head .actions, .tally-head .sort-by { width: 100%; }
  .sort-by { flex: 1 1 100%; }
  .sort-by .field { flex: 1 1 0; width: 0; min-width: 0; }
  .sort-by .langpick { flex: 1 1 0; }
  .langpick summary { min-width: 0; max-width: none; width: 100%; }
  /* The summary is a .field too: not the zero width the selects get above, or it shows only its arrow. */
  .sort-by .langpick summary.field { flex: none; width: 100%; }
  .langpick-pop { width: auto; right: 0; }
  .sort-by .field.num { flex: 0 0 96px; width: 96px; }
  .results-head .actions .btn { flex: 1 1 100%; }
}
/* The sites and domains tables always fit their card: fixed column shares, content wraps inside a column
   (long domains, company names, titles), so no column ends up behind a scrollbar at the table's bottom. */
table.sites, table.domains { table-layout: fixed; min-width: 0; }
table.sites th, table.domains th { white-space: normal; }
.results.sites td, .results.domains td { min-width: 0; overflow-wrap: break-word; }
.results.sites td.num { white-space: nowrap; }
.results.sites td.dom a, .results.domains td.dom a { white-space: normal; overflow-wrap: break-word; }
.results.sites td.lead-cell { max-width: none; }
.results.sites .chip, .results.domains .chip { max-width: 100%; white-space: normal; text-align: left; overflow-wrap: anywhere; }
.results.sites .c-num { width: 72px; }
.results.sites .c-dom { width: 20%; }
.results.sites .c-lead { width: 12%; }
.results.sites .c-tools { width: 29%; }
.results.sites .c-co { width: 21%; }
.results.domains .c-dom { width: 20%; }
.results.domains .c-from { width: 10%; }
.results.domains .c-scan { width: 12%; }
.results.domains .c-tools { width: 26%; }
.results.domains .c-lang { width: 92px; }
.results.domains .c-co { width: 16%; }
/* Too narrow for every column (a laptop with the form beside it): one card per site, as on a phone, instead of a
   table whose right side hides behind a scrollbar at its bottom. */
.table-wrap { container-type: inline-size; }
@container (max-width: 900px) {
  .results colgroup { display: none; }
  table.results, .results tbody, .results tr, .results td { display: block; min-width: 0; width: 100%; }
  .results thead { display: none; }
  .results tr { padding: 16px 20px; border-top: 1px solid var(--line-soft); }
  .results td, .results th:first-child, .results td:first-child, .results td:last-child { border: 0; padding: 3px 0; }
  .results td.num { display: none; }
  .results td.co { min-width: 0; }
  .results td.no-co { display: none; }
  .results .dom-in { white-space: normal; min-width: 0; }
  .results .dom-in > div { min-width: 0; }
  .results td.dom a, .results td.dom .hint { overflow-wrap: anywhere; }
  .results td.co:not(:empty)::before { content: "Company"; display: block; font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin-top: 8px; }
  .results td.title { max-width: none; white-space: normal; font-size: 12.5px; }
  .results td.lead-cell { max-width: none; margin-top: 6px; }
  .results.countries td.n { display: inline-block; width: auto; text-align: left; margin-right: 14px; }
  .results.countries td.n::before { content: attr(data-label) " "; color: var(--muted); font-size: 12.5px; }
  .results.countries tfoot td:first-child { display: block; }
  .results.countries tfoot td { border-top: 0; }
  .results.agencies td.n { display: inline-block; width: auto; text-align: left; margin-right: 14px; }
  .results.agencies td.n::before { content: attr(data-label) " "; color: var(--muted); font-size: 12.5px; }
}
@media (max-width: 640px) {
  /* Header: wordmark and sign-out in one row, the tabs below. */
  /* One row: logo, "Web Stack Atlas", the menu button. The tabs move into the menu. */
  .top-in { flex-wrap: nowrap; align-items: center; gap: 12px; }
  .wordmark { flex: 0 0 auto; order: 0; }
  .wordmark img { width: 100px; height: 18px; }
  .title { order: 1; flex: 1 1 auto; min-width: 0; flex-basis: auto; }
  .title h1 { font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .title .lede { display: none; }
  .top-actions { order: 2; flex: 0 0 auto; }
  .avatar { width: 36px; height: 36px; font-size: 13px; }
  #tabs { display: none; }
  .menu-nav { display: flex; flex-direction: column; margin: -4px -8px 12px; padding-bottom: 10px; border-bottom: 1px solid var(--line-soft); }
  .menu-nav a, .menu-nav button { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: 8px; padding: 10px 8px; border-radius: 10px; font-size: 15px; font-weight: 500; color: var(--heading); }
  .menu-nav [hidden] { display: none; }
  .menu-nav a:hover, .menu-nav button:hover, .menu-nav a:focus-visible, .menu-nav button:focus-visible { background: var(--tile); }
  .menu-nav a[aria-current="page"] { background: var(--tile); }
  /* Unseen errors: a red dot on the menu button. */
  .avatar-dot:not([hidden]) { display: block; position: absolute; top: 0; right: 0; width: 12px; height: 12px; border-radius: 50%; background: #DA291C; border: 2px solid var(--night); pointer-events: none; }
  .top-actions { flex-wrap: nowrap; }
  .top-actions .btn { min-height: 36px; padding: 0 12px; }
  .detail-card { padding: 20px; }
  .detail-head h2 { font-size: 22px; }
  /* The run's status and buttons in one compact row. */
  #d-actions { gap: 6px; }
  #d-actions .btn { min-height: 34px; padding: 0 14px; font-size: 13.5px; }
  #d-actions .btn-ghost { padding: 0 10px; }
  .detail-card { gap: 22px; }
  /* Figures: the lead tile across, the other three in one row. */
  .figures { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .figures > div { padding: 12px; }
  .figures > div.lead { padding: 16px; }
  .figures dt { font-size: 11.5px; line-height: 1.3; }
  .figures dd { font-size: 24px; }
  .figures dd small { display: block; font-size: 12px; margin-top: 2px; }
  /* Integrations: compact rows, the first few, then "Show all". */
  .tally { row-gap: 0; }
  .tally button { padding: 7px 10px; gap: 5px; }
  .tally.collapsed li.extra { display: none; }
  .tally li.more { display: block; padding-top: 8px; }
  .tally li.more button { width: 100%; margin: 0; justify-content: center; align-items: center; min-height: 40px; border: 1px solid var(--heading); border-radius: 999px; background: transparent; color: var(--heading); font-weight: 500; font-size: 14px; }
  /* The results table as one card per site. */
  .table-wrap { overflow: visible; }
  table.results, .results tbody, .results tr, .results td { display: block; min-width: 0; width: 100%; }
  .results thead { display: none; }
  .results tr { padding: 16px 20px; border-top: 1px solid var(--line-soft); }
  .results td, .results th:first-child, .results td:first-child, .results td:last-child { border: 0; padding: 3px 0; }
  .results td.num { display: none; }
  .results td.co { min-width: 0; }
  .results td.no-co { display: none; }
  .results .dom-in { white-space: normal; min-width: 0; }
  .results .dom-in > div { min-width: 0; }
  .results td.dom a, .results td.dom .hint { overflow-wrap: anywhere; }
  .results td.co:not(:empty)::before { content: "Company"; display: block; font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin-top: 8px; }
  .results td.title { max-width: none; white-space: normal; font-size: 12.5px; }
  .results td.lead-cell { max-width: none; margin-top: 6px; }
  .results.countries td.n { display: inline-block; width: auto; text-align: left; margin-right: 14px; }
  .results.countries td.n::before { content: attr(data-label) " "; color: var(--muted); font-size: 12.5px; }
  .results.countries tfoot td:first-child { display: block; }
  .results.countries tfoot td { border-top: 0; }
  .results.agencies td.n { display: inline-block; width: auto; text-align: left; margin-right: 14px; }
  .results.agencies td.n::before { content: attr(data-label) " "; color: var(--muted); font-size: 12.5px; }
  .dom-head { padding: 18px 20px; }
  .dom-filters .sort-by, .dom-search, .d-search { flex: 1 1 100%; }
  .acc-form { flex-wrap: wrap; }
  .acc-form .btn { flex: 1 1 100%; width: 100%; }
  .dom-filters .sort-by .field { max-width: none; }
  .dom-filters .btn { margin-left: 0; flex: 1 1 100%; }
  .results.domains td.src, .results.domains td.scan { display: inline-block; width: auto; margin-right: 10px; vertical-align: middle; }
  .results.domains td.tags { max-width: none; }
  .results.domains td.tags:empty { display: none; }
  .dom-empty { padding: 28px 20px; }
  .tools-cell .chips { margin-top: 8px; }
  button.chip { min-height: 30px; }
  .pager { justify-content: space-between; padding: 14px 20px; }
  dialog#how { width: 100vw; max-width: 100vw; height: 100dvh; max-height: 100dvh; margin: 0; border: 0; border-radius: 0; }
  .how-head { padding: 14px 16px; }
  .how-head h2 { font-size: 20px; }
  .how-body { padding: 14px 16px 40px; }
  #how-filter { max-width: none; }
}`;

const JS = `'use strict';
(() => {
  // Signed in with a Supertext account: the page API takes the session cookie (no token mode).
  /** A SuperAdmin (the role): the Access tab, starting scans, changing lists and runs. */
  let isAdmin = false;
  /** Signed up by e-mail: systems only (the server trims everything else). */
  let isMember = false;
  let messages = {};
  const $ = (id) => document.getElementById(id);
  let toolInfo = [];
  let lists = [];
  /** The permanent list in numbers (from /lists): total, bySource, scanned, hosts, hostDomains. */
  let known = null;
  let jobs = [];
  let selected = null;
  let filter = null;
  let offset = 0;
  // The chosen sort, remembered in this browser (a convenience; the page works without it).
  let sortBy = 'lead';
  /** Only the sites of this agency ({ key, name }; from the Agencies tab or a result's agency). */
  let agencyFilter = null;
  // '' (all), 'live' (a Supertext plugin exists) or 'planned' (exists or planned), also remembered.
  let pluginFilter = '';
  try { pluginFilter = localStorage.getItem('web-stack-atlas-plugin') || ''; } catch {}
  /** Does the tool pass the "Show" filter? */
  const shown = (id) => {
    if (!pluginFilter) return true;
    const t = toolInfo.find((x) => x.id === id) || {};
    // Context-only signals (Microsoft 365, the Adobe account record) don't make a site a plugin prospect.
    if (t.context) return false;
    return t.plugin === 'live' || (pluginFilter === 'planned' && t.plugin === 'planned');
  };
  try { sortBy = localStorage.getItem('web-stack-atlas-sort') || 'lead'; } catch {}
  /** "&sort=founded&dir=asc" for "founded:asc"; nothing for rank. */
  function sortQuery() {
    if (sortBy === 'rank') return '';
    const [key, dir] = sortBy.split(':');
    return '&sort=' + encodeURIComponent(key) + (dir ? '&dir=' + dir : '');
  }
  const PAGE = 100;
  /** Integrations shown on a phone before "Show all". */
  const TALLY_PHONE = 6;
  let tallyOpen = false;
  let pollTimer = null;
  /** The last finished scan is opened once, when the page loads (or after signing in). */
  let openedLast = false;

  /** Builds an element; strings become text nodes (never HTML). */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return el;
  }
  const fmt = (n) => Number(n || 0).toLocaleString('de-CH');
  /** A domain that may wrap after its dots ("feldschloesschen." / "ch"), never in the middle of a name. */
  const breakable = (domain) => String(domain).split('.').flatMap((part, i, all) => (i < all.length - 1 ? [part + '.', document.createElement('wbr')] : [part]));

  // ---- Site icons: the service fetches and caches them; the letter stays when a site has none ----
  const iconUrls = new Map();
  const iconQueue = [];
  let iconActive = 0;
  const iconObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { iconObserver.unobserve(e.target); iconQueue.push(e.target.dataset.domain); pumpIcons(); }
    }, { rootMargin: '200px' })
    : null;
  /** The round avatar of a site: its first letter, then its icon once loaded (only when it scrolls into view). */
  function siteAvatar(domain) {
    const el = h('span', { class: 'avatar', 'aria-hidden': 'true', 'data-domain': domain }, domain.charAt(0));
    if (iconUrls.has(domain)) showIcon(el, iconUrls.get(domain));
    else if (iconObserver) iconObserver.observe(el);
    return el;
  }
  function showIcon(el, url) {
    if (!url) return;
    const img = h('img', { src: url, alt: '', width: '18', height: '18', decoding: 'async' });
    img.addEventListener('error', () => { el.classList.remove('has-icon'); el.textContent = (el.dataset.domain || '').charAt(0); });
    el.replaceChildren(img);
    el.classList.add('has-icon');
  }
  function pumpIcons() {
    while (iconActive < 4 && iconQueue.length) {
      const domain = iconQueue.shift();
      if (iconUrls.has(domain)) { applyIcon(domain); continue; }
      iconActive++;
      api('/favicon?domain=' + encodeURIComponent(domain))
        .then(async (res) => iconUrls.set(domain, URL.createObjectURL(await res.blob())))
        .catch(() => iconUrls.set(domain, null))
        .finally(() => { iconActive--; applyIcon(domain); pumpIcons(); });
    }
  }
  function applyIcon(domain) {
    for (const el of document.querySelectorAll('.avatar[data-domain]')) if (el.dataset.domain === domain && !el.classList.contains('has-icon')) showIcon(el, iconUrls.get(domain));
  }
  const toolName = (id) => (toolInfo.find((t) => t.id === id) || {}).name || id;
  // Language names for the tags ("de" → "German"), in English like the page.
  let langNames = null;
  try { langNames = new Intl.DisplayNames(['en'], { type: 'language' }); } catch {}
  const langName = (code) => { try { return (langNames && langNames.of(code)) || code.toUpperCase(); } catch { return code.toUpperCase(); } };
  /** The language tags of a result; the first is the page's main language. Hover (or long-press) shows the name. */
  function langPills(r) {
    const codes = ((r && r.languages) || '').split(' ').filter(Boolean);
    return h('div', { class: 'langs' }, codes.map((code) => {
      const name = langName(code) + (r.lang === code && codes.length > 1 ? ' (main language)' : '');
      return h('span', { class: 'lang', title: name, 'aria-label': name }, code);
    }));
  }
  /** Domains scanned: recorded scans, or the scan's own count when it's higher (results from before scans were recorded). */
  const scannedCount = () => Math.max((known && known.scanned) || 0, (summary && summary.scanned) || 0);
  /** The categories, named and ordered as on integrations.supertext.com. */
  const CAT_ORDER = [['cms', 'CMS'], ['ssg', 'Site generators and frameworks'], ['translation', 'Translation tools (competitors)'], ['pim', 'PIM'], ['ecommerce', 'E-commerce'], ['email', 'Email marketing'], ['design', 'Design files'],
    ['docs', 'Documentation and office'], ['support', 'Customer support'], ['collaboration', 'Project management and collaboration'],
    ['developer', 'Developer tools'], ['automation', 'Automation'], ['data', 'Reporting'], ['ai', 'AI assistants'], ['marketing', 'Marketing'], ['workplace', 'Workplace'], ['frontend', 'Front-end frameworks'], ['server', 'Web servers'], ['hosting', 'Hosting']];
  /** The category chosen above the integrations ('' = all): narrows the tally, the table and the download. */
  let catFilter = '';
  /** The ticked languages of a language picker (none: every language). */
  const pickedLangs = (id) => [...$(id).querySelectorAll('.langpick-list input:checked')].map((i) => i.value);
  /** The picker's summary: "Every language", "German", "German, French" or "German + 3 more". */
  function langSummary(id) {
    const picked = pickedLangs(id).map(langName);
    $(id + '-v').textContent = !picked.length ? 'Every language' : picked.length <= 2 ? picked.join(', ') : picked[0] + ' + ' + (picked.length - 1) + ' more';
  }
  // ---- Countries (see countries.ts): the Countries card and the Country pickers ----
  let countries = null;
  const countryName = (tld) => { const c = countries && countries.countries.find((x) => x.tld === tld); return c ? c.name : tld.toUpperCase(); };
  const pickedIn = (id) => [...$(id).querySelectorAll('.langpick-list input:checked')].map((i) => i.value);
  function countrySummary(id) {
    const picked = pickedIn(id).map(countryName);
    $(id + '-v').textContent = !picked.length ? 'Every country' : picked.length <= 2 ? picked.join(', ') : picked[0] + ' + ' + (picked.length - 1) + ' more';
  }
  /** What each Country picker counts: sites found where it filters results, known domains where it picks domains. */
  const COUNTRY_COUNT = { 'd-country': 'found', 'ag-country': 'found', 'dom-country': 'known', 'f-country': 'known' };
  /** Fills a Country picker with the countries that have something to count, keeping what's ticked. */
  function fillCountryPicker(id) {
    if (!countries) return;
    const field = COUNTRY_COUNT[id] || 'known';
    const keep = new Set(pickedIn(id));
    const shown = countries.countries.filter((c) => (c[field] || 0) > 0 || keep.has(c.tld));
    $(id).querySelector('.langpick-list').replaceChildren(
      h('p', { class: 'pick-note' }, field === 'found' ? 'Sites found' : 'Known domains'),
      ...shown.map((c) =>
        h('label', { class: 'choice' }, h('input', { type: 'checkbox', value: c.tld, checked: keep.has(c.tld) }), h('span', {}, c.name), h('span', { class: 'count' }, fmt(c[field] || 0)))));
    countrySummary(id);
  }
  function wireCountryPicker(id, changed) {
    $(id).addEventListener('change', () => { countrySummary(id); changed(); });
    $(id).querySelector('.langpick-all').addEventListener('click', () => {
      for (const i of $(id).querySelectorAll('.langpick-list input:checked')) i.checked = false;
      countrySummary(id);
      changed();
    });
  }
  const countryQuery = (id) => { const p = pickedIn(id); return p.length ? '&country=' + p.join(',') : ''; };
  async function loadCountries() {
    try { countries = await json('/countries'); } catch { return; }
    for (const id of ['d-country', 'dom-country', 'ag-country', 'f-country']) fillCountryPicker(id);
    renderCountryCard();
  }
  function renderCountryCard() {
    if (!countries) return;
    const admin = isAdmin;
    $('country-grid').replaceChildren(...countries.countries.map((c) =>
      h('label', { class: 'choice', title: '.' + c.tld }, h('input', { type: 'checkbox', value: c.tld, checked: c.chosen, disabled: !admin }),
        h('span', {}, c.name, c.known ? h('span', { class: 'count' }, fmt(c.known) + ' known') : null))));
    $('per-country').value = String(countries.perCountry);
    $('per-country').disabled = !admin;
    for (const id of ['countries-save', 'countries-all', 'countries-none']) $(id).hidden = !admin;
  }

  /** Fills a language picker with the languages found and how many sites each, keeping what's ticked. */
  function fillLangs(id, counts) {
    const keep = new Set(pickedLangs(id));
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    for (const code of keep) if (!counts[code]) entries.push([code, 0]);
    $(id).querySelector('.langpick-list').replaceChildren(...entries.map(([code, n]) =>
      h('label', { class: 'choice' }, h('input', { type: 'checkbox', value: code, checked: keep.has(code) }), h('span', {}, langName(code)), h('span', { class: 'count' }, fmt(n)))));
    langSummary(id);
  }
  /** A language picker and its count field: \`changed\` runs when either changes. */
  function wireLangs(prefix, changed) {
    const id = prefix + '-lang';
    $(id).addEventListener('change', () => { langSummary(id); changed(); });
    $(id).querySelector('.langpick-all').addEventListener('click', () => {
      for (const i of $(id).querySelectorAll('.langpick-list input:checked')) i.checked = false;
      langSummary(id);
      changed();
    });
    let timer = null;
    $(prefix + '-langs').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(changed, 350); });
  }
  // A click outside an open language picker closes it.
  document.addEventListener('click', (e) => {
    for (const d of document.querySelectorAll('details.langpick[open], details.usermenu[open]')) if (!d.contains(e.target)) d.open = false;
  });
  /** "&lang=de,fr&langs=2" from a picker and its count field (a count outside 1–20 is left out). */
  /** "&q=…" from the domain search above the results. */
  function searchQuery() {
    const q = $('d-q').value.trim();
    const n = $('d-minscore').value === '' ? NaN : Number($('d-minscore').value);
    return (q ? '&q=' + encodeURIComponent(q) : '') + (agencyFilter ? '&agency=' + encodeURIComponent(agencyFilter.key) : '')
      + (Number.isInteger(n) && n >= 0 && n <= 100 ? '&min_score=' + n : '');
  }
  /** What the results filter takes for a row's agency (see agency.ts). */
  const agencyKeyOf = (r) => (r.agency_url || (r.agency || '').toLowerCase()).trim();
  function showAgency(key, name) {
    agencyFilter = { key, name };
    filter = null; catFilter = ''; offset = 0;
    if (viewName() !== 'scans') location.hash = '#scans';
    renderDetail();
    setTimeout(() => $('results-card').scrollIntoView({ block: 'start' }), 50);
  }
  /** The lead score and why (see lead.ts). */
  function leadCell(r) {
    if (r.lead_score === undefined || r.lead_score === '') return h('td', { class: 'lead-cell' }, h('span', { class: 'none', 'aria-label': 'No score yet' }, '—'));
    const n = Number(r.lead_score);
    return h('td', { class: 'lead-cell' },
      h('span', { class: 'score' + (n >= 60 ? ' hi' : n >= 35 ? ' mid' : ''), 'aria-label': 'Lead score ' + n + ' of 100' }, String(n)),
      r.lead_reasons ? h('div', { class: 'score-why', title: r.lead_reasons }, r.lead_reasons) : null);
  }
  function langQuery(prefix) {
    const picked = pickedLangs(prefix + '-lang');
    const n = Number($(prefix + '-langs').value);
    return (picked.length ? '&lang=' + picked.join(',') : '') + (Number.isInteger(n) && n >= 1 && n <= 20 ? '&langs=' + n : '');
  }
  const when = (iso) => (iso ? new Date(iso).toLocaleString('de-CH', { dateStyle: 'medium', timeStyle: 'short' }) : '');

  /** "RB" from "Remy Blättler", or from remy.blaettler@… when there's no name. */
  function initials(name, email) {
    if (name && name.includes('@')) { email = email || name; name = ''; }
    const words = (name || '').trim().split(/[\\s-]+/).filter(Boolean);
    const parts = words.length ? words : (email || '').split('@')[0].split(/[._-]+/).filter(Boolean);
    const letters = parts.length > 1 ? parts[0].charAt(0) + parts[parts.length - 1].charAt(0) : (parts[0] || '?').slice(0, 2);
    return letters.toUpperCase();
  }
  async function api(path, init = {}) {
    const res = await fetch('/ui/web-stack-atlas/api' + path, { ...init, credentials: 'same-origin', headers: { 'X-Web-Stack-Atlas-UI': '1', ...(init.headers || {}) } });
    if (res.status === 401) {
      showSignIn('Your session has ended. Sign in again.');
      throw new Error('unauthorized');
    }
    if (!res.ok) {
      let message = 'Web Stack Atlas answered ' + res.status + '.';
      try { message = (await res.json()).error.message || message; } catch {}
      throw new Error(message);
    }
    return res;
  }
  const json = async (path, init) => (await api(path, init)).json();

  function showSignIn(message) {
    clearTimeout(pollTimer);
    $('app').hidden = true;
    $('usermenu').hidden = true;
    $('tabs').hidden = true;
    $('activity-view').hidden = true;
    $('access-view').hidden = true;
    $('api-view').hidden = true;
    $('domains-view').hidden = true;
    $('signin').hidden = false;
    $('signin-error').textContent = message || '';
  }

  async function open() {
    try {
      const [tools] = await Promise.all([json('/tools')]);
      toolInfo = tools.tools;
    } catch (e) {
      if (e.message !== 'unauthorized') showSignIn(e.message);
      return;
    }
    $('signin').hidden = true;
    $('tabs').hidden = false;
    if (isMember) {
      document.body.classList.add('member');
      // Sorts by company data or lead score aren't for members.
      for (const o of document.querySelectorAll('option[data-staff]')) o.remove();
      $('d-sort').value = 'rank';
      sortBy = 'rank';
      $('dom-q').placeholder = 'Search domain';
      $('dom-hint').textContent = 'Every domain Web Stack Atlas knows, from Tranco and Common Crawl, with its latest scan result. Scan now scans one again.';
      const coTh = document.querySelector('.results.sites thead th:nth-child(5)');
      if (coTh) coTh.textContent = 'Page title';
    }
    $('tab-access').hidden = !isAdmin;
    $('menu-access').hidden = !isAdmin;
    // Starting scans and changing lists: SuperAdmins only (the server refuses it for everyone else too).
    $('new-card').hidden = !isAdmin;
    $('jump-new').hidden = !isAdmin;
    $('upload-box').hidden = !isAdmin;
    showView();
    loadCountries();
    $('menu-signout').textContent = 'Sign out';
    $('usermenu').hidden = false;
    buildToolPicker();
    buildHow();
    await refresh();
  }

  /** The per-integration part of "How detection works", from the scanner's own fingerprints. */
  function buildHow() {
    const box = $('how-tools');
    box.replaceChildren();
    const cats = { cms: 'CMS', ssg: 'Site generators and frameworks', ecommerce: 'E-commerce', pim: 'PIM', email: 'Email', marketing: 'Marketing', support: 'Help desk and docs', docs: 'Documentation and office', design: 'Design', collaboration: 'Collaboration', developer: 'Developer tools', data: 'Data and BI', ai: 'AI', automation: 'Automation', workplace: 'Workplace (context)', frontend: 'Front-end frameworks (context)', server: 'Web servers (context)', hosting: 'Hosting (context)' };
    for (const [cat, label] of Object.entries(cats)) {
      const tools = toolInfo.filter((t) => t.category === cat);
      if (!tools.length) continue;
      box.append(h('p', { class: 'hcat' }, label));
      for (const t of tools) {
        const d = h('details', {},
          h('summary', {}, t.name, t.plugin === 'live' ? h('span', { class: 'ctx' }, '  Supertext plugin') : t.plugin === 'planned' ? h('span', { class: 'ctx' }, '  plugin planned') : null,
            t.context ? h('span', { class: 'ctx' }, '  context only') : null),
          h('ul', {}, (t.signals || []).map((s) => h('li', {}, s.where, s.pattern ? [': ', h('code', {}, s.pattern)] : null))));
        d.dataset.search = (t.name + ' ' + t.id + ' ' + (t.signals || []).map((s) => s.where + ' ' + (s.pattern || '')).join(' ')).toLowerCase();
        box.append(d);
      }
    }
  }

  function buildToolPicker() {
    const box = $('only-tools');
    box.replaceChildren();
    const cats = { cms: 'CMS', ssg: 'Site generators and frameworks', ecommerce: 'E-commerce', pim: 'PIM', email: 'Email', marketing: 'Marketing', support: 'Help desk and docs', docs: 'Documentation and office', design: 'Design', collaboration: 'Collaboration', developer: 'Developer tools', data: 'Data and BI', ai: 'AI', automation: 'Automation', workplace: 'Workplace (only when selected)', frontend: 'Front-end frameworks (only when selected)', server: 'Web servers (only when selected)', hosting: 'Hosting (only when selected)' };
    for (const [cat, label] of Object.entries(cats)) {
      box.append(h('span', { class: 'cat' }, label));
      for (const t of toolInfo.filter((x) => x.category === cat)) {
        box.append(h('label', { class: 'choice' }, h('input', { type: 'checkbox', value: t.id }), t.name));
      }
    }
  }

  // ---- The service isn't answering ----
  /** When the last successful answer came, and since when answers fail. */
  let lastOk = null;
  let failingSince = null;
  function setOnline(ok, error) {
    if (ok) {
      lastOk = new Date();
      failingSince = null;
      $('offline').hidden = true;
      return;
    }
    failingSince = failingSince || new Date();
    const t = (d) => d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
    $('offline-text').textContent = 'No answer since ' + t(failingSince) + ' (' + error + '). '
      + (lastOk ? 'What you see is from ' + t(lastOk) + ' and may be out of date. ' : '') + 'The page tries again every 10 seconds.';
    $('offline').hidden = false;
  }

  async function refresh() {
    try {
      const [l, j] = await Promise.all([json('/lists'), json('/jobs')]);
      lists = l.lists;
      known = l.known || null;
      // The New scan count goes stale when domains come in or get scanned.
      // During a run: at most every 500 domains, not at every poll (the count is a query over the whole list).
      const sig = known ? known.total + '|' + Math.floor(known.scanned / 500) : '';
      if (sig !== allCountSig) {
        // Known domains per country change with the lists, sites found with the runs (checked every 500 domains).
        const stale = (field, by) => countries.countries.some((c) => (c[field] || 0) !== ((by || {})[c.tld] || 0));
        if (known && countries && (stale('known', known.byCountry) || stale('found', known.foundByCountry))) loadCountries();
        allCountSig = sig; allCounts.clear();
      }
      jobs = j.jobs;
      setOnline(true);
    } catch (e) {
      if (e.message === 'unauthorized') return;
      // Keep asking: the service may be restarting. (Without this the page froze on its last state.)
      setOnline(false, e.message === 'Failed to fetch' ? 'no connection' : e.message);
      clearTimeout(pollTimer);
      pollTimer = setTimeout(refresh, 10000);
      return;
    }
    void checkErrors();
    renderLists();
    if (!openedLast) {
      openedLast = true;
      const last = [...jobs].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
      if (!selected && last) selected = last.id;
    }
    renderJobs();
    // The scan's results show even when no run is left in the list.
    await renderDetail();
    const busy = jobs.some((x) => ['queued', 'running', 'enriching'].includes(x.status)) || lists.some((x) => x.refresh && x.refresh.running);
    clearTimeout(pollTimer);
    pollTimer = setTimeout(refresh, busy ? 3000 : 15000);
  }

  /** A download's bar: filled to the share when the size is known, moving otherwise. */
  function progBar(share) {
    const bar = h('span');
    if (share !== null) bar.style.width = Math.max(2, share) + '%';
    return h('div', { class: share !== null ? 'prog known-size' : 'prog', 'aria-hidden': 'true' }, bar);
  }

  // ---- Views: Scans and Activity (#activity in the address) ----
  const viewName = () => {
    const v = location.hash === '#activity' ? 'activity' : location.hash === '#domains' ? 'domains' : location.hash === '#agencies' ? 'agencies' : location.hash === '#reports' ? 'reports' : location.hash === '#api' ? 'api' : location.hash === '#access' && isAdmin ? 'access' : 'scans';
    return isMember && !['scans', 'domains'].includes(v) ? 'scans' : v;
  };
  let actTimer = null;
  function showView() {
    const v = viewName();
    $('app').hidden = v !== 'scans';
    $('domains-view').hidden = v !== 'domains';
    $('agencies-view').hidden = v !== 'agencies';
    $('reports-view').hidden = v !== 'reports';
    $('activity-view').hidden = v !== 'activity';
    $('access-view').hidden = v !== 'access';
    $('api-view').hidden = v !== 'api';
    for (const a of document.querySelectorAll('#tabs .tab, .menu-nav a')) {
      if (a.dataset.view === v) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    clearTimeout(actTimer);
    if (v === 'activity') loadActivity(false);
    if (v === 'domains') { fillDomainFilters(); loadDomains(); loadCountryReport(); }
    if (v === 'access') { loadAccess(); loadRequests(); loadMembers(); }
    if (v === 'api') loadKeys();
    if (v === 'agencies') loadAgencies();
    if (v === 'reports') loadReport();
  }

  // ---- By country: known, scanned, found per country ----
  async function loadCountryReport() {
    let rep;
    try { rep = await json('/countries/report'); } catch { return; }
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 + ' %' : '');
    const cells = (r) => [
      h('td', { class: 'n', 'data-label': 'Known' }, fmt(r.known)),
      h('td', { class: 'n', 'data-label': 'Scanned' }, fmt(r.scanned), r.scanned ? h('span', { class: 'pct' }, pct(r.scanned, r.known)) : null),
      h('td', { class: 'n', 'data-label': 'Found' }, fmt(r.found)),
      h('td', { class: 'n', 'data-label': 'Hit rate' }, pct(r.found, r.scanned) || '—'),
      h('td', { class: 'n', 'data-label': 'Multilingual' }, fmt(r.multilingual)),
      h('td', { class: 'n', 'data-label': 'Leads ≥ 60' }, fmt(r.leads60)),
    ];
    $('cr-rows').replaceChildren(...rep.countries.map((r) => h('tr', {},
      h('td', {}, h('button', { type: 'button', class: 'link', title: 'Show only ' + r.name + ' below', onclick: () => {
        for (const i of $('dom-country').querySelectorAll('.langpick-list input')) i.checked = i.value === r.tld;
        countrySummary('dom-country'); domOffset = 0; loadDomains();
        $('dom-h').scrollIntoView({ block: 'start' });
      } }, r.name), h('span', { class: 'hint' }, ' .' + r.tld)),
      ...cells(r))));
    $('cr-foot').replaceChildren(h('tr', {}, h('td', {}, 'All countries'), ...cells(rep.total)));
    $('cr-total').textContent = fmt(rep.countries.length) + (rep.countries.length === 1 ? ' country' : ' countries');
  }

  // ---- Reports: the scan in figures and charts (GET /report; see store.report) ----
  /** Where each country's tile sits: [column, row] on a 9 × 8 grid, roughly its place in Europe. */
  const TILE = { is: [0, 0], no: [4, 0], se: [5, 0], fi: [6, 0], ee: [6, 1], ie: [1, 2], uk: [2, 2], dk: [4, 2], lv: [6, 2],
    nl: [3, 3], de: [4, 3], pl: [5, 3], lt: [6, 3], be: [2, 4], lu: [3, 4], cz: [4, 4], sk: [5, 4],
    fr: [2, 5], ch: [3, 5], li: [4, 5], at: [5, 5], hu: [6, 5], ro: [7, 5],
    pt: [0, 6], es: [1, 6], it: [4, 6], si: [5, 6], hr: [6, 6], bg: [7, 6], mt: [4, 7], gr: [7, 7], cy: [8, 7] };
  const METRICS = {
    found: { label: 'Sites found', value: (c) => c.found, show: (v) => fmt(v) },
    rate: { label: 'Hit rate', value: (c) => (c.scanned ? c.found / c.scanned : null), show: (v) => Math.round(v * 100) + ' %' },
    leads60: { label: 'Leads ≥ 60', value: (c) => c.leads60, show: (v) => fmt(v) },
    scannedShare: { label: 'Scanned', value: (c) => (c.known ? c.scanned / c.known : null), show: (v) => (v < 0.01 && v > 0 ? '<1' : Math.round(v * 100)) + ' %' },
    avgLangs: { label: 'Avg. languages', fromMin: true, value: (c) => (c.found >= 10 && report ? Object.values((report.langsByCountry || {})[c.tld] || {}).reduce((x, n) => x + n, 0) / c.found : null),
      show: (v) => v.toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) },
  };
  let report = null;
  let rpCountry = '';
  let rpMetric = 'found';
  let rpCat = 'main';
  let rpSort = { key: 'found', dir: -1 };
  let rpCmsMode = 'share';
  let rpLangBy = 'country';
  const pctOf = (a, b) => (b ? (Math.round((a / b) * 1000) / 10).toLocaleString('de-CH') + ' %' : '–');

  /** One shared tooltip: rows of [label, value]. Follows the pointer; for keyboard focus, sits under the mark. */
  function tipFor(el, title, rows) {
    const show = (x, y) => {
      const tip = $('rp-tip');
      tip.replaceChildren(h('strong', {}, title), ...rows.map(([a, b]) => h('div', { class: 'row' }, h('span', {}, a), h('span', {}, b))));
      tip.hidden = false;
      const w = tip.offsetWidth, ht = tip.offsetHeight;
      tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14)) + 'px';
      tip.style.top = Math.max(8, y + 16 + ht > innerHeight ? y - ht - 12 : y + 16) + 'px';
    };
    el.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
    el.addEventListener('focus', () => { const r = el.getBoundingClientRect(); show(r.left, r.bottom); });
    for (const ev of ['pointerleave', 'blur']) el.addEventListener(ev, () => { $('rp-tip').hidden = true; });
    el.setAttribute('aria-label', title + ': ' + rows.map(([a, b]) => a + ' ' + b).join(', '));
  }

  /** Horizontal bars: [{ label, n, sub?, title?, rows? }], scaled to the largest (or to opts.max). */
  function hbars(id, items, opts = {}) {
    const max = opts.max || Math.max(1, ...items.map((i) => i.n));
    $(id).replaceChildren(...(items.length ? items.map((i) => {
      const fill = h('span', { class: 'fill' });
      fill.style.width = (i.n / max) * 100 + '%';
      const row = h('div', { class: 'hbar' + (i.soft ? ' soft' : '') + (i.go ? ' go' : ''), tabindex: '0', role: i.go ? 'button' : null },
        h('span', { class: 'lab', title: i.label }, i.label), h('span', { class: 'track' }, fill),
        h('span', { class: 'val' }, fmt(i.n), i.sub ? h('span', { class: 'pct' }, i.sub) : null));
      tipFor(row, i.label, [...(i.rows || [['Sites', fmt(i.n)]]), ...(i.go ? [['Click', i.goText || 'show these sites']] : [])]);
      if (i.go) {
        row.addEventListener('click', i.go);
        row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); i.go(); } });
      }
      return row;
    }) : [h('p', { class: 'hint' }, opts.empty || 'Nothing yet.')]));
  }

  /** Columns: [{ n, x, title, rows, soft? }] with x-axis labels (every n-th, n = every). */
  function cols(id, items, every = 1) {
    const max = Math.max(1, ...items.map((i) => i.n));
    $(id).replaceChildren(...items.map((i) => {
      const fill = h('span', { class: 'fill' });
      fill.style.height = (i.n / max) * 100 + '%';
      const col = h('div', { class: 'col' + (i.soft ? ' soft' : '') + (i.go ? ' go' : ''), tabindex: '0', role: i.go ? 'button' : null }, fill);
      tipFor(col, i.title, [...i.rows, ...(i.go ? [['Click', i.goText || 'show these sites']] : [])]);
      if (i.go) {
        col.addEventListener('click', i.go);
        col.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); i.go(); } });
      }
      return col;
    }));
    const axis = h('div', { class: 'cols-x', 'aria-hidden': 'true' }, ...items.map((i, k) => h('span', {}, k % every === 0 ? i.x : '')));
    const next = $(id).nextElementSibling;
    if (next && next.classList.contains('cols-x')) next.replaceWith(axis); else $(id).after(axis);
  }

  /**
   * A heatmap table: rows × columns of counts, shown as a share of the row's total or as counts.
   * Each column on its own colour scale (the strongest shade is where that column is strongest).
   * Hovering a cell lights its row and column; a column header sorts the rows by it; a cell or
   * a row name calls back (to open the matching sites or pick the country).
   */
  const heatSort = {};
  function heatmap(o) {
    const { id, rows, cols, count, total, share } = o;
    // A column can be a measure of its own (avg. languages): { key, label, measure(rowKey), show(v), totalValue }.
    const colOf = Object.fromEntries(cols.map((c) => [c.key, c]));
    const value = (rk, ck) => {
      if (colOf[ck] && colOf[ck].measure) return colOf[ck].measure(rk);
      const n = count(rk, ck);
      return share ? (total(rk) ? n / total(rk) : 0) : n;
    };
    // Rows with few sites keep their numbers but get no colour and don't set the scale (2 sites make 100 %).
    const minTotal = o.minTotal ?? 10;
    const few = (rk) => total(rk) < minTotal;
    const colMax = {}, colMin = {};
    for (const c of cols) {
      const vals = rows.filter((r) => !few(r.key)).map((r) => value(r.key, c.key)).filter((v) => v > 0);
      colMax[c.key] = Math.max(0, ...vals);
      // A measure (an average) is scaled from its lowest to its highest value, or the differences vanish.
      colMin[c.key] = c.measure && vals.length > 1 ? Math.min(...vals) : 0;
    }
    const step = (v, ck) => {
      if (v <= 0 || !colMax[ck]) return 0;
      const span = colMax[ck] - colMin[ck];
      return span <= 0 ? 5 : Math.min(5, Math.max(1, 1 + Math.floor(((v - colMin[ck]) / span) * 5 - 1e-9)));
    };
    const show = (n, t) => (share ? (t && n ? (n / t < 0.01 ? '<1' : Math.round((n / t) * 100)) + ' %' : '–') : n ? fmt(n) : '–');
    const sortKey = heatSort[id];
    const sorted = sortKey ? [...rows].sort((a, b) => value(b.key, sortKey) - value(a.key, sortKey)) : rows;
    const table = $(id);
    const light = (td, on) => {
      table.classList.toggle('hovering', on);
      const tr = td.parentElement, k = td.cellIndex;
      tr.classList.toggle('hl', on);
      for (const row of table.rows) if (row.cells[k]) row.cells[k].classList.toggle('hl', on);
    };
    const cell = (r, c, totalRow) => {
      if (c.measure) {
        const v = totalRow ? c.totalValue : c.measure(r.key);
        const small = !totalRow && few(r.key);
        const st = totalRow || small ? 0 : step(v, c.key);
        const td = h('td', { class: 'measure ' + (totalRow ? '' : st ? 's' + st : small && v ? 'few' : 'zero') }, v ? c.show(v) : '–');
        tipFor(td, (totalRow ? o.totalLabel : r.label) + ' · ' + c.label, [[c.tipLabel || c.label, v ? c.show(v) : '–'], ['Sites', fmt(totalRow ? o.grandTotal : total(r.key))],
          ...(small ? [['Note', 'fewer than ' + minTotal + ' sites: not coloured']] : [])]);
        td.removeAttribute('aria-label');
        td.addEventListener('pointerenter', () => light(td, true));
        td.addEventListener('pointerleave', () => light(td, false));
        return td;
      }
      const n = totalRow ? o.colTotal(c.key) : count(r.key, c.key);
      const t = totalRow ? o.grandTotal : total(r.key);
      const small = !totalRow && few(r.key);
      const st = totalRow || small ? 0 : step(share ? (t ? n / t : 0) : n, c.key);
      const td = h('td', { class: totalRow ? '' : st ? 's' + st : small && n ? 'few' : 'zero' }, show(n, t));
      tipFor(td, (totalRow ? o.totalLabel : r.label) + ' · ' + c.label, [['Sites', fmt(n) + ' of ' + fmt(t)], ['Share', pctOf(n, t)],
        ...(small ? [['Note', 'fewer than ' + minTotal + ' sites: not coloured']] : []), ...(o.onCell && n ? [['Click', 'show these sites']] : [])]);
      td.removeAttribute('aria-label');
      if (o.onCell && n) { td.classList.add('go'); td.addEventListener('click', () => o.onCell(totalRow ? null : r, c)); }
      td.addEventListener('pointerenter', () => light(td, true));
      td.addEventListener('pointerleave', () => light(td, false));
      return td;
    };
    const head = h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, o.corner),
      ...cols.map((c) => h('th', { scope: 'col', class: 'sortable' + (c.measure ? ' measure' : ''), tabindex: '0', title: 'Sort by ' + c.label, 'aria-sort': sortKey === c.key ? 'descending' : null,
        onclick: () => { heatSort[id] = sortKey === c.key ? null : c.key; o.redraw(); },
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.click(); } } }, c.label + (sortKey === c.key ? ' ↓' : '')))));
    const totalRow = h('tr', { class: 'total' }, h('th', { scope: 'row' }, o.totalLabel), ...cols.map((c) => cell(null, c, true)));
    const body = h('tbody', {}, totalRow, ...sorted.map((r) => h('tr', { class: r.on ? 'on' : '' },
      h('th', { scope: 'row' }, o.onRow ? h('button', { type: 'button', class: 'link', onclick: () => o.onRow(r) }, r.label) : r.label, r.sub ? h('span', { class: 'hint' }, r.sub) : null),
      ...cols.map((c) => cell(r, c, false)))));
    table.replaceChildren(head, body);
    $(o.legend).replaceChildren(h('span', {}, 'Each column on its own scale:'), h('span', { class: 'sw s0' }), h('span', {}, 'none'),
      h('span', {}, 'low'), ...[1, 2, 3, 4, 5].map((k) => h('span', { class: 'sw s' + k })), h('span', {}, 'highest in the column' + (cols.some((c) => c.measure) ? ' (averages: lowest to highest)' : '') + '.'),
      h('span', {}, 'Rows under ' + minTotal + ' sites: not coloured.'));
  }

  function renderHeat(r, all) {
    for (const b of $('rp-cms-mode').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.mode === rpCmsMode));
    const byC = r.toolsByCountry || {};
    const totals = {};
    // WPML and Polylang are WordPress plugins, not CMS of their own.
    // Site generators and frameworks (Hugo, Next.js, …) count too: they are what the site is built with.
    const isCms = (t) => (r.categories[t] === 'cms' || r.categories[t] === 'ssg') && !t.startsWith('wordpress-');
    for (const m of Object.values(byC)) for (const [t, n] of Object.entries(m)) if (isCms(t)) totals[t] = (totals[t] || 0) + n;
    const cms = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([t]) => t);
    const rows = all.filter((c) => c.found > 0).sort((a, b) => b.found - a.found);
    if (!cms.length || !rows.length) {
      $('rp-heat').replaceChildren(h('tbody', {}, h('tr', {}, h('td', { class: 'zero' }, 'No sites found yet.'))));
      $('rp-heat-legend').replaceChildren();
      return;
    }
    const share = rpCmsMode === 'share';
    heatmap({ id: 'rp-heat', legend: 'rp-heat-legend', share, corner: 'Country', totalLabel: 'All countries',
      rows: rows.map((c) => ({ key: c.tld, label: c.name, sub: fmt(c.found), on: c.tld === rpCountry })),
      cols: cms.map((t) => ({ key: t, label: toolName(t) })),
      count: (tld, t) => (byC[tld] || {})[t] || 0, total: (tld) => (all.find((c) => c.tld === tld) || {}).found || 0,
      colTotal: (t) => totals[t] || 0, grandTotal: rows.reduce((x, c) => x + c.found, 0),
      onCell: (row, col) => openResults({ tool: col.key, country: row ? row.key : '' }),
      onRow: (row) => { rpCountry = rpCountry === row.key ? '' : row.key; loadReport(); },
      redraw: () => renderHeat(report, report.byCountry) });
    $('rp-cms-hint').textContent = share
      ? "Share of each country's sites found that run the CMS, so small and large countries compare. The strongest shade marks where a CMS is strongest. Click a cell for those sites, a column to sort, a country to pick it."
      : 'Sites found per country and CMS. Click a cell for those sites, a column to sort, a country to pick it.';
  }

  /** Languages per country, or per CMS (of the picked country, if one is picked). */
  function renderLangHeat(r, all) {
    for (const b of $('rp-lh-mode').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.mode === rpLangBy));
    const byCountry = rpLangBy === 'country';
    const src = byCountry ? r.langsByCountry || {} : r.langsByTool || {};
    const langTotals = {};
    for (const m of Object.values(src)) for (const [l, n] of Object.entries(m)) langTotals[l] = (langTotals[l] || 0) + n;
    const langs = Object.entries(langTotals).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([l]) => l);
    let rows, total;
    if (byCountry) {
      rows = all.filter((c) => c.found > 0).sort((a, b) => b.found - a.found).map((c) => ({ key: c.tld, label: c.name, sub: fmt(c.found), on: c.tld === rpCountry }));
      total = (tld) => (all.find((c) => c.tld === tld) || {}).found || 0;
    } else {
      const isCms = (t) => ['cms', 'ecommerce', 'pim'].includes(r.categories[t]) && !t.startsWith('wordpress-');
      const tools = Object.entries(r.tools).filter(([t]) => isCms(t)).sort((a, b) => b[1] - a[1]).slice(0, 12);
      rows = tools.map(([t, n]) => ({ key: t, label: toolName(t), sub: fmt(n) }));
      total = (t) => r.tools[t] || 0;
    }
    if (!langs.length || !rows.length) {
      $('rp-lheat').replaceChildren(h('tbody', {}, h('tr', {}, h('td', { class: 'zero' }, 'No sites found yet.'))));
      $('rp-lheat-legend').replaceChildren();
      return;
    }
    const grand = rows.reduce((x, row) => x + total(row.key), 0);
    // Avg. languages per site: language mentions / sites (a site with none detected counts 0).
    const mentions = (rk) => Object.values(src[rk] || {}).reduce((x, n) => x + n, 0);
    const avg = (rk) => (total(rk) ? mentions(rk) / total(rk) : 0);
    const avgAll = grand ? rows.reduce((x, row) => x + mentions(row.key), 0) / grand : 0;
    const avgCol = { key: '_avg', label: 'Avg. languages', tipLabel: 'Languages per site, on average', measure: avg, totalValue: avgAll,
      show: (v) => v.toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) };
    heatmap({ id: 'rp-lheat', legend: 'rp-lheat-legend', share: true, corner: byCountry ? 'Country' : 'System',
      totalLabel: byCountry ? 'All countries' : 'These systems',
      rows, cols: [avgCol, ...langs.map((l) => ({ key: l, label: langName(l) }))],
      count: (rk, l) => (src[rk] || {})[l] || 0, total,
      colTotal: (l) => rows.reduce((x, row) => x + ((src[row.key] || {})[l] || 0), 0), grandTotal: grand,
      onCell: (row, col) => openResults(byCountry ? { lang: col.key, country: row ? row.key : '' } : { lang: col.key, tool: row ? row.key : '', country: rpCountry }),
      onRow: byCountry ? (row) => { rpCountry = rpCountry === row.key ? '' : row.key; loadReport(); } : (row) => openResults({ tool: row.key, country: rpCountry }),
      redraw: () => renderLangHeat(report, report.byCountry) });
    $('rp-lh-hint').textContent = byCountry
      ? "Avg. languages per site, then the share of each country's sites found in each language (a site can have several). Click Avg. languages to put the most multilingual countries first, a cell for those sites, a country to pick it."
      : 'Avg. languages per site, then the share of each system’s sites in each language' + (rpCountry ? ', in ' + countryName(rpCountry) : '') + ' (a site can have several). Click a column to sort, a cell for those sites.';
  }

  /** Opens the Results list with these filters (from a click on a chart). */
  function setPicked(id, values, label) {
    const list = $(id).querySelector('.langpick-list');
    for (const i of list.querySelectorAll('input')) i.checked = values.includes(i.value);
    for (const v of values) if (![...list.querySelectorAll('input')].some((i) => i.value === v))
      list.append(h('label', { class: 'choice' }, h('input', { type: 'checkbox', value: v, checked: true }), h('span', {}, label(v))));
  }
  function openResults(o) {
    filter = o.tool || null; catFilter = ''; agencyFilter = o.agency || null; offset = 0;
    $('d-q').value = '';
    $('d-langs').value = o.minLangs ? String(o.minLangs) : '';
    $('d-minscore').value = o.minScore !== undefined ? String(o.minScore) : '';
    setPicked('d-country', o.country ? [o.country] : [], countryName);
    countrySummary('d-country');
    setPicked('d-lang', o.lang ? [o.lang] : [], langName);
    langSummary('d-lang');
    if (viewName() !== 'scans') location.hash = '#scans';
    renderDetail();
    setTimeout(() => $('results-card').scrollIntoView({ block: 'start' }), 60);
  }

  // Only the newest request draws: a slower, older answer (another depth or country) must not
  // overwrite it, or the charts show one depth while Compare names another.
  let reportSeq = 0;
  async function loadReport() {
    let data, ag;
    const seq = ++reportSeq;
    const q = rpCountry ? 'country=' + rpCountry : '';
    const depth = $('rp-depth').value;
    const rq = [q, depth ? 'depth=' + depth : ''].filter(Boolean).join('&');
    try { [data, ag] = await Promise.all([json('/report' + (rq ? '?' + rq : '')), json('/agencies?limit=8' + (q ? '&' + q : ''))]); } catch (err) {
      // Say so: the charts below still show the previous answer, which may be another depth.
      if (seq === reportSeq) $('rp-scope-text').textContent = "The report didn't load (" + ((err && err.message) || 'error') + '). The charts below are still the previous ones; change Compare or reload to try again.';
      return;
    }
    if (seq !== reportSeq) return;
    report = data;
    report.topAgencies = ag.agencies;
    renderReport();
  }

  function renderReport() {
    const r = report;
    const all = r.byCountry;
    const scope = rpCountry ? all.filter((c) => c.tld === rpCountry) : all;
    const sum = (k) => scope.reduce((t, c) => t + c[k], 0);
    const known = sum('known'), scanned = sum('scanned'), found = sum('found'), leads = sum('leads60');
    const name = rpCountry ? (all.find((c) => c.tld === rpCountry) || {}).name || rpCountry : '';
    $('rp-scope').hidden = !rpCountry;
    $('rp-scope').textContent = name;
    $('rp-all').hidden = !rpCountry;
    const depthText = r.depth ? ' Only each country\u2019s best ranked ' + fmt(r.depth) + ' known domains, so countries compare at the same depth (top agencies count all sites).' : '';
    $('rp-scope-text').textContent = (rpCountry ? name + ' (.' + rpCountry + '). The charts below show only its sites.' : 'All countries. Pick a country on the map to see its numbers.') + depthText;

    // Figures
    const fig = (label, value, sub) => h('div', {}, h('dt', {}, label), h('dd', {}, value, sub ? h('span', { class: 'sub' }, sub) : null));
    $('rp-figures').replaceChildren(
      fig('Known domains', fmt(known), rpCountry ? '' : fmt(all.length) + ' countries'),
      fig('Scanned', fmt(scanned), pctOf(scanned, known) + ' of known'),
      fig('Sites found', fmt(found), 'hit rate ' + pctOf(found, scanned)),
      fig('Leads ≥ 60', fmt(leads), pctOf(leads, found) + ' of sites found'),
      fig('Agencies', fmt(r.agencies), 'credited on the sites found'));

    // Map
    const m = METRICS[rpMetric];
    const values = all.map((c) => m.value(c)).filter((v) => v !== null && v > 0);
    const max = Math.max(0, ...values);
    const min = m.fromMin && values.length > 1 ? Math.min(...values) : 0;
    const step = (v) => {
      if (v === null || v <= 0 || !max) return 0;
      return max - min <= 0 ? 5 : Math.min(5, Math.max(1, 1 + Math.floor(((v - min) / (max - min)) * 5 - 1e-9)));
    };
    for (const b of $('rp-metric').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.metric === rpMetric));
    const zero = (tld) => ({ tld, name: countryName(tld), known: 0, scanned: 0, found: 0, multilingual: 0, leads60: 0 });
    const tiles = Object.keys(TILE).map((tld) => all.find((c) => c.tld === tld) || zero(tld)).map((c) => {
      const v = m.value(c);
      const s = step(v);
      const btn = h('button', { type: 'button', class: (s ? 's' + s : '') + (rpCountry && rpCountry !== c.tld ? ' off' : ''), 'aria-pressed': String(rpCountry === c.tld),
        onclick: () => { rpCountry = rpCountry === c.tld ? '' : c.tld; loadReport(); } },
        h('span', { class: 'code' }, c.tld), h('span', { class: 'v' }, v === null ? '–' : m.show(v)));
      btn.style.gridColumn = String(TILE[c.tld][0] + 1);
      btn.style.gridRow = String(TILE[c.tld][1] + 1);
      const al = METRICS.avgLangs.value(c);
      tipFor(btn, c.name, [['Known', fmt(c.known)], ['Scanned', fmt(c.scanned) + ' (' + pctOf(c.scanned, c.known) + ')'], ['Sites found', fmt(c.found)], ['Hit rate', pctOf(c.found, c.scanned)], ['Multilingual', fmt(c.multilingual)], ['Avg. languages', al ? METRICS.avgLangs.show(al) : '–'], ['Leads ≥ 60', fmt(c.leads60)]]);
      return btn;
    });
    $('rp-map').replaceChildren(...tiles);
    $('rp-legend').replaceChildren(h('span', {}, m.label + ':'), h('span', { class: 'sw s0' }), h('span', {}, 'none'),
      ...[1, 2, 3, 4, 5].map((k) => h('span', { class: 'sw s' + k })),
      h('span', {}, (m.fromMin && min ? 'from ' + m.show(min) + ' ' : '') + 'up to ' + (max ? m.show(max) : '–')));

    // CMS by country (every country, whatever is picked; the picked one is outlined)
    renderHeat(r, all);
    renderLangHeat(r, all);

    // Funnel
    const stepsF = [['Known domains', known], ['Scanned', scanned], ['Sites found', found], ['Leads ≥ 60', leads]];
    const funnelGo = [() => { location.hash = '#domains'; }, () => { location.hash = '#domains'; }, () => openResults({ country: rpCountry }), () => openResults({ country: rpCountry, minScore: 60 })];
    hbars('rp-funnel', stepsF.map(([label, n], k) => ({ label, n, sub: k ? pctOf(n, stepsF[k - 1][1]) : '', soft: k === 0, go: funnelGo[k], goText: k < 2 ? 'open the Domains tab' : 'show these sites',
      rows: [['Count', fmt(n)], ...(k ? [['Of ' + stepsF[k - 1][0].toLowerCase(), pctOf(n, stepsF[k - 1][1])]] : [])] })));

    // Integrations
    for (const b of $('rp-cat').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.cat === rpCat));
    const main = new Set(['cms', 'ecommerce', 'pim']);
    const tools = Object.entries(r.tools).filter(([t]) => r.categories[t] !== 'translation' && (rpCat === 'all' || main.has(r.categories[t])))
      .sort((a, b) => b[1] - a[1]).slice(0, 12);
    hbars('rp-tools', tools.map(([t, n]) => ({ label: toolName(t), n, sub: pctOf(n, r.found), go: () => openResults({ tool: t, country: rpCountry }), rows: [['Sites', fmt(n)], ['Share of sites found', pctOf(n, r.found)]] })), { empty: 'No sites found yet.' });

    // Lead bands
    cols('rp-leads', r.leadBands.map((n, k) => ({ n, x: String(k * 10), soft: k < 6, go: () => openResults({ country: rpCountry, minScore: k * 10 }), goText: 'show sites with ' + k * 10 + ' or more', title: 'Score ' + k * 10 + '–' + (k === 9 ? 100 : k * 10 + 9),
      rows: [['Sites', fmt(n)], ['Share', pctOf(n, r.found)]] })));

    // Competitors
    const comp = Object.entries(r.tools).filter(([t]) => r.categories[t] === 'translation' || t === 'wordpress-wpml' || t === 'wordpress-polylang').sort((a, b) => b[1] - a[1]);
    hbars('rp-comp', comp.map(([t, n]) => ({ label: toolName(t), n, go: () => openResults({ tool: t, country: rpCountry }), soft: t === 'wordpress-wpml' || t === 'wordpress-polylang',
      rows: [['Sites', fmt(n)], ['Share of sites found', pctOf(n, r.found)], ...(t === 'wordpress-wpml' || t === 'wordpress-polylang' ? [['Supertext', 'has a plugin for it']] : [])] })),
      { empty: 'None yet: competitors are detected on sites scanned since 14 November 2026.' });

    // Languages
    const lc = ['Not detected', '1 language', '2 languages', '3 languages', '4 or more'];
    hbars('rp-langcount', r.langCounts.map((n, k) => ({ label: lc[k], n, sub: pctOf(n, r.found), soft: k < 2,
      go: k >= 2 ? () => openResults({ country: rpCountry, minLangs: k }) : undefined, goText: 'show sites in ' + k + ' or more languages', rows: [['Sites', fmt(n)], ['Share', pctOf(n, r.found)]] })));
    hbars('rp-langs', r.languages.slice(0, 8).map((x) => ({ label: langName(x.lang), n: x.n, sub: pctOf(x.n, r.found), go: () => openResults({ lang: x.lang, country: rpCountry }), rows: [['Sites', fmt(x.n)], ['Share of sites found', pctOf(x.n, r.found)]] })));

    // Agencies
    hbars('rp-ag', (r.topAgencies || []).map((a) => ({ label: a.name, n: a.sites, go: () => openResults({ agency: { key: a.key, name: a.name }, country: rpCountry }),
      rows: [['Sites found', fmt(a.sites)], ['Multilingual', fmt(a.multilingual)], ['Best lead', String(a.topScore)], ...(a.url ? [['Website', a.url]] : [])] })),
      { empty: 'None yet: agencies are read on sites scanned since 14 November 2026.' });

    // Days: every day of the last 60, zero where none.
    const byDay = new Map(r.perDay.map((d) => [d.day, d.n]));
    const days = [];
    const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' });
    const label = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'numeric', timeZone: 'Europe/Zurich' });
    for (let k = 59; k >= 0; k--) { const d = new Date(Date.now() - k * 86400000); const key = dayKey.format(d); days.push({ n: byDay.get(key) || 0, x: label.format(d), title: new Intl.DateTimeFormat('de-CH', { dateStyle: 'full', timeZone: 'Europe/Zurich' }).format(d), rows: [['Sites found', fmt(byDay.get(key) || 0)]] }); }
    cols('rp-days', days, innerWidth < 700 ? 15 : 7);

    // Table (the same numbers, sortable)
    const colsT = [['name', 'Country'], ['known', 'Known'], ['scanned', 'Scanned'], ['found', 'Sites found'], ['rate', 'Hit rate'], ['multilingual', 'Multilingual'], ['leads60', 'Leads ≥ 60']];
    const val = (c, k) => (k === 'rate' ? (c.scanned ? c.found / c.scanned : -1) : k === 'name' ? c.name : c[k]);
    $('rp-table-head').replaceChildren(...colsT.map(([k, t]) => h('th', { class: k === 'name' ? '' : 'n', scope: 'col', tabindex: '0',
      'aria-sort': rpSort.key === k ? (rpSort.dir > 0 ? 'ascending' : 'descending') : null,
      onclick: () => { rpSort = { key: k, dir: rpSort.key === k ? -rpSort.dir : k === 'name' ? 1 : -1 }; renderReport(); },
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.click(); } } }, t + (rpSort.key === k ? (rpSort.dir > 0 ? ' ↑' : ' ↓') : ''))));
    const sorted = [...all].sort((a, b) => { const x = val(a, rpSort.key), y = val(b, rpSort.key); return (x < y ? -1 : x > y ? 1 : 0) * rpSort.dir; });
    $('rp-table').replaceChildren(...sorted.map((c) => h('tr', { class: c.tld === rpCountry ? 'on' : '' },
      h('td', {}, h('button', { type: 'button', class: 'link', onclick: () => { rpCountry = rpCountry === c.tld ? '' : c.tld; loadReport(); scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } }, c.name), h('span', { class: 'hint' }, ' .' + c.tld)),
      h('td', { class: 'n', 'data-label': 'Known' }, fmt(c.known)),
      h('td', { class: 'n', 'data-label': 'Scanned' }, fmt(c.scanned)),
      h('td', { class: 'n', 'data-label': 'Found' }, fmt(c.found)),
      h('td', { class: 'n', 'data-label': 'Hit rate' }, pctOf(c.found, c.scanned)),
      h('td', { class: 'n', 'data-label': 'Multilingual' }, fmt(c.multilingual)),
      h('td', { class: 'n', 'data-label': 'Leads ≥ 60' }, fmt(c.leads60)))));
    $('rp-at').textContent = 'As of ' + when(r.at) + ' (refreshed at most once a minute).';
  }

  // ---- Agencies: who built the sites found ----
  const AG_PAGE = 50;
  let agOffset = 0;
  /** The System choices: the CMS, shops and PIMs among the sites found, most used first (from /report, kept a minute). */
  let agToolsFilled = false;
  async function fillAgencyTools() {
    if (agToolsFilled) return;
    let r;
    try { r = await json('/report'); } catch { return; }
    agToolsFilled = true;
    const keep = $('ag-tool').value;
    const groups = [['cms', 'CMS'], ['ecommerce', 'Shop'], ['pim', 'PIM']];
    const opts = groups.map(([cat, label]) => {
      const tools = Object.entries(r.tools).filter(([t]) => r.categories[t] === cat && !t.startsWith('wordpress-')).sort((a, b) => b[1] - a[1]);
      return tools.length ? h('optgroup', { label }, ...tools.map(([t, n]) => h('option', { value: t }, toolName(t) + ' (' + fmt(n) + ' sites)'))) : null;
    }).filter(Boolean);
    $('ag-tool').replaceChildren(h('option', { value: '' }, 'Every system'), ...opts);
    $('ag-tool').value = keep;
  }

  async function loadAgencies() {
    const q = $('ag-q').value.trim();
    let page;
    const tool = $('ag-tool').value;
    fillAgencyTools();
    try { page = await json('/agencies?limit=' + AG_PAGE + '&offset=' + agOffset + (q ? '&q=' + encodeURIComponent(q) : '') + (tool ? '&tool=' + encodeURIComponent(tool) : '') + countryQuery('ag-country')); } catch { return; }
    $('ag-total').textContent = page.total ? fmt(page.total) + (page.total === 1 ? ' agency' : ' agencies') : '';
    const rows = page.agencies.map((a) => {
      const tools = Object.entries(a.tools).sort((x, y) => y[1] - x[1]).slice(0, 4);
      return h('tr', {},
        h('td', { class: 'ag' },
          h('div', { class: 'name' }, a.name),
          a.url ? h('div', { class: 'hint' }, h('a', { href: 'https://' + a.url + '/', target: '_blank', rel: 'noopener noreferrer' }, a.url)) : null,
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => ($('ag-tool').value ? openResults({ agency: { key: a.key, name: a.name }, tool: $('ag-tool').value }) : showAgency(a.key, a.name)) },
            a.sites === 1 ? 'Show its site' : 'Show its ' + fmt(a.sites) + ' sites')),
        h('td', { class: 'n', 'data-label': 'Sites' }, fmt(a.sites)),
        h('td', { class: 'n', 'data-label': 'Multilingual' }, fmt(a.multilingual)),
        h('td', { class: 'n', 'data-label': 'Best lead' }, h('span', { class: 'score' + (a.topScore >= 60 ? ' hi' : a.topScore >= 35 ? ' mid' : '') }, String(a.topScore))),
        h('td', {}, tools.length ? h('div', { class: 'chips' }, ...tools.map(([id, n]) => h('span', { class: 'chip' }, toolName(id) + (n > 1 ? ' ' + fmt(n) : '')))) : null),
        h('td', { class: 'ex' }, ...a.examples.flatMap((d, i) => [i ? ', ' : '', h('a', { href: 'https://' + d + '/', target: '_blank', rel: 'noopener noreferrer' }, d)])));
    });
    $('ag-rows').replaceChildren(...rows);
    $('ag-empty').hidden = rows.length > 0;
    $('ag-empty').textContent = tool ? 'No agency credited on ' + toolName(tool) + ' sites' + (q ? ' with “' + q + '”' : '') + '.' : q ? 'No agency with “' + q + '”.' : 'No agency credited yet. Agencies are read when a site is scanned: run a batch, or use Scan now on the Domains tab.';
    $('ag-range').textContent = page.total ? fmt(agOffset + 1) + '–' + fmt(Math.min(agOffset + AG_PAGE, page.total)) + ' of ' + fmt(page.total) : '';
    $('ag-prev').disabled = agOffset === 0;
    $('ag-next').disabled = agOffset + AG_PAGE >= page.total;
  }

  // ---- Members (signed up by e-mail), on the Access tab ----
  async function loadMembers() {
    $('mem-error').textContent = '';
    try { renderMembers(await (await api('/access/members')).json()); }
    catch (e) { if (e.message !== 'unauthorized') $('mem-error').textContent = e.message; }
  }
  function renderMembers(data) {
    $('mem-note').textContent = (data.emailSignIn ? '' : 'E-mail isn’t set up, so nobody can sign up right now. ') + fmt(data.total) + (data.total === 1 ? ' member' : ' members') + '.';
    const items = data.members.map((m) => h('li', {},
      h('div', { class: 'body' }, h('span', { class: 'name' }, m.email + (m.blockedAt ? ' (blocked)' : '')),
        h('span', { class: 'sub' }, 'Signed up ' + when(m.createdAt) + (m.lastSignInAt ? ' · last signed in ' + when(m.lastSignInAt) : ''))),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm' + (m.blockedAt ? '' : ' btn-danger'), 'aria-label': (m.blockedAt ? 'Unblock ' : 'Block ') + m.email, onclick: async () => {
        if (!m.blockedAt && !confirm('Block ' + m.email + '? They are signed out at once and get no more sign-in links.')) return;
        try { renderMembers(await (await api('/access/members/' + (m.blockedAt ? 'unblock' : 'block'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entry: m.email }) })).json()); }
        catch (e) { if (e.message !== 'unauthorized') $('mem-error').textContent = e.message; }
      } }, m.blockedAt ? 'Unblock' : 'Block')));
    $('mem-list').replaceChildren(...(items.length ? items : [h('li', { class: 'hint' }, 'Nobody has signed up yet.')]));
  }

  // ---- Scan a website (everyone signed in; members a few an hour) ----
  $('sc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('sc-form').querySelector('button');
    btn.disabled = true;
    $('sc-msg').textContent = 'Scanning… this takes a few seconds, sometimes a minute.';
    $('sc-result').replaceChildren();
    try {
      const r = await (await api('/scan-site', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ domain: $('sc-domain').value }) })).json();
      $('sc-msg').textContent = r.domain + (r.found ? '' : ': none of the systems Web Stack Atlas knows were found') + (r.stored ? ' (saved to the list)' : ' (not on the lists, not saved)') + '.';
      const shownSys = r.systems.filter((x) => !x.contextOnly).concat(r.systems.filter((x) => x.contextOnly));
      const blocked = r.systems.some((x) => x.id === 'cloudflare-bot-check');
      $('sc-result').replaceChildren(
        blocked ? h('p', { class: 'sc-blocked' }, 'Cloudflare’s bot check stopped the scanner on this site, so the page itself couldn’t be read: only DNS signals count, and the CMS, languages and title may be missing.') : '',
        r.title ? h('p', { class: 'hint' }, r.title) : '',
        r.languages && r.languages.length ? h('p', {}, 'Languages: ' + r.languages.map(langName).join(', ')) : '',
        h('ul', { class: 'sc-sys' }, shownSys.map((x) => h('li', {},
          h('div', {}, h('strong', {}, x.name), ' ', h('span', { class: 'cat' }, x.categoryName + (x.contextOnly ? ', context' : '') + (x.plugin === 'live' ? ' · Supertext plugin' : x.plugin === 'planned' ? ' · plugin planned' : ''))),
          (x.evidence || []).slice(0, 2).map((ev) => h('div', { class: 'ev' }, ev))))));
    } catch (err) {
      if (err.message !== 'unauthorized') $('sc-msg').textContent = err.message;
    }
    btn.disabled = false;
  });

  // ---- Sign in by e-mail (the sign-in screen) ----
  $('signin-email').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('signin-email-msg');
    msg.textContent = 'Sending…';
    try {
      const res = await fetch('/auth/email/start', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Web-Stack-Atlas-UI': '1' }, body: JSON.stringify({ email: $('signin-email-addr').value }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data.error && data.error.message) || 'That didn’t work. Try again.');
      msg.textContent = 'Check your inbox: the link works once, for 15 minutes.';
    } catch (err) { msg.textContent = err.message; }
  });

  // ---- API keys: everyone manages their own; SuperAdmins also see everyone's ----
  async function loadKeys() {
    $('key-error').textContent = '';
    try { renderKeys(await (await api('/keys')).json()); }
    catch (e) { if (e.message !== 'unauthorized') $('key-error').textContent = e.message; }
  }
  function keyItem(k, showOwner, superAdmin) {
    const expired = Date.parse(k.expiresAt) <= Date.now();
    const sub = (showOwner ? (k.owner.name || k.owner.email || 'Someone') + ' · ' : '') + k.prefix + '… · created ' + when(k.createdAt)
      + ' · ' + (expired ? 'expired ' : 'expires ') + when(k.expiresAt) + ' · ' + (k.lastUsedAt ? 'last used ' + when(k.lastUsedAt) : 'never used');
    return h('li', {},
      h('div', { class: 'body' }, h('span', { class: 'name' }, k.name + (expired ? ' (expired)' : '')), k.canRun || k.unlimited ? h('span', { class: 'sub key-runs' }, [k.canRun ? 'May start and stop scans' : '', k.unlimited ? 'No hourly limit' : ''].filter(Boolean).join(' · ')) : null, h('span', { class: 'sub' }, sub)),
      h('div', { class: 'key-actions' },
        superAdmin ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': (k.unlimited ? 'Put the hourly limit back on ' : 'Remove the hourly limit of ') + k.name, onclick: () => setUnlimited(k.id, !k.unlimited) }, k.unlimited ? 'Limit hourly' : 'No hourly limit') : null,
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-danger', 'aria-label': 'Revoke ' + k.name, onclick: () => {
          if (confirm('Revoke the key “' + k.name + '”? Scripts using it stop working at once.')) revokeKey(k.id);
        } }, 'Revoke')));
  }
  function renderKeys(data) {
    const mine = data.keys.map((k) => keyItem(k, false, Boolean(data.all)));
    $('key-list').replaceChildren(...(mine.length ? mine : [h('li', { class: 'hint' }, 'No keys yet. Create one above.')]));
    $('keys-all-card').hidden = !data.all;
    $('key-run-wrap').hidden = !data.all;
    $('key-unlimited-wrap').hidden = !data.all;
    if (data.all) {
      const all = data.all.map((k) => keyItem(k, true, true));
      $('key-all').replaceChildren(...(all.length ? all : [h('li', { class: 'hint' }, 'Nobody has a key yet.')]));
    }
  }
  async function setUnlimited(id, unlimited) {
    $('key-error').textContent = '';
    try { renderKeys(await (await api('/keys/limit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, unlimited }) })).json()); }
    catch (e) { if (e.message !== 'unauthorized') $('key-error').textContent = e.message; }
  }
  async function revokeKey(id) {
    $('key-error').textContent = '';
    try { renderKeys(await (await api('/keys/revoke', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })).json()); }
    catch (e) { if (e.message !== 'unauthorized') $('key-error').textContent = e.message; }
  }
  $('key-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('key-error').textContent = '';
    try {
      const data = await (await api('/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: $('key-name').value, days: Number($('key-days').value), ...($('key-run').checked && !$('key-run-wrap').hidden ? { canRun: true } : {}), ...($('key-unlimited').checked && !$('key-unlimited-wrap').hidden ? { unlimited: true } : {}) }) })).json();
      $('key-value').textContent = data.key;
      $('key-new').hidden = false;
      $('key-copy').textContent = 'Copy';
      $('key-name').value = '';
      $('key-run').checked = false;
      $('key-unlimited').checked = false;
      renderKeys(data);
    } catch (err) {
      if (err.message !== 'unauthorized') $('key-error').textContent = err.message;
    }
  });
  $('key-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('key-value').textContent);
      $('key-copy').textContent = 'Copied';
    } catch {
      $('key-copy').textContent = 'Select and copy it';
    }
  });

  // ---- Access: who else can sign in (administrators only) ----
  async function loadAccess() {
    $('acc-error').textContent = '';
    try { renderAccess(await (await api('/access')).json()); }
    catch (e) { if (e.message !== 'unauthorized') $('acc-error').textContent = e.message; }
  }
  // ---- Access requests from the public page ----
  async function loadRequests() {
    $('req-error').textContent = '';
    try { renderRequests(await (await api('/access/requests')).json()); }
    catch (e) { if (e.message !== 'unauthorized') $('req-error').textContent = e.message; }
  }
  async function decideRequest(what, id) {
    $('req-error').textContent = '';
    try {
      const data = await (await api('/access/requests/' + what, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })).json();
      renderRequests(data);
      if (data.entries) loadAccess();
    } catch (e) {
      if (e.message !== 'unauthorized') $('req-error').textContent = e.message;
      loadRequests();
    }
  }
  function renderRequests(data) {
    $('req-mail').textContent = data.mail ? 'New requests are also sent by e-mail.' : 'E-mail isn’t set up (MAIL_SENDGRID_API_KEY, MAIL_FROM, ACCESS_REQUEST_MAIL_TO), so new requests only show up here.';
    const items = data.requests.map((r) => h('li', {},
      h('div', { class: 'body' },
        h('span', { class: 'name' }, r.name + (r.company ? ', ' + r.company : '')),
        h('span', { class: 'sub' }, r.email),
        h('span', { class: 'sub' }, 'Asked ' + when(r.createdAt)),
        r.message ? h('span', { class: 'sub' }, r.message) : null),
      h('span', { class: 'req-actions' },
        h('button', { type: 'button', class: 'btn btn-primary btn-sm', 'aria-label': 'Approve ' + r.email, onclick: () => decideRequest('approve', r.id) }, 'Approve'),
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-danger', 'aria-label': 'Reject ' + r.email, onclick: () => {
          if (confirm('Reject the request from ' + r.email + '? They aren’t told.')) decideRequest('reject', r.id);
        } }, 'Reject'))));
    $('req-list').replaceChildren(...(items.length ? items : [h('li', { class: 'hint' }, 'No open requests.')]));
  }
  async function changeAccess(path, entry) {
    $('acc-error').textContent = '';
    try {
      renderAccess(await (await api('/access' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entry }) })).json());
      return true;
    } catch (e) {
      if (e.message !== 'unauthorized') $('acc-error').textContent = e.message;
      return false;
    }
  }
  function renderAccess(data) {
    const row = (name, sub, side) => h('li', {}, h('div', { class: 'body' }, h('span', { class: 'name' }, name), h('span', { class: 'sub' }, sub)), side || null);
    const who = (entry) => (entry.startsWith('@') ? 'Everyone with an address at ' + entry.slice(1) : 'This address');
    const roleName = (r) => (r === 'superadmin' ? 'SuperAdmin' : r.charAt(0).toUpperCase() + r.slice(1));
    const fixed = (data.settings.superAdminRoles || []).map((r) => row('Role ' + roleName(r), 'Everyone with this role: may also start scans, change lists and this list'))
      .concat(data.settings.roles.map((r) => row('Role ' + roleName(r), 'Everyone with this role at the Person Service: looks')))
      .concat(data.settings.emails.map((e) => row(e, who(e) + ' (TOOLBOX_OIDC_ALLOWED_EMAILS)')));
    $('acc-settings').replaceChildren(...(fixed.length ? fixed : [h('li', { class: 'hint' }, 'Nothing set.')]));
    $('acc-note').hidden = data.signIn;
    const items = data.entries.map((e) => row(e.entry, who(e.entry) + ' · added ' + (e.addedBy ? 'by ' + e.addedBy + ', ' : '') + when(e.addedAt),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-danger', 'aria-label': 'Remove ' + e.entry, onclick: () => {
        if (confirm('Remove ' + e.entry + '? ' + (e.entry.startsWith('@') ? 'People with an address there' : 'This person') + ' can no longer sign in, unless they have the role.')) changeAccess('/remove', e.entry);
      } }, 'Remove')));
    $('acc-list').replaceChildren(...(items.length ? items : [h('li', { class: 'hint' }, 'Nobody else yet. Add an address or a domain above.')]));
  }

  // ---- Domains: the permanent list with each domain's latest result ----
  const DOM_PAGE = 100;
  let domOffset = 0;
  let domTotal = 0;
  let domSeq = 0;
  let domSearchTimer = null;
  const SOURCE_NAMES = { tranco: 'Tranco', commoncrawl: 'Common Crawl' };
  const sourceName = (s) => SOURCE_NAMES[s] || ((lists.find((l) => l.id === s) || {}).name) || (s.startsWith('upload-') ? 'Upload' : s);

  /** The filters as a query string (the page, paging and the CSV use the same). */
  function domQuery(paging) {
    const p = new URLSearchParams();
    const q = $('dom-q').value.trim();
    if (q) p.set('q', q);
    if ($('dom-source').value) p.set('source', $('dom-source').value);
    if ($('dom-scanned').value) p.set('scanned', $('dom-scanned').value);
    const t = $('dom-tool').value;
    if (t.startsWith('plugin:')) p.set('plugin', t.slice(7));
    else if (t) p.set('tool', t);
    const [key, dir] = $('dom-sort').value.split(':');
    if (key !== 'rank') { p.set('sort', key); if (dir) p.set('dir', dir); }
    for (const [k, v] of new URLSearchParams(langQuery('dom').slice(1) + countryQuery('dom-country'))) p.set(k, v);
    if (paging) { p.set('offset', String(domOffset)); p.set('limit', String(DOM_PAGE)); }
    return p.toString();
  }

  /** Sources (with every upload) and integrations, kept when the lists change. */
  function fillDomainFilters() {
    const src = $('dom-source');
    const keep = src.value;
    const uploads = lists.filter((l) => l.kind === 'upload');
    src.replaceChildren(h('option', { value: '' }, 'Every source'), h('option', { value: 'tranco' }, 'Tranco'), h('option', { value: 'commoncrawl' }, 'Common Crawl'),
      uploads.length ? h('option', { value: 'upload' }, 'Every upload') : null, ...uploads.map((l) => h('option', { value: l.id }, l.name)));
    if ([...src.options].some((o) => o.value === keep)) src.value = keep;
    json('/languages').then((d) => fillLangs('dom-lang', d.languages)).catch(() => {});
    const tool = $('dom-tool');
    if (tool.options.length > 1) return;
    const named = [...toolInfo].sort((a, b) => a.name.localeCompare(b.name));
    tool.append(h('option', { value: 'plugin:live' }, 'Any with a Supertext plugin'), h('option', { value: 'plugin:planned' }, 'Any with a plugin, available or planned'),
      h('optgroup', { label: 'One integration' }, named.map((t) => h('option', { value: t.id }, t.name))));
  }

  async function loadDomains() {
    const seq = ++domSeq;
    $('dom-rows').closest('table').classList.add('loading');
    try {
      const page = await json('/domains?' + domQuery(true));
      if (seq !== domSeq) return;
      setOnline(true);
      renderDomains(page);
    } catch (e) {
      if (e.message === 'unauthorized' || seq !== domSeq) return;
      setOnline(false, e.message === 'Failed to fetch' ? 'no connection' : e.message);
    } finally {
      if (seq === domSeq) $('dom-rows').closest('table').classList.remove('loading');
    }
  }

  /** The status menu with how many domains each choice shows (with the other filters). */
  function statusCounts(counts) {
    if (!counts) return;
    const names = { '': 'Every domain', found: 'Integration found', nothing: 'Scanned, nothing found', yes: 'Scanned', no: 'Not scanned yet' };
    for (const o of $('dom-scanned').options) o.textContent = names[o.value] + ' (' + fmt(counts[o.value || 'all']) + ')';
  }

  /** Scans one domain now (SuperAdmins): "Scan now" or "Scan again", then the list shows its new result. */
  function scanOneButton(d, after = loadDomains) {
    const btn = h('button', { type: 'button', class: 'scan-one', title: 'Scan ' + d.domain + ' now, with every detection' }, d.lastScannedAt ? 'Scan again' : 'Scan now');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Scanning…';
      try {
        await api(isMember ? '/scan-site' : '/domains/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ domain: d.domain }) });
        await after();
      } catch (e) {
        if (e.message === 'unauthorized') return;
        btn.disabled = false;
        btn.textContent = d.lastScannedAt ? 'Scan again' : 'Scan now';
        btn.title = e.message;
        const note = h('span', { class: 'scan-err', role: 'alert' }, e.message);
        btn.after(note);
      }
    });
    return btn;
  }
  function renderDomains(page) {
    domTotal = page.total;
    statusCounts(page.statusCounts);
    $('dom-total').textContent = fmt(page.total) + (page.total === 1 ? ' domain' : ' domains');
    const rows = page.rows.map((d) => {
      const tools = (d.tools || []).filter(shown);
      const ranks = [d.tranco_rank ? 'Tranco #' + fmt(d.tranco_rank) : '', d.cc_rank ? 'Common Crawl #' + fmt(d.cc_rank) : '', d.cc_hosts > 1 ? fmt(d.cc_hosts) + ' subdomains' : ''].filter(Boolean).join(' · ');
      const r = d.result;
      return h('tr', {},
        h('td', { class: 'dom' }, h('div', { class: 'dom-in' }, siteAvatar(d.domain),
          h('div', {}, h('a', { href: 'https://' + d.domain + '/', target: '_blank', rel: 'noopener noreferrer' }, breakable(d.domain)), ranks ? h('div', { class: 'hint' }, ranks) : null))),
        h('td', { class: 'src' }, h('div', { class: 'chips' }, [...new Set(d.sources.map(sourceName))].map((n) => h('span', { class: 'chip src-chip' }, n)))),
        h('td', { class: 'scan' }, d.lastScannedAt ? when(d.lastScannedAt) : h('span', { class: 'none' }, 'Not scanned'), isAdmin || isMember ? scanOneButton(d) : null),
        tools.length
          ? h('td', { class: 'tools-cell' }, h('div', { class: 'chips' }, tools.map((t) => h('button', { type: 'button', class: 'chip', title: 'Show only domains with ' + toolName(t), onclick: () => { $('dom-tool').value = t; domOffset = 0; loadDomains(); } }, toolName(t)))))
          : h('td', { class: 'tools-cell none-found' }, d.lastScannedAt ? 'Nothing found' : '—'),
        h('td', { class: 'langs-cell' }, r ? langPills(r) : null),
        h('td', { class: r && (r.company || r.uid) ? 'co' : 'co no-co' },
          r && (r.company || r.uid) ? h('div', { class: 'name' }, r.company || r.uid) : h('span', { class: 'none', 'aria-label': 'No company' }, '—'),
          r && r.company && (r.size_hint || r.founded) ? h('div', { class: 'hint' }, [r.size_hint, r.founded && 'registered ' + (r.founded.startsWith('before') ? r.founded : r.founded.slice(0, 4)), r.capital].filter(Boolean).join(' · ')) : null),
        h('td', { class: 'tags' }, Object.entries(d.tags || {}).map(([k, v]) => k + ': ' + v).join('; ')));
    });
    $('dom-rows').replaceChildren(...rows);
    const empty = $('dom-empty');
    empty.hidden = page.total > 0;
    empty.textContent = known && known.total === 0
      ? 'No domains yet. Download Tranco or Common Crawl, or upload a list, on the Scans tab.'
      : 'No domain matches these filters.';
    $('dom-range').textContent = page.total ? fmt(domOffset + 1) + '–' + fmt(domOffset + page.rows.length) + ' of ' + fmt(page.total) : '';
    $('dom-prev').disabled = domOffset === 0;
    $('dom-next').disabled = domOffset + DOM_PAGE >= page.total;
  }

  async function downloadDomains() {
    if (domTotal > 50000 && !confirm('Download ' + fmt(domTotal) + ' domains as CSV? A file this size takes a minute or two.')) return;
    const btn = $('dom-download');
    btn.disabled = true;
    try {
      const res = await api('/domains.csv?' + domQuery(false));
      const blob = await res.blob();
      const a = h('a', { href: URL.createObjectURL(blob), download: 'domains.csv' });
      document.body.append(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    } catch (err) { if (err.message !== 'unauthorized') alert(err.message); }
    btn.disabled = false;
  }

  /** Newest error id the person has seen on the Activity tab (this browser). */
  let seenError = 0;
  try { seenError = Number(localStorage.getItem('web-stack-atlas-seen-error')) || 0; } catch {}
  /** The red number on the Activity tab: errors since it was last opened. */
  async function checkErrors() {
    if (isMember) return;
    try {
      const data = await (await api('/activity?level=error&limit=50')).json();
      const fresh = data.entries.filter((e) => e.id > seenError);
      if (viewName() === 'activity' && data.entries.length) markSeen(data.entries[0].id);
      const n = viewName() === 'activity' ? 0 : fresh.length;
      for (const id of ['act-badge', 'menu-act-badge']) {
        $(id).hidden = !n;
        $(id).textContent = n >= 50 ? '50+' : String(n);
        $(id).setAttribute('aria-label', n + ' new errors');
      }
      $('avatar-dot').hidden = !n;
    } catch {}
  }
  function markSeen(id) {
    if (id <= seenError) return;
    seenError = id;
    try { localStorage.setItem('web-stack-atlas-seen-error', String(id)); } catch {}
  }

  /** Entries on screen, newest first; \`older\`: page back from the oldest shown. */
  let actEntries = [];
  async function loadActivity(older) {
    clearTimeout(actTimer);
    const level = $('act-level').value;
    const source = $('act-source').value;
    const q = '?limit=100' + (level ? '&level=' + level : '') + (source ? '&source=' + encodeURIComponent(source) : '')
      + (older && actEntries.length ? '&before=' + actEntries[actEntries.length - 1].id : '');
    try {
      const data = await (await api('/activity' + q)).json();
      setOnline(true);
      actEntries = older ? actEntries.concat(data.entries) : data.entries;
      $('act-more').hidden = data.entries.length < 100;
      const note = $('act-note');
      note.hidden = data.stored !== false;
      note.textContent = 'The database isn’t answering: these are the entries the service kept in memory since it started.';
      renderActivity();
      renderDisk(data.disk);
      const newestError = actEntries.find((e) => e.level === 'error');
      if (newestError) markSeen(newestError.id);
      $('act-badge').hidden = true;
      $('menu-act-badge').hidden = true;
      $('avatar-dot').hidden = true;
    } catch (e) {
      if (e.message === 'unauthorized') return;
      setOnline(false, e.message === 'Failed to fetch' ? 'no connection' : e.message);
    }
    // While the tab is open: every 5 seconds (paging back stops that until the filters change).
    if (viewName() === 'activity' && !older) actTimer = setTimeout(() => loadActivity(false), 5000);
  }

  function renderActivity() {
    const list = $('act-list');
    list.replaceChildren();
    if (!actEntries.length) {
      list.append(h('li', { class: 'empty' }, 'Nothing yet. Downloads, scans and uploads show up here.'));
      return;
    }
    const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    let lastDay = '';
    const names = { 'web-stack-atlas': 'Scans and lists', service: 'Service' };
    for (const e of actEntries) {
      const d = day(e.at);
      if (d !== lastDay) { list.append(h('li', { class: 'day' }, d)); lastDay = d; }
      list.append(h('li', { class: e.level },
        h('time', { datetime: e.at }, new Date(e.at).toLocaleTimeString('de-CH')),
        h('span', { class: 'src' }, names[e.source] || e.source),
        h('span', { class: 'what' }, e.level === 'error' ? 'Error: ' : e.level === 'warn' ? 'Warning: ' : '', e.message)));
    }
  }

  function renderDisk(disk) {
    const box = $('disk');
    const mb = (b) => fmt(Math.round(b / 1048576)) + ' MB';
    if (!disk) { box.replaceChildren(h('p', { class: 'muted' }, 'No database: this service keeps everything in memory.')); return; }
    if (disk.error) { box.replaceChildren(h('p', { class: 'error' }, disk.error)); return; }
    const parts = [];
    if (disk.share !== null) {
      const pct = Math.round(disk.share * 100);
      const meter = h('div', { class: 'meter' + (disk.share > 0.85 ? ' bad' : disk.share > 0.7 ? ' warn' : ''), role: 'img', 'aria-label': pct + ' % used, imports stop at 85 %' }, h('span'), h('i'));
      meter.firstChild.style.width = Math.min(100, Math.max(1, pct)) + '%';
      meter.lastChild.style.left = '85%';
      parts.push(h('div', { class: 'big' }, pct + ' %', h('small', {}, 'full')), meter,
        h('p', { class: 'hint' }, mb(disk.usedBytes) + ' of ' + mb(disk.volumeBytes) + ' used. The line marks 85 %: downloads and uploads stop there.'));
    } else {
      parts.push(h('div', { class: 'big' }, mb(disk.usedBytes)), h('p', { class: 'hint' }, 'Used. Set TOOLBOX_DB_VOLUME_MB to the size of the volume to see how full it is.'));
    }
    parts.push(h('ul', { class: 'dbs' },
      disk.databases.slice(0, 8).map((d) => h('li', { class: d.name === 'supertext_web_stack_atlas' ? 'own' : null }, h('span', {}, d.name === 'supertext_web_stack_atlas' ? 'supertext_web_stack_atlas (this service)' : d.name), h('span', {}, mb(d.bytes)))),
      disk.walBytes !== null ? h('li', {}, h('span', {}, 'Write-ahead log'), h('span', {}, mb(disk.walBytes))) : null));
    parts.push(h('p', { class: 'hint' }, 'Measured ' + new Date(disk.measuredAt).toLocaleTimeString('de-CH') + '.'));
    box.replaceChildren(...parts);
  }

  function renderLists() {
    const ul = $('lists');
    ul.replaceChildren();
    const builtIns = [
      { id: 'tranco', name: 'Tranco top sites', kind: 'tranco', count: 0, refreshedAt: null, refresh: null },
      { id: 'commoncrawl', name: 'Common Crawl', kind: 'commoncrawl', count: 0, refreshedAt: null, refresh: null },
      { id: 'commoncrawl-hosts', name: 'Common Crawl subdomains', kind: 'hosts', count: 0, refreshedAt: null, refresh: null },
    ];
    const allKnown = lists.find((l) => l.id === 'all') || { id: 'all', name: 'All known domains', kind: 'all', count: 0 };
    const uploads = lists.filter((l) => l.kind === 'upload');
    const all = [allKnown, ...builtIns.map((b) => lists.find((l) => l.id === b.id) || b), ...uploads];

    // The permanent list: total, split by source, how much is scanned.
    const by = (known && known.bySource) || {};
    const up = Object.entries(by).filter(([k]) => k.startsWith('upload-')).reduce((n, [, v]) => n + v, 0);
    const parts = [['Tranco', by.tranco || 0, '#78FFAF'], ['Common Crawl', by.commoncrawl || 0, '#4E7D79'], ['Uploads', up, '#A7C4C0']].filter((x) => x[1]);
    const sum = parts.reduce((n, x) => n + x[1], 0) || 1;
    const split = h('div', { class: 'split', role: 'img', 'aria-label': parts.map((x) => fmt(x[1]) + ' from ' + x[0]).join(', ') || 'empty' },
      parts.map((x) => { const sp = h('span'); sp.style.width = Math.max(1.5, (x[1] / sum) * 100) + '%'; sp.style.background = x[2]; return sp; }));
    $('known').replaceChildren(...[
      h('span', { class: 'lbl' }, 'All known domains'),
      h('span', { class: 'big' }, fmt(allKnown.count)),
      allKnown.count ? split : null,
      allKnown.count ? h('div', { class: 'legend' }, parts.map((x) => { const i = h('i'); i.style.background = x[2]; return h('span', {}, i, fmt(x[1]) + ' ' + x[0]); })) : null,
      h('span', { class: 'foot', id: 'known-scanned' }, allKnown.count ? fmt(scannedCount()) + ' scanned so far' : 'Fills up as you download or upload lists.'),
      allKnown.count ? h('a', { class: 'browse', href: '#domains' }, 'Browse all domains') : null,
    ].filter(Boolean));


    for (const l of all.filter((x) => x.kind !== 'all')) {
      let sub;
      const running = !!(l.refresh && l.refresh.running);
      const failed = !running && !!(l.refresh && l.refresh.error);
      const share = running && l.refresh.totalBytes ? Math.min(99, Math.floor((100 * (l.refresh.bytes || 0)) / l.refresh.totalBytes)) : null;
      const mbs = (b) => fmt(Math.round(b / 1048576));
      if (running) {
        sub = 'Downloading… ' + (share !== null ? share + ' % (' + mbs(l.refresh.bytes) + ' of ' + mbs(l.refresh.totalBytes) + ' MB), ' : '')
          + fmt(l.refresh.read) + ' lines read' + (l.refresh.found ? ', ' + fmt(l.refresh.found) + (l.kind === 'hosts' ? ' subdomains' : ' domains') + ' kept' : '');
      }
      else if (failed) sub = 'Last download failed: ' + l.refresh.error;
      else if (l.kind === 'hosts' && l.count) sub = fmt(l.count) + ' subdomains of ' + fmt((known && known.hostDomains) || 0) + ' domains, probed by every scan · updated ' + when(l.refreshedAt);
      else if (l.count) sub = fmt(l.count) + ' domains · ' + (l.kind === 'upload' ? 'uploaded ' : 'updated ') + when(l.refreshedAt);
      else sub = l.kind === 'commoncrawl' ? 'Not downloaded yet (2.2 GB, takes a while)' : l.kind === 'hosts' ? 'Not downloaded yet (4.8 GB, about half an hour): the subdomains each domain really has' : 'Not downloaded yet';
      let side = null;
      if (!isAdmin) {
        // Only SuperAdmins update, upload and delete lists.
      } else if (l.kind !== 'upload') {
        side = h('button', { type: 'button', class: 'btn btn-sm', disabled: running, onclick: () => refreshList(l.id) }, l.count ? 'Update' : 'Download');
      } else {
        side = h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-danger', onclick: () => deleteList(l) }, 'Delete');
      }
      ul.append(h('li', {},
        h('div', { class: 'body' },
          h('span', { class: 'name' }, l.name, running ? h('span', { class: 'dot', 'aria-hidden': 'true' }) : failed ? h('span', { class: 'dot bad', 'aria-hidden': 'true' }) : null),
          h('span', { class: 'sub' }, sub),
          running ? progBar(share) : null),
        side));
    }
    const select = $('scan-list');
    const keep = select.value;
    select.replaceChildren(...all.filter((l) => l.count && l.kind !== 'hosts').map((l) => h('option', { value: l.id }, l.name + ' (' + fmt(l.count) + ')')));
    // "From": the uploads by name, after the general choices.
    const from = $('all-source');
    const keepFrom = from.value;
    for (const o of [...from.options]) if (o.value.startsWith('upload-')) o.remove();
    for (const u of uploads) from.append(h('option', { value: u.id }, 'Upload: ' + u.name));
    if ([...from.options].some((o) => o.value === keepFrom)) from.value = keepFrom;
    if (!select.options.length) select.append(h('option', { value: '' }, 'Download or upload a list first'));
    if (keep && [...select.options].some((o) => o.value === keep)) select.value = keep;
    updateSubmit();
  }

  async function refreshList(id) {
    try { await api('/lists/' + id + '/refresh', { method: 'POST' }); } catch (e) { $('scan-msg').textContent = e.message; }
    refresh();
  }
  async function deleteList(l) {
    if (!confirm('Delete the list "' + l.name + '"? Scans made from it stay.')) return;
    try { await api('/lists/' + encodeURIComponent(l.id), { method: 'DELETE' }); } catch (e) { $('scan-msg').textContent = e.message; }
    refresh();
  }

  function progress(job) {
    if (job.status === 'enriching') return job.enrichTotal ? job.enriched / job.enrichTotal : 0;
    return job.total ? job.processed / job.total : 0;
  }
  const statusText = (job) => ({
    queued: 'Queued', running: 'Scanning', enriching: 'Adding company data', paused: 'Paused',
    done: 'Done', failed: 'Failed', cancelled: 'Cancelled' }[job.status] || job.status);

  /** "3 h 34 min", "12 min", "40 s". */
  function took(from, to) {
    const s = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 1000));
    if (s < 60) return s + ' s';
    const m = Math.round(s / 60);
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
  }
  /** When a run was queued, started, finished, and how long it took. */
  function runTime(job) {
    if (!job.startedAt) return h('span', { class: 'jtime' }, 'Queued ', h('time', { datetime: job.createdAt }, when(job.createdAt)));
    const started = h('time', { datetime: job.startedAt }, when(job.startedAt));
    const ended = job.finishedAt && ['done', 'failed', 'cancelled'].includes(job.status);
    const rest = ended ? ' · took ' + took(job.startedAt, job.finishedAt)
      : job.status === 'paused' ? ' · paused'
      : ' · for ' + took(job.startedAt, Date.now());
    return h('span', { class: 'jtime' }, 'Started ', started, rest);
  }

  function renderJobs() {
    const ol = $('jobs');
    ol.replaceChildren();
    $('jobs-empty').hidden = jobs.length > 0;
    $('jobs-count').textContent = jobs.length ? fmt(jobs.length) + (jobs.length === 1 ? ' run' : ' runs') : '';
    for (const job of jobs) {
      const pct = Math.round(progress(job) * 1000) / 10;
      const barClass = 'bar ' + (['running', 'enriching'].includes(job.status) ? 'running' : job.status === 'done' ? 'done' : '');
      const count = job.status === 'enriching' ? fmt(job.enriched) + ' of ' + fmt(job.enrichTotal) + ' looked up'
        : job.status === 'done' ? fmt(job.total) + ' domains'
        : fmt(job.processed) + ' of ' + fmt(job.total) + (job.status === 'running' && job.rate ? ' · ' + job.rate + '/s' : '');
      const btn = h('button', { type: 'button', class: 'job', 'aria-label': job.name + ', ' + statusText(job) + ', ' + fmt(job.matches) + ' sites found', onclick: () => select(job.id) },
        h('span', { class: 'jtop' }, h('span', { class: 'jname' }, job.name), h('span', { class: 'pill ' + job.status }, statusText(job))),
        runTime(job),
        h('span', { class: 'jfoot' }, h('span', { class: 'jcount' }, h('strong', {}, fmt(job.matches)), 'sites found'), h('span', {}, count)),
        // The bar only while it's going (or stopped half-way); a finished run needs none.
        job.status === 'done' ? null : h('span', { class: barClass, role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span')));
      const bar = btn.querySelector('.bar > span');
      if (bar) bar.style.width = pct + '%';
      ol.append(h('li', { class: job.id === selected ? 'on' : '' }, btn));
    }
  }

  /** A run's buttons (pause, resume, remove) show with the results; the results are the scan's, whatever run is selected. */
  function select(id) {
    selected = id;
    renderJobs();
    renderDetail().then(() => $('detail').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }));
  }

  /** The tools of one result row: each one a button that says which signal found it. */
  /** "wordpress:generator(WordPress 6.9)+html(/wp-content/) zendesk:spf" → { wordpress: ['generator(…)', 'html(…)'], … }. Labels can contain spaces. */
  function parseEvidence(r) {
    const tools = r.tools.split(' ').filter(Boolean);
    const text = ' ' + (r.evidence || '');
    const starts = tools.map((t) => [t, text.indexOf(' ' + t + ':')]).filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1]);
    const out = {};
    starts.forEach(([t, i], k) => {
      const end = k + 1 < starts.length ? starts[k + 1][1] : text.length;
      out[t] = text.slice(i + t.length + 2, end).split(/\\+(?=[a-z0-9-]+(?:\\(|$|\\+))/).filter(Boolean);
    });
    return out;
  }

  /** The scan's own sentences per tool (the CSV's details column): { strapi: ['…', '…'] }. */
  function parseDetails(r) {
    const out = {};
    for (const line of (r.details || '').split('\\n')) {
      const m = /^([a-z0-9-]+): (.*)$/.exec(line);
      if (m) out[m[1]] = m[2].split(' · ');
    }
    return out;
  }

  /** A short evidence label in plain words (for results scanned before details were recorded). */
  function explainSignal(label) {
    const m = /^([a-z0-9-]+)(?:\\((.*)\\))?$/.exec(label) || [label, label, ''];
    const [, kind, arg] = m;
    const words = {
      spf: "The domain's mail settings (SPF record) mention it",
      dkim: "The domain's e-mail signing key (DKIM) points to it: it sends e-mail through it",
      'mandrill-spf': "The domain's mail settings (SPF record) mention Mailchimp Transactional",
      'mandrill-dkim': "The domain's e-mail signing key points to Mailchimp Transactional",
      cookie: 'The homepage sets one of its cookies',
      tracking: 'Its tracking script is on the homepage', forms: 'One of its forms is on the homepage',
      chat: 'Its chat is on the homepage', email: 'The domain sends e-mail through it', cms: 'The site is hosted on it',
    };
    if (words[kind]) return words[kind];
    if (kind === 'txt') return 'DNS verification record ' + arg + '… (the company verified its domain with the vendor)';
    if (kind === 'cname') { const [from, to] = arg.split('→'); return from + '. points to ' + to + ' (DNS), a host of this service'; }
    if (kind === 'subdomain') return 'The subdomain ' + arg + '. exists and its page looks like this tool (title, admin page or headers)';
    if (kind === 'html') return 'The homepage contains ' + arg;
    if (kind === 'csp') return "The homepage's security header allows embedding " + arg;
    if (kind === 'header') return 'The server answers with the header ' + arg;
    if (kind === 'generator') return 'The homepage says it\\'s made with "' + arg + '" (generator tag)';
    if (kind === 'form') return 'A signup form or link on the homepage (' + arg + ')';
    if (kind === 'ct') return 'An Akeneo Cloud instance named like the domain: ' + arg + ' (certificate logs; can be the parent group)';
    if (kind === 'media-folders') return arg + ' random upload folders under /media/ (Umbraco stores every upload in its own folder)';
    return label;
  }

  function toolsCell(r) {
    const why = h('div', { class: 'why', 'aria-live': 'polite' });
    why.hidden = true;
    const evidence = parseEvidence(r);
    const details = parseDetails(r);
    const chips = r.tools.split(' ').filter(Boolean).filter(shown).map((t) => {
      const lines = details[t] || (evidence[t] || []).map(explainSignal);
      const chip = h('button', { type: 'button', class: 'chip', title: lines.join('\\n') || 'No signal recorded', 'aria-expanded': 'false' }, toolName(t));
      chip.addEventListener('click', () => {
        const open = chip.getAttribute('aria-expanded') !== 'true';
        for (const c of chip.parentElement.querySelectorAll('.chip')) c.setAttribute('aria-expanded', 'false');
        chip.setAttribute('aria-expanded', String(open));
        why.replaceChildren();
        if (open) why.append(h('strong', {}, 'Why ' + toolName(t) + ':'), h('ul', {}, (lines.length ? lines : ['No signal recorded']).map((l) => h('li', {}, l))));
        why.hidden = !open;
      });
      return chip;
    });
    return h('td', { class: 'tools-cell' }, h('div', { class: 'chips' }, chips), why);
  }

  /** The languages menu: of the scan as a whole, re-read every minute (runs add languages). */
  let langsAt = 0;
  /** The scan as a whole: every run adds its domains; each domain keeps its latest result. */
  let summary = null;
  async function renderDetail() {
    if (Date.now() - langsAt > 60000) {
      langsAt = Date.now();
      json('/languages').then((d) => fillLangs('d-lang', d.languages)).catch(() => { langsAt = 0; });
    }
    try { summary = await json('/summary'); } catch { return; }
    if ($('known-scanned')) $('known-scanned').textContent = fmt(scannedCount()) + ' scanned so far';
    // The run shown with its buttons: the selected one, else the newest.
    const job = jobs.find((j) => j.id === selected) || jobs[0] || null;
    if (!job && !summary.found) { $('detail').hidden = true; return; }
    $('detail').hidden = false;
    const knownTotal = (known && known.total) || 0;
    const bits = [fmt(summary.scanned) + (knownTotal ? ' of ' + fmt(knownTotal) : '') + ' known domains scanned'];
    if (job) bits.push('Last run: ' + job.name + (job.startedAt ? ', started ' + when(job.startedAt) : ''));
    $('d-meta').replaceChildren(...bits.map((b) => h('span', { class: 'chip' }, b)), ...(job && job.error ? [h('span', { class: 'chip error' }, job.error)] : []));

    const acts = $('d-actions');
    acts.replaceChildren();
    if (job) {
      acts.append(h('span', { class: 'muted act-lbl' }, 'Last run'), h('span', { class: 'pill ' + job.status }, statusText(job)));
      const act = (label, path, method = 'POST', ask, cls = 'btn') => h('button', { type: 'button', class: cls, onclick: async () => {
        if (ask && !confirm(ask)) return;
        try { await api('/jobs/' + job.id + path, { method }); } catch (e) { alert(e.message); }
        if (method === 'DELETE') selected = null;
        refresh();
      } }, label);
      // Only SuperAdmins pause, resume, cancel and remove runs.
      if (isAdmin && ['queued', 'running', 'enriching'].includes(job.status)) acts.append(act('Pause', '/pause'), act('Cancel', '/cancel', 'POST', 'Cancel this run? What it found so far stays in the scan.', 'btn btn-ghost'));
      if (isAdmin && ['paused', 'failed', 'cancelled'].includes(job.status)) acts.append(act('Resume', '/resume'));
      if (isAdmin && !['running', 'enriching'].includes(job.status)) acts.append(act('Remove run', '', 'DELETE', 'Remove this run from the list? What it found stays in the scan.', 'btn btn-ghost btn-danger'));
    }

    // Sites found, with a ring for the hit rate (of the domains scanned).
    const rate = summary.scanned ? Math.min(1, summary.found / summary.scanned) : 0;
    const NS = 'http://www.w3.org/2000/svg';
    const ring = document.createElementNS(NS, 'svg');
    ring.setAttribute('class', 'ring'); ring.setAttribute('width', '56'); ring.setAttribute('height', '56'); ring.setAttribute('viewBox', '0 0 56 56'); ring.setAttribute('aria-hidden', 'true');
    const circle = (stroke, dash) => {
      const c = document.createElementNS(NS, 'circle');
      for (const [k, v] of Object.entries({ cx: 28, cy: 28, r: 23, fill: 'none', stroke, 'stroke-width': 6, 'stroke-linecap': 'round', transform: 'rotate(-90 28 28)' })) c.setAttribute(k, String(v));
      if (dash !== undefined) c.setAttribute('stroke-dasharray', dash);
      return c;
    };
    const C = 2 * Math.PI * 23;
    ring.append(circle('#0E4441'), rate > 0 ? circle('#78FFAF', (Math.max(0.02, rate) * C).toFixed(1) + ' ' + C.toFixed(1)) : '');
    const fig = (label, value, extra, cls) => h('div', {}, h('dt', {}, label), h('dd', { class: cls || '' }, value, extra ? h('small', {}, ' ' + extra) : null));
    $('d-figures').replaceChildren(...[
      h('div', { class: 'lead' }, ring, h('div', {}, h('dt', {}, 'Sites found'), h('dd', {}, fmt(summary.found), h('small', {}, summary.scanned ? Math.round(rate * 100) + '% hit rate' : 'none yet')))),
      fig('Scanned', fmt(summary.scanned), knownTotal ? '/ ' + fmt(knownTotal) : ''),
      isMember ? null : fig('With company data', fmt(summary.companies)),
      isMember ? null : job ? fig('Errors, last run', fmt(job.errors), '', job.errors ? 'bad' : 'ok') : fig('Errors, last run', '0', '', 'ok')
    ].filter(Boolean)    );

    const tally = $('d-tally');
    // Categories: All, then each one with integrations found (the one chosen stays even at 0).
    const allCounts = Object.entries(summary.counts || {}).filter(([id]) => shown(id));
    const catOf = (id) => (toolInfo.find((t) => t.id === id) || {}).category;
    const perCat = {};
    for (const [id] of allCounts) perCat[catOf(id)] = (perCat[catOf(id)] || 0) + 1;
    const catChip = (value, label, n) => h('button', { type: 'button', class: 'catchip', 'aria-pressed': catFilter === value ? 'true' : 'false',
      onclick: () => { catFilter = value; if (filter && value && catOf(filter) !== value) filter = null; offset = 0; renderDetail(); } }, label, h('span', { class: 'count' }, fmt(n)));
    $('d-cats').replaceChildren(catChip('', 'All', allCounts.length),
      ...CAT_ORDER.filter(([c]) => perCat[c] || catFilter === c).map(([c, label]) => catChip(c, label, perCat[c] || 0)));
    const counts = allCounts.filter(([id]) => !catFilter || catOf(id) === catFilter).sort((a, b) => b[1] - a[1]);
    // A tool chosen in the tally that the "Show" filter now hides: drop it.
    if (filter && !shown(filter)) { filter = null; offset = 0; }
    const max = counts.length ? counts[0][1] : 1;
    tally.replaceChildren(...counts.map(([id, n], i) => {
      const b = h('button', { type: 'button', 'aria-pressed': filter === id ? 'true' : 'false', onclick: () => { filter = filter === id ? null : id; offset = 0; renderDetail(); } },
        h('span', { class: 'trow' }, h('span', {}, toolName(id)), h('span', { class: 'n' }, fmt(n))), h('span', { class: 'tbar' }, h('span')));
      b.querySelector('.tbar span').style.width = Math.max(3, (n / max) * 100) + '%';
      return h('li', { class: [i < 4 ? 'lead-tool' : '', i >= TALLY_PHONE ? 'extra' : ''].join(' ').trim() || null }, b);
    }));
    // Phones show the first few and a button for the rest (CSS hides both on wider screens).
    tally.classList.toggle('collapsed', !tallyOpen);
    if (counts.length > TALLY_PHONE) {
      tally.append(h('li', { class: 'more' }, h('button', { type: 'button', class: 'btn btn-sm', 'aria-expanded': tallyOpen ? 'true' : 'false', onclick: () => { tallyOpen = !tallyOpen; renderDetail(); } },
        tallyOpen ? 'Show fewer' : 'Show all ' + counts.length + ' integrations')));
    }
    if (!counts.length) tally.append(h('li', { class: 'hint' }, job && ['queued', 'running'].includes(job.status) ? 'Nothing yet. Results appear as the scan finds them.' : pluginFilter ? 'None of the integrations found has a Supertext plugin' + (pluginFilter === 'planned' ? ' or one planned.' : '.') : 'Nothing found.'));

    $('d-clear').hidden = !filter && !catFilter && !agencyFilter && !$('d-q').value.trim();
    $('d-results-h').textContent = agencyFilter ? 'Sites by ' + agencyFilter.name + (filter ? ' on ' + toolName(filter) : '') : filter ? 'Results with ' + toolName(filter) : catFilter ? 'Results: ' + (CAT_ORDER.find(([c]) => c === catFilter) || [, catFilter])[1] : pluginFilter === 'live' ? 'Results with a Supertext plugin' : pluginFilter === 'planned' ? 'Results with a Supertext plugin, available or planned' : 'Results';
    let page;
    try { page = await json('/results?limit=' + PAGE + '&offset=' + offset + (filter ? '&tool=' + encodeURIComponent(filter) : '') + (pluginFilter ? '&plugin=' + pluginFilter : '') + (catFilter ? '&category=' + catFilter : '') + searchQuery() + countryQuery('d-country') + langQuery('d') + sortQuery()); } catch { return; }
    $('d-total').textContent = page.total ? fmt(page.total) + (page.total === 1 ? ' site' : ' sites') : '';
    const rows = page.rows.map((r, i) => h('tr', {},
      h('td', { class: 'num' }, fmt(offset + i + 1)),
      h('td', { class: 'dom' }, h('div', { class: 'dom-in' }, siteAvatar(r.domain),
        h('div', {}, h('a', { href: 'https://' + r.domain + '/', target: '_blank', rel: 'noopener noreferrer' }, breakable(r.domain)),
          (r.tranco_rank || r.cc_hosts) ? h('div', { class: 'hint' }, [r.tranco_rank ? 'Tranco #' + fmt(Number(r.tranco_rank)) : '', r.cc_hosts && Number(r.cc_hosts) > 1 ? fmt(Number(r.cc_hosts)) + ' subdomains' : ''].filter(Boolean).join(' · ')) : null,
          isAdmin ? scanOneButton({ domain: r.domain, lastScannedAt: true }, renderDetail) : null))),
      leadCell(r),
      toolsCell(r),
      h('td', { class: r.company || r.uid || r.agency || r.title ? 'co' : 'co no-co' },
        isMember ? null : r.company || r.uid ? h('div', { class: 'name' }, r.company || r.uid, r.match === 'name' ? h('span', { class: 'hint' }, ' (name match)') : null) : h('span', { class: 'none', 'aria-label': 'No company' }, '—'),
        r.company && (r.size_hint || r.founded) ? h('div', { class: 'hint' }, [r.size_hint, r.founded && 'registered ' + (r.founded.startsWith('before') ? r.founded : r.founded.slice(0, 4)), r.capital].filter(Boolean).join(' · ')) : null,
        r.tags ? h('div', { class: 'hint tags' }, r.tags) : null,
        r.agency ? h('div', { class: 'hint agency', title: r.agency_detail || '' }, 'Agency: ',
          h('button', { type: 'button', class: 'link', onclick: () => showAgency(agencyKeyOf(r), r.agency) }, r.agency)) : null,
        // The page title, under the company (it used to be a column of its own).
        r.title ? h('div', { class: 'site-title', title: r.title }, h('span', { class: 'clamp' }, r.title)) : null),
      h('td', {}, langPills(r))));
    $('d-rows').replaceChildren(...rows);
    const searched = $('d-q').value.trim();
    if (!rows.length) $('d-rows').append(h('tr', {}, h('td', { colspan: 7, class: 'hint' }, searched ? 'No domain with “' + searched + '” in these results.' : 'No rows yet.')));
    $('d-page').textContent = page.total ? fmt(offset + 1) + '–' + fmt(Math.min(offset + PAGE, page.total)) + ' of ' + fmt(page.total) : '';
    $('d-prev').disabled = offset === 0;
    $('d-next').disabled = offset + PAGE >= page.total;
  }

  /**
   * How many domains a scan of "All known domains" covers with From and the ticked filters: the
   * Domains tab's counts per status (not scanned yet = "no", with a result = "found"). Cached per choice.
   */
  const allCounts = new Map();
  let allCountSig = '';
  const shownCounts = new Map();
  let allCountSeq = 0;
  function allQuery() {
    const source = $('all-source').value;
    const status = $('all-found').checked ? 'found' : $('all-nothing').checked ? 'nothing' : $('all-unscanned').checked ? 'no' : 'all';
    const country = pickedIn('f-country').join(',');
    return { key: source + '|' + country + '|' + status, source, country, status };
  }
  async function loadAllCount() {
    const q = allQuery();
    if (allCounts.has(q.key)) return;
    const seq = ++allCountSeq;
    try {
      const d = await json('/domains?limit=1' + (q.source ? '&source=' + encodeURIComponent(q.source) : '') + (q.country ? '&country=' + q.country : ''));
      allCounts.set(q.key, d.statusCounts[q.status] ?? d.statusCounts.all);
      // Every choice of this source and these countries in one answer.
      for (const s of ['all', 'found', 'nothing', 'no']) allCounts.set(q.source + '|' + q.country + '|' + s, d.statusCounts[s]);
    } catch { return; }
    if (seq === allCountSeq) updateSubmit();
  }
  /** The question before scanning everything: the domains it really covers (with From and the filters) and roughly how long. */
  function fullRunQuestion(l) {
    let count = l.count;
    let which = 'all ' + fmt(l.count) + ' domains of "' + l.name + '"';
    if (l.id === 'all') {
      const q = allQuery();
      count = shownCounts.has(q.key) ? shownCounts.get(q.key) : null;
      const from = $('all-source').value ? ' from ' + $('all-source').selectedOptions[0].textContent : '';
      const what = q.status === 'found' ? ' with a result' : q.status === 'nothing' ? ' scanned with nothing found' : q.status === 'no' ? ' not scanned yet' : '';
      which = (count === null ? 'the' : 'the ' + fmt(count)) + ' known domains' + from + what;
    }
    // About 5,000 domains in 25 minutes without company data (the runs so far); company data adds to that.
    const minutes = count === null ? null : Math.max(1, Math.round(count / 200));
    const time = minutes === null ? '' : minutes < 2 ? ' It takes about a minute' : minutes < 90 ? ' It takes about ' + minutes + ' minutes' : ' It takes about ' + Math.round(minutes / 60) + ' hours';
    return 'Scan ' + which + '?' + (time ? time + ($('opt-enrich').checked ? ', plus the company data' : '') + '.' : '') + ' You can pause it.';
  }
  function updateSubmit() {
    const full = document.querySelector('input[name=size]:checked').value === 'full';
    $('trial-opts').hidden = full;
    const l = lists.find((x) => x.id === $('scan-list').value);
    let count = l ? l.count : null;
    if (l && l.id === 'all') {
      const q = allQuery();
      // While a new count loads, the last one for this choice stays (no flicker).
      if (allCounts.has(q.key)) shownCounts.set(q.key, allCounts.get(q.key));
      else loadAllCount();
      count = shownCounts.has(q.key) ? shownCounts.get(q.key) : null;
    }
    // The button says what happens: "Scan 5'000 domains" (a batch, at most what the choice covers) or "Scan all 7'689 domains".
    const n = Math.max(1, Math.floor(Number($('trial-n').value)) || 1);
    const batch = count === null ? n : Math.min(n, count);
    // "Per country" only for all known domains: each country's best ranked n.
    const perCountryOpt = $('trial-pick').querySelector('option[value=country]');
    perCountryOpt.hidden = perCountryOpt.disabled = !(l && l.id === 'all');
    if (perCountryOpt.disabled && $('trial-pick').value === 'country') $('trial-pick').value = 'top';
    const perCountry = !full && $('trial-pick').value === 'country';
    $('scan-submit').textContent = full ? (count === null ? 'Scan everything' : 'Scan all ' + fmt(count) + ' domains')
      : perCountry ? 'Scan the top ' + fmt(n) + ' of each country' : 'Scan ' + fmt(batch) + (batch === 1 ? ' domain' : ' domains');
    $('scan-submit').disabled = !l;
  }

  function wire() {
    $('menu-signout').addEventListener('click', async () => {
      $('usermenu').open = false;
      // With fetch: the page's CSP form-action wouldn't let a form follow the redirect to the Person Service.
      try {
        const res = await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-Web-Stack-Atlas-UI': '1' } });
        const { location: next } = await res.json();
        location.assign(next || '/auth/signed-out');
      } catch {
        location.assign('/auth/signed-out');
      }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('usermenu').open) { $('usermenu').open = false; $('avatar').focus(); } });
    window.addEventListener('hashchange', () => { if (!$('tabs').hidden) showView(); });
    $('act-level').addEventListener('change', () => loadActivity(false));
    $('act-source').addEventListener('change', () => loadActivity(false));
    $('act-more').addEventListener('click', () => loadActivity(true));
    wireLangs('d', () => { offset = 0; renderDetail(); });
    wireLangs('dom', () => { domOffset = 0; loadDomains(); });
    wireCountryPicker('d-country', () => { offset = 0; renderDetail(); });
    $('rp-metric').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && report) { rpMetric = b.dataset.metric; renderReport(); } });
    $('rp-cat').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && report) { rpCat = b.dataset.cat; renderReport(); } });
    $('rp-all').addEventListener('click', () => { rpCountry = ''; loadReport(); });
    $('rp-depth').addEventListener('change', () => loadReport());
    $('rp-lh-mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && report) { rpLangBy = b.dataset.mode; renderLangHeat(report, report.byCountry); } });
    $('rp-cms-mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && report) { rpCmsMode = b.dataset.mode; renderHeat(report, report.byCountry); } });
    wireCountryPicker('dom-country', () => { domOffset = 0; loadDomains(); });
    wireCountryPicker('ag-country', () => { agOffset = 0; loadAgencies(); });
    wireCountryPicker('f-country', () => updateSubmit());
    $('countries-all').addEventListener('click', () => { for (const i of $('country-grid').querySelectorAll('input')) i.checked = true; });
    $('countries-none').addEventListener('click', () => { for (const i of $('country-grid').querySelectorAll('input')) i.checked = i.value === 'ch'; });
    $('countries-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const picked = [...$('country-grid').querySelectorAll('input:checked')].map((i) => i.value);
      if (!picked.length) { $('countries-msg').textContent = 'Tick at least one country.'; return; }
      $('countries-save').disabled = true;
      try {
        countries = await json('/countries', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ countries: picked, perCountry: Number($('per-country').value) }) });
        renderCountryCard();
        $('countries-msg').textContent = 'Saved. The next update of Tranco and Common Crawl (List updates) applies it.';
      } catch (err) {
        $('countries-msg').textContent = (err && err.message) || 'Could not save.';
      } finally {
        $('countries-save').disabled = false;
      }
    });
    for (const id of ['dom-source', 'dom-scanned', 'dom-tool', 'dom-sort']) $(id).addEventListener('change', () => { domOffset = 0; loadDomains(); });
    $('dom-q').addEventListener('input', () => { clearTimeout(domSearchTimer); domSearchTimer = setTimeout(() => { domOffset = 0; loadDomains(); }, 300); });
    $('dom-prev').addEventListener('click', () => { domOffset = Math.max(0, domOffset - DOM_PAGE); loadDomains(); $('domains-view').scrollIntoView({ block: 'start' }); });
    $('dom-next').addEventListener('click', () => { domOffset += DOM_PAGE; loadDomains(); $('domains-view').scrollIntoView({ block: 'start' }); });
    $('dom-download').addEventListener('click', downloadDomains);
    const how = $('how');
    const openHow = () => {
      how.showModal();
      how.scrollTop = 0;
      // On touch screens focusing the search field would open the keyboard and skip the explanation.
      if (matchMedia('(pointer: fine)').matches) $('how-filter').focus({ preventScroll: true });
      else $('how-close').focus({ preventScroll: true });
    };
    $('how-open').addEventListener('click', openHow);
    $('menu-how').addEventListener('click', () => { $('usermenu').open = false; openHow(); });
    // Phones: the section row scrolls to a card (no hash: that's the view).
    for (const b of document.querySelectorAll('#jump button')) {
      b.addEventListener('click', () => {
        const target = $(b.dataset.jump);
        if (!target || target.hidden) return;
        const smooth = matchMedia('(prefers-reduced-motion: no-preference)').matches;
        target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
      });
    }
    // Choosing a tab in the menu closes it.
    for (const a of document.querySelectorAll('.menu-nav a')) a.addEventListener('click', () => { $('usermenu').open = false; });
    $('how-open-2').addEventListener('click', openHow);
    $('how-close').addEventListener('click', () => how.close());
    how.addEventListener('click', (e) => { if (e.target === how) how.close(); });
    $('how-filter').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      for (const d of $('how-tools').querySelectorAll('details')) {
        d.hidden = Boolean(q) && !d.dataset.search.includes(q);
        if (q && !d.hidden) d.open = true;
      }
      for (const c of $('how-tools').querySelectorAll('.hcat')) {
        let n = c.nextElementSibling, any = false;
        while (n && !n.classList.contains('hcat')) { if (!n.hidden) any = true; n = n.nextElementSibling; }
        c.hidden = !any;
      }
    });
    document.querySelectorAll('input[name=size]').forEach((r) => r.addEventListener('change', updateSubmit));
    $('scan-list').addEventListener('change', updateSubmit);
    $('trial-n').addEventListener('input', updateSubmit);
    $('trial-pick').addEventListener('change', updateSubmit);
    const allOpts = () => { $('all-opts').hidden = $('scan-list').value !== 'all'; };
    $('scan-list').addEventListener('change', allOpts);
    new MutationObserver(allOpts).observe($('scan-list'), { childList: true });
    $('only-all').addEventListener('change', (e) => { $('only-tools').hidden = e.target.checked; });

    $('scan-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const full = document.querySelector('input[name=size]:checked').value === 'full';
      const l = lists.find((x) => x.id === $('scan-list').value);
      if (full && !confirm(fullRunQuestion(l))) return;
      const only = $('only-all').checked ? [] : [...$('only-tools').querySelectorAll('input:checked')].map((i) => i.value);
      const body = { list: l.id, name: $('scan-name').value.trim() || undefined, only,
        enrich: $('opt-enrich').checked, subdomains: $('opt-sub').checked, ct: $('opt-ct').checked };
      if (l.id === 'all') {
        body.source = $('all-source').value || undefined; body.unscanned = $('all-unscanned').checked; body.found = $('all-found').checked; body.nothing = $('all-nothing').checked;
        const picked = pickedIn('f-country');
        if (picked.length) body.countries = picked;
      }
      if (!full) {
        body.trial = Number($('trial-n').value);
        body.pick = $('trial-pick').value === 'random' ? 'random' : 'top';
        if ($('trial-pick').value === 'country') body.perCountry = true;
      }
      $('scan-submit').disabled = true;
      try {
        const r = await json('/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        $('scan-msg').textContent = 'Started.';
        $('scan-name').value = '';
        selected = r.job.id;
        filter = null; offset = 0;
        await refresh();
      } catch (err) {
        $('scan-msg').textContent = err.message;
      } finally {
        updateSubmit();
      }
    });

    $('upload-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = $('upload-file').files[0];
      if (!file) return;
      $('upload-msg').textContent = 'Uploading…';
      try {
        const r = await json('/lists?name=' + encodeURIComponent($('upload-name').value.trim()), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: file });
        $('upload-msg').textContent = fmt(r.list.count) + ' domains saved.';
        e.target.reset();
        await refresh();
        $('scan-list').value = r.list.id;
        updateSubmit();
      } catch (err) {
        $('upload-msg').textContent = err.message;
      }
    });

    $('d-prev').addEventListener('click', () => { offset = Math.max(0, offset - PAGE); renderDetail(); });
    $('d-next').addEventListener('click', () => { offset += PAGE; renderDetail(); });
    // Not scanned yet and with a result exclude each other: ticking one unticks the other.
    // The three exclude each other: ticking one unticks the others.
    const statusBoxes = ['all-unscanned', 'all-found', 'all-nothing'];
    for (const id of statusBoxes) $(id).addEventListener('change', () => {
      if ($(id).checked) for (const other of statusBoxes) if (other !== id) $(other).checked = false;
      updateSubmit();
    });
    $('all-source').addEventListener('change', updateSubmit);
    $('d-clear').addEventListener('click', () => { filter = null; catFilter = ''; agencyFilter = null; $('d-q').value = ''; offset = 0; renderDetail(); });
    let scoreTimer = null;
    $('d-minscore').addEventListener('input', () => { clearTimeout(scoreTimer); scoreTimer = setTimeout(() => { offset = 0; renderDetail(); }, 300); });
    $('ag-tool').addEventListener('change', () => { agOffset = 0; loadAgencies(); });
    let agTimer = null;
    $('ag-q').addEventListener('input', () => { clearTimeout(agTimer); agTimer = setTimeout(() => { agOffset = 0; loadAgencies(); }, 300); });
    $('ag-prev').addEventListener('click', () => { agOffset = Math.max(0, agOffset - AG_PAGE); loadAgencies(); $('agencies-view').scrollIntoView({ block: 'start' }); });
    $('ag-next').addEventListener('click', () => { agOffset += AG_PAGE; loadAgencies(); $('agencies-view').scrollIntoView({ block: 'start' }); });
    let searchTimer = null;
    $('d-q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { offset = 0; renderDetail(); }, 300); });
    $('acc-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const entry = $('acc-entry').value.trim();
      if (!entry) return;
      if (await changeAccess('', entry)) $('acc-entry').value = '';
    });
    $('d-sort').value = [...$('d-sort').options].some((o) => o.value === sortBy) ? sortBy : 'rank';
    sortBy = $('d-sort').value;
    $('d-plugin').value = ['', 'live', 'planned'].includes(pluginFilter) ? pluginFilter : '';
    pluginFilter = $('d-plugin').value;
    $('d-plugin').addEventListener('change', () => {
      pluginFilter = $('d-plugin').value;
      try { localStorage.setItem('web-stack-atlas-plugin', pluginFilter); } catch {}
      offset = 0;
      renderDetail();
    });
    $('d-sort').addEventListener('change', () => {
      sortBy = $('d-sort').value;
      try { localStorage.setItem('web-stack-atlas-sort', sortBy); } catch {}
      offset = 0;
      renderDetail();
    });
    $('d-download').addEventListener('click', async () => {
      try {
        const q = ((filter ? '&tool=' + encodeURIComponent(filter) : '') + (pluginFilter ? '&plugin=' + pluginFilter : '') + (catFilter ? '&category=' + catFilter : '') + searchQuery() + countryQuery('d-country') + langQuery('d') + sortQuery()).replace(/^&/, '?');
        const res = await api('/results.csv' + q);
        const blob = await res.blob();
        const a = h('a', { href: URL.createObjectURL(blob), download: 'web-stack-atlas' + (filter ? '-' + filter : catFilter ? '-' + catFilter : '') + '.csv' });
        document.body.append(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      } catch (err) { alert(err.message); }
    });
  }

  wire();
  (async () => {
    let status = {};
    try { status = await (await fetch('/auth/status', { credentials: 'same-origin' })).json(); } catch {}
    messages = status.messages || {};
    const failed = new URLSearchParams(location.search).get('signin');
    if (failed) history.replaceState(null, '', location.pathname);
    if (status.user) {
      // A name that is really the address (sessions from before) counts as no name: the address once.
      const realName = status.user.name && !status.user.name.includes('@') ? status.user.name : '';
      $('who').textContent = realName || status.user.email || '';
      $('who').classList.toggle('is-mail', !realName);
      $('who-mail').textContent = realName && status.user.email ? status.user.email : '';
      $('avatar').textContent = initials(status.user.name, status.user.email);
      $('avatar').setAttribute('aria-label', 'Account: ' + (status.user.name || status.user.email || 'signed in'));
      isAdmin = status.user.superAdmin === true;
      isMember = status.user.member === true;
      open();
    } else {
      $('signin-email').hidden = !status.emailSignIn;
      showSignIn(failed ? messages[failed] || messages.failed || '' : '');
    }
  })();
})();
`;

export function uiRoutes(): Hono {
  const ui = new Hono();
  const headers = (type: string) => ({
    'Content-Type': type,
    'Content-Security-Policy': CSP,
    // same-origin, not no-referrer: with no-referrer browsers send "Origin: null" on the page's own
    // POSTs (sign out, start a scan), which the origin check refuses. Scanned sites get no referrer.
    'Referrer-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache',
  });
  ui.get('/', (c) => c.body(HTML, 200, headers('text/html; charset=utf-8')));
  ui.get('/app.js', (c) => c.body(JS, 200, headers('text/javascript; charset=utf-8')));
  ui.get('/app.css', (c) => c.body(CSS, 200, headers('text/css; charset=utf-8')));
  ui.get('/logo.svg', (c) => c.body(LOGO_SVG, 200, { ...headers('image/svg+xml'), 'Cache-Control': 'public, max-age=86400' }));
  ui.get('/favicon.svg', (c) => c.body(FAVICON_SVG, 200, { ...headers('image/svg+xml'), 'Cache-Control': 'public, max-age=86400' }));
  ui.get('/fonts/:file', (c) => {
    const font = FONTS[c.req.param('file')];
    if (!font) return c.notFound();
    return c.body(new Uint8Array(font), 200, { ...headers('font/woff2'), 'Cache-Control': 'public, max-age=604800, immutable' });
  });
  return ui;
}
