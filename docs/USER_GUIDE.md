# User guide: Web Stack Atlas

Finds websites that run a system Supertext integrates with (CMS, shop, PIM and more), who builds them, and how good a lead each one is, for sales and partner work. Open **https://www.webstackatlas.com** and *Sign in with Supertext* with your Supertext account (staff with the `Administrator` role, as for Plugin Health, or someone on the *Access* list). Anyone else can [sign up as a member](#members-sign-up-by-e-mail) with an e-mail address and see the systems found on each site. Everything happens on the page; the CSV downloads and the [API](#api) (with a key you create on the *API* tab) take the results elsewhere. There is no CLI or MCP.

## The public page

**https://www.webstackatlas.com** itself is public (no sign-in), for prospects, partners and anyone curious:

- **The map and figures:** per country the share of sites on each of the leading website systems (CMS and site generators), counted over each country's best ranked 2,000 domains so countries compare fairly. Pick a system to colour the map by it; pick a country for its top three. Counts only: no domains, companies, agencies or lead scores.
- **Check a website:** on load it shows an example, one of the best ranked sites we found a CMS or site generator on, at random (*Show another* picks a new one).
  Then enter an address: any public website, whatever its ending (`.ch`, `.com`, `.md`, `.food`, `.co.za`, …); only names for local networks such as `.local` or `.internal` are refused. If we scanned it in the last 90 days, you see that result and its date, with *Scan again* for a fresh scan; otherwise it's scanned at once (a few seconds). It shows the systems by category, the languages, and where Supertext has a plugin (or one planned), each linked to its page on integrations.supertext.com. A website not on our lists is scanned without being stored. Each visitor can start 5 new scans an hour, *Scan again* included (answers from stored results don't count). SuperAdmins also have *Scan again* on each row of *Results* and on the Domains tab.
- **Request access:** name, e-mail, company and a note. The request lands on the *Access* tab (below) and, when e-mail is set up, in Remy's inbox; the reply goes to the address given.

*API* (https://www.webstackatlas.com/api/docs) documents the API for people with access (below).

*Compare* (https://www.webstackatlas.com/compare) sets Web Stack Atlas side by side with BuiltWith, Wappalyzer, W3Techs and Similarweb, with sources.

Staff use *Sign in* at the top right.

## The page

The page opens the most recently finished scan. *How detection works* (top right) explains what the scan looks at and lists, per integration, the signals it is recognised by; narrow the results with *Show* above the integrations (*Only where Supertext has a plugin*, or *Plugin available or planned*: the tally, the tools shown, the table and the download then only count sites with such an integration; context-only signals like Microsoft 365 or the Adobe account record never count), sort them with *Sort by* above the table (the download follows the same order; the page remembers your choice in this browser); select a tool in the results (tap it on a phone) to see what exactly was found on that site: the URL, header, DNS record or page text, in words. Results scanned before 12 November 2026 show the short signals in words instead.

**Countries.** The scan covers 32 European countries by their domain ending (`.ch`, `.li`, `.de`, `.at`, `.fr`, `.it`, `.es`, `.pt`, `.be`, `.nl`, `.lu`, `.dk`, `.se`, `.no`, `.fi`, `.is`, `.pl`, `.cz`, `.sk`, `.hu`, `.si`, `.hr`, `.ro`, `.bg`, `.gr`, `.cy`, `.mt`, `.ee`, `.lv`, `.lt`, `.ie`, `.uk`; registrations like `example.co.uk` or `example.com.pl` count too). The *Countries* card under the lists (SuperAdmins change it) ticks which ones *List updates* import: every Swiss and Liechtenstein domain, elsewhere all of Tranco's and the best ranked *Common Crawl domains per country* (50,000 at first: the database disk is shared with the CMS demos). A change applies with the next update of Tranco, Common Crawl and the subdomains (subdomains outside Switzerland only for domains already known, so update Common Crawl first). Unticking a country doesn't remove its domains. *Country* above the results, on the Domains and the Agencies tab narrows to some countries; *Countries* on the new-scan form (with *All known domains*) scans only theirs. Company data from the commercial register exists only for Switzerland and Liechtenstein, so elsewhere the company-size part of the lead score stays 0. A German company on .com isn't covered. **Comparing countries.** Shares ("33 % run WordPress") are as precise as the number of sites behind them, not the country's size: about ±3 points with 1,000 sites, ±9 with 100. So for comparisons scan the same number per country: New scan → *All known domains* → *Batch* N → *best ranked, per country* (each country's best ranked N; with *Only domains not scanned yet* it completes each country's top N), and on the Reports tab choose *Compare: each country's top N*, which counts only those domains (Switzerland is scanned far deeper than the others, and big sites run different systems than small ones). For where to sell, weigh the shares by market size (GDP) afterwards.

The **Reports** tab shows it all as charts: key figures, a map of the countries (coloured by sites found, hit rate, leads ≥ 60 or the share scanned; pick one to narrow every chart to that country, again to go back), *CMS by country* (a heatmap: per country the share of its sites found on each of the ten most used CMS, or the number of sites; each column has its own colour scale, so the strongest shade shows where that CMS is strongest; small countries with few sites swing a lot), the funnel from known domain to lead, the integrations, lead score bands, competitors, languages, top agencies, the sites found per day of the last 60 days and a sortable table. Hover or focus a bar or a country for its numbers; click a bar, a lead band, an agency or a heatmap cell to open the Results with those filters (the country you picked carries over). The *Languages* heatmap shows per country, or per system (CMS, shop, PIM), the average number of languages per site (first column; click it to put the most multilingual first) and the share of sites in each language. The map can be coloured by that average too (*Avg. languages*; countries with fewer than 10 sites found get none). In a heatmap, a column's name sorts the rows by it, and rows with fewer than 10 sites keep their numbers but get no colour (2 sites would otherwise make 100 %). The figures are at most a minute old. *By country* at the top of the Domains tab counts per country the known domains, how many are scanned, the sites found (and the hit rate among the scanned), the multilingual sites and the leads with a score of 60 or more.

**Leads.** Every site found gets a **lead score** from 0 to 100, with the reasons under the number: a Supertext plugin for its CMS, shop or PIM (35; another plugin 15, one planned 10), its languages (2: 15, 3: 22, 4 or more: 25), whether it translates already (WPML, Polylang or a paid tool like Weglot or Smartling 15, machine translation only 10), the company's size from the commercial register (up to 20) and its reach (Tranco, up to 5). A company deleted or in liquidation gets 0; a domain that redirects elsewhere loses 20. *Sort by → Lead score* is the default; *Lead score, at least* narrows the table and the download. **Competitors:** the category *Translation tools (competitors)* lists sites using Weglot, TranslatePress, GTranslate, the Google Translate widget, ConveyThis, Localize, Transifex Live, Smartling, Linguise or MultilingualPress. **Agencies:** the *Agencies* tab lists the web agencies credited on the sites (footer, imprint, HTML comment, designer meta tag), most sites first, with their multilingual sites, best lead and integrations; *Show its sites* (or the agency under a result's company) shows only that agency's sites. *System* narrows the list to agencies with sites on one CMS, shop or PIM, and counts only those sites (and *Show its sites* then shows only those). Competitors and agencies are read when a site is scanned: sites scanned before 14 November 2026 show them after their next scan (*Only domains with a result* rescans them).

**One result per domain.** Each domain keeps its latest result: a scan replaces the result of every domain it covers, and removes it when it no longer finds anything there. A scan's own view (tally, table, download) shows the domains whose latest result it wrote; a scan with *Only* shows just those tools, but stores everything it found. Company data found by an earlier scan stays when a later one doesn't look it up. Likewise, what an earlier scan found on subdomains or through Akeneo certificate names stays when a later scan skips *Probe subdomains* or *Akeneo Cloud certificates*. *Delete* removes the scan from the list and keeps the results. **The scan adds up:** the Scans tab shows every domain any run scanned with its latest result; a run of 5,000 domains *not scanned yet* after a run of 5,000 makes a scan of 10,000. The figures, integrations, table and CSV are the whole scan's, in list order; the run on top shows its progress and buttons. **One run:** starting a scan removes the finished runs before it from the list (a run still going, paused or adding company data stays); their results stay with the domains.

**Domains tab:** every known domain with its latest result (*Browse all domains* on the Scans tab gets there too). Search by part of the domain, the company or an upload's tag. *From* filters by source, *Status* by integration found / scanned with nothing found / scanned / not scanned yet, *Integration* by one tool or any with a Supertext plugin (available, or available or planned). Sort by rank, last scan, subdomains, number of integrations, company size, company or domain. Select an integration in a row to show only domains with it. *Language* (tick one or several; a site counts when it's in any of them) and *Languages, at least* (a number) narrow the list, also above the scan's results; *Sort by → Most languages* puts the most multilingual first. Hover a language tag for its name; the main language of the page is marked. Languages come from the page's own declarations (`<html lang>`, `hreflang`: any language) and from links such as `/fr/` (only for codes that aren't usually something else, so `/id/123` or `/hr/` don't count). Sites scanned before 30 December 2026 had only 14 languages read; they show the others after their next scan. *Download CSV* saves everything that matches: domain, sources, ranks, subdomains, tags, last scan and the scan, then every column of the result. On a phone the page shows the scans and results first; the lists and the new-scan form are below them.

## Lists

| List | What it is |
| --- | --- |
| `all` | **All known domains**: every domain any import ever brought in (Tranco, Common Crawl, uploads), each once, kept when it drops out of a list. Per domain: its sources, the Tranco rank, Common Crawl's ranks (harmonic centrality, PageRank) and number of hosts, the tags of uploads, when it was first and last seen, and the last scan with what it found. A scan of *All known domains* can take only one source (*From*: Tranco, Common Crawl, any upload or one upload) and only domains no scan has looked at yet (*Only domains not scanned yet*, ticked by default), or only domains scanned with nothing found (*Only domains scanned, nothing found*: to look for a system detected since, e.g. Kentico; together with *Keep sites with* that system it shows only the new finds), or only domains with a result (*Only domains with a result*: to scan them again after detections changed; every detection runs and each result is replaced, *Only* decides what the run shows and enriches; not together with *not scanned yet*). Order: Tranco rank first, then Common Crawl rank. |
| `tranco` | The .ch and .li part of the [Tranco](https://tranco-list.eu) top 1M (combined from five traffic rankings): ~3,800 well-known Swiss sites. Good for trials. |
| `commoncrawl` | Every .ch and .li domain in Common Crawl's web graph, ~820,000, ranked by how many other sites link to them (harmonic centrality). The full-run source. |
| uploads | Your own list. Rank = position in the file. A CSV with a header (comma, semicolon or tab) keeps up to 10 other columns as tags on each domain (e.g. company, customer status, owner), shown in the results and in the CSV's `tags`. Columns about a person (names, e-mail, phone, address, title) are never stored, nor values that are e-mail addresses or phone numbers. |
| `commoncrawl-hosts` | Not a list to scan: the subdomains Common Crawl's host graph saw under each .ch/.li domain (4.8 GB, about half an hour; ~800,000 hosts, ~170,000 left without `www`, `mail` and the like; at most 50 per domain). Every scan with subdomains on probes up to 8 of them per domain on top of the fixed ones, names like `shop`, `portal`, `produkte`, `docs`, `intranet` first, and checks their start pages like a homepage. |

Not the SWITCH .ch zone file: SWITCH allows it only for fighting cybercrime and for research, and blocks IP ranges that misuse it.

## A batch or everything

- **Batch** (up to 50,000) scans the N best-ranked domains; *random* picks a random sample instead (a fairer picture of the long tail), *best ranked, per country* each country's best ranked N.
- **Everything:** the whole list (with *From* and the filters on *All known domains*: everything they select). Every job shows its rate (domains a second). On Railway, batches of 5,000 have taken about 25 minutes (about 3 a second), plus the company data. At 10 a second the Common Crawl list takes about a day. Company lookups in Zefix come after the scan, at 2 a second. Pause and resume any time; a redeploy pauses it and it resumes from where it was.
- **Keep sites with** (*Only*) keeps rows with one of the ticked tools. Unticking *Company data from Zefix* skips the CHE number and Zefix (much faster); *Probe subdomains* off skips the `pim.`, `cms.`, `docs.`, `jira.` … probes (faster, but misses headless CMS, PIM and help desks); *Akeneo Cloud certificates* off skips the certificate names.

## What it finds

| Category | Tools (ids, as in the CSV) |
| --- | --- |
| CMS | `wordpress`, `wordpress-wpml`, `wordpress-polylang`, `drupal`, `typo3`, `joomla`, `contao`, `craft-cms`, `neos`, `umbraco`, `silverstripe`, `wagtail`, `django-cms`, `ghost`, `grav`, `orchard-core`, `apostrophecms`, `adobe-experience-manager`, `magnolia`, `kentico` (Xperience 13 and Xperience by Kentico), `optimizely`, `coremedia`, `liferay`, `ibexa`, `sitecore`, `contentful`, `sanity`, `storyblok`, `contentstack`, `hygraph`, `strapi`, `directus`, `payload-cms`, `concrete-cms`, `kirby`, `statamic`, `processwire`, `hubspot-cms` |
| Website builders | `wix`, `webflow`, `squarespace`, `tilda`, `jimdo` (only through the `www` CNAME to `web.jimdo.com`), `framer`, `wordpress-elementor` (the Elementor page builder on WordPress) |
| Site generators and frameworks | `hugo`, `jekyll`, `gatsby`, `astro`, `eleventy`, `docusaurus`, `hexo`, `mkdocs`, `vitepress`, `nextjs`, `nuxt`, `tanstack-start` (content in files, often Git: a lead for a file-based workflow, not a plugin) |
| Translation tools (competitors) | `weglot`, `translatepress`, `gtranslate`, `google-translate-widget`, `conveythis`, `localize`, `transifex-live`, `smartling`, `linguise`, `multilingualpress`, `bablic`, `motionpoint` (MotionPoint Express), `langify` and `transcy` (Shopify apps), `lokalise`, `phrase`, `crowdin` (their in-context editors: rare on public pages) |
| E-commerce | `shopify`, `magento`, `prestashop`, `woocommerce`, `shopware` (5 and 6), `salesforce-commerce-cloud`, `sap-commerce-cloud` |
| PIM | `akeneo-pim`, `atropim`, `pimcore` |
| Help desk, docs | `zendesk`, `freshworks-freshdesk`, `intercom`, `kovai-document360`, `servicenow`, `salesforce-service-cloud`, `salesforce-knowledge`, `madcap-flare`, `atlassian-jira`, `atlassian-confluence` (self-hosted) |
| Email, marketing | `mailchimp`, `hubspot`, `salesforce-marketing-cloud` |
| Enterprise CMS (roadmap) | `rws-tridion`, `opentext` |
| Documentation and office | `paligo`, `veeva-vault`, `articulate`, `microsoft-sharepoint`, `google-docs` |
| Design | `figma`; `adobe-indesign`, `adobe-illustrator` (context: an enterprise Adobe account) |
| Collaboration | `notion`, `salesforce-slack`, `monday-com`, `atlassian-trello`, `adobe-workfront` |
| Developer tools | `github`, `gitlab`, `atlassian-bitbucket` |
| Data and BI | `microsoft-power-bi`, `salesforce-tableau`, `snowflake` |
| AI | `claude-chatgpt-and-copilot` (company accounts with Anthropic or OpenAI; the evidence says which), `mistral-ai` |
| Automation | `n8n` |
| Workplace (context) | `microsoft-365`, `google-workspace`, `atlassian-cloud`, `salesforce` |
| Front-end frameworks (context) | `react` (Next.js, Gatsby and Remix sites count too), `vuejs` (Nuxt too), `angular`, `angularjs`, `svelte`, `sveltekit`, `remix` (Remix / React Router), `alpinejs`, `htmx` |
| Web servers (context) | `nginx`, `apache`, `iis`, `litespeed`, `caddy`, `openresty`, `express` (Node.js), `kestrel` (ASP.NET Core) |
| Hosting (context) | `vercel`, `netlify`, `railway`, `fly-io`, `render`, `github-pages`, `cloudflare-pages`, `bolt` (bolt.new), `lovable`, `cloudflare` (CDN in front of the site), `cloudflare-bot-check` (Cloudflare's bot check answered instead of the page) |
| Swiss web hosts (context) | `hostpoint`, `infomaniak`, `cyon`, `nine`, `metanet`, `hosttech`, `green-ch`, `novatrend`, `webland`, `hostfactory`, `kreativmedia`, `swizzonic`, `netzone`, `exoscale` and `cloudscale` (clouds), `iway` |

Workplace tools are on a large share of all domains (Microsoft 365 on about a third of the top Swiss sites). They're filled in for every result but don't make a domain a result by themselves, unless you tick them under *Keep sites with*. The same goes for front-end frameworks, web servers and hosting (from the response headers, where `www.` points, or a host's verification record such as Lovable's `_lovable`; Replit isn't detected, it documents no fixed record): they describe a site (and show in the public website check) but aren't a reason to contact it. Frameworks are read from the page the server sends, so a site built only in the browser shows none; the web server comes from the `Server` header, which behind a CDN such as Cloudflare names the CDN, so no server is shown then. Sites scanned before 26 December 2026 show frameworks, servers, Webflow and the systems added that day (builders, WooCommerce, Shopware, Commerce Cloud, SAP Commerce, the CMS and translation tools above) after their next scan. Not detected: FirstSpirit (no fixed marker) and MotionPoint's enterprise proxy (no documented trace).

**Swiss web hosts** come from two DNS records of sites that have a homepage: the domain's nameservers (`ns1.cyon.ch`: the DNS is managed at cyon, usually together with the web hosting and e-mail, but not always) and the reverse DNS name of the website's IP address (`s123.cyon.net`: the server is at cyon). The evidence says which: `ns(…)`, `ptr(…)` or both. A site behind a CDN, or with DNS at one host and the server at another, shows what each record says (DNS at Hostpoint, server at Nine). Hosts without their own nameservers or server names (resellers, hosting on AWS or Azure) aren't shown. Sites scanned before 27 December 2026 show their Swiss host after their next scan. The reverse DNS name is read even when a site blocks the scanner (Cloudflare's bot check in front of Lovable sites, for example), so such a site still shows its host, here Lovable.

**Cloudflare bot check.** When a site answers with Cloudflare's bot check instead of its homepage, the result gets *Cloudflare bot check* (context only, with the evidence) and the public check and *Scan a website* say so: the page couldn't be read, so only DNS signals count and the CMS, languages and title may be missing. A browser usually gets through; the scanner doesn't try to.

Every integration on the integrations site that leaves a trace on a website is covered, including those in development (Webflow, Wix, Mailchimp, Drupal API v2: the same sites as Drupal), on the roadmap or requested. Not scanned, because they leave no trace on a website or in DNS: Plytix, Quanos, MadCap IXIA CCMS, Trados Studio, MultiTerm, Quickterm, TermWeb, CorelDRAW, UiPath, Blackbird, BeLazy, Looker, Gemini, Llama, Cohere, Grok, Snowflake CoWork and plain Git. Some signals are weak (a GitHub link, a Power BI entry in a security header, the Adobe record): the evidence column says which one it was.

## The CSV

One row per domain with at least one tool, best rank first. Columns: `domain, rank`, `sources` (where the domain came from), `tranco_rank`, `cc_rank` (Common Crawl harmonic-centrality rank), `cc_hosts` (hosts Common Crawl saw under it: a size signal), `tags` (columns of your uploads, `Status: Kunde; Owner: …`), `tools`, the tools by category (`cms, ecommerce, pim, email, marketing, support, docs, design, collaboration, developer, data, ai, automation, workplace, ssg, frontend, server, hosting`; `ssg` is site generators and frameworks such as Hugo, Jekyll, Astro, Next.js; `frontend` front-end frameworks; `server` the web server), `evidence` (short labels of the signals per tool, e.g. `zendesk:spf+cname(support→acme.zendesk.com)`), `details` (what exactly was found, one line per tool in words with the concrete item, e.g. `strapi: The subdomain cms.acme.ch exists and its page https://cms.acme.ch/admin shows <title>Strapi Admin</title>`; verification tokens are shortened), `generator` (often with a version), `hubspot_portal, hubspot_region, hubspot_products`, `lang, languages, multilingual, title, final_url, offsite` (redirects to another site: parked domains), `uid, match` (`uid` = CHE number from the site; `imprint` = the company name the imprint gives, found in Zefix with exactly that name; `name` = unique match on the domain name, check it), `imprint_names` (the company names read from the imprint, with postcode and town), `company, legal_form, seat, zip, reg_status`, `size_hint` (`≤10 FTE (no auditor)`: an AG, GmbH or cooperative without an auditor, which the law allows only with at most 10 full-time staff; `Big Four auditor`: audited by PwC, KPMG, EY or Deloitte, usually a larger company; `audited`; `sole proprietorship`, `partnership`, `public body`), `founded` (date of the register entry, or `before 2016` when the company is older than the online gazette), `capital` (share capital as last published since 2016, often empty for older companies), `auditor, branches`, `taken_over` (companies it has absorbed), `purpose, register_url`, `dns_error`. UTF-8 with BOM; cells that would start a formula in Excel get a leading apostrophe.

Headcount and revenue aren't in any free Swiss register (the federal business register keeps headcounts confidential); `size_hint` is the closest free signal. The page shows the size hint, the year the company was registered and the capital under the company name (a brand can be older than the company that runs it today).

Use the results for research and personalised contact, not for bulk cold email (Swiss UWG Art. 3 lit. o).

## Errors

| Code | Meaning |
| --- | --- |
| `no_list` | The list doesn't exist or is empty: refresh or upload it first. |
| `no_domains` | The uploaded file has no .ch or .li domains. |
| `already_running` | That list is being downloaded already. |
| `built_in_list` | Tranco and Common Crawl are refreshed, not deleted. |
| `not_running`, `not_paused`, `job_running` | The job isn't in a state for that action (e.g. delete a running job: pause it first). |
| `payload_too_large` | Uploaded lists up to 30 MB. |
| `disk_full` | The database disk is 85 % full: upload refused so the shared Postgres doesn't fill up. Ask Remy to make the volume larger. |
| `admin_only` | The *Access* list: only SuperAdmins see and change it. |
| `superadmin_only` | The page API: starting or managing runs and changing lists needs the `SuperAdmin` role (sign out and in again after getting it). |
| `bad_entry` | Not an address or a domain starting with `@`. |
| `signed_out`, `forbidden` | The session has ended (sign in again), or the request didn't come from Web Stack Atlas's own page. |
| `bad_email`, `link_invalid`, `mail_unavailable`, `mail_failed` | Signing up or in by e-mail: not an address; the link expired or was used (ask for a new one); e-mail isn't set up; SendGrid refused the mail. |
| `not_for_members`, `daily_limit` | A member asked for something only staff get, or has read the most sites for one day. |
| `bad_key_name`, `bad_key_days`, `too_many_keys` | The *API* tab: a key needs a name (up to 80 characters) and lasts 30, 90 or 365 days; everyone can have 10 keys. |

The API's own error codes (`no_key`, `bad_key`, `key_in_url`, `bad_domain`, `not_scanned`, `rate_limited`, `busy`) are listed in the [API documentation](https://www.webstackatlas.com/api/docs#lim-h).

## Activity

What the service did in the background, newest first: downloads (start, every 10 %, done or why they failed), scans (started, done, paused, failed, continued after a restart), pages it skipped because reading them took too long, uploads, changes to the Access list and restarts. It's the *Activity* tab (a red number on it counts errors you haven't seen); it updates every 5 seconds and shows how full the database disk is. When the database itself is down, the service still shows what it kept in memory since it started.

## Members (sign up by e-mail)

Anyone can sign up on the public page (*Sign up*) or on the sign-in screen with an e-mail address. There's no password: each sign-in sends a link that works once, for 15 minutes (it comes from the SendGrid sender set on Railway). Members see:

- the results and the Domains tab: which systems each site runs, the evidence for each, its languages and page title, filtered by system, category, country and language, sorted by rank, number of systems, languages, subdomains or domain;
- *Scan a website* at the top of the Scans tab (any public website address, as on the public page) and *Scan now* on the Domains tab: 10 websites an hour (`MEMBER_SCANS_PER_HOUR`).

They don't see company data, agencies, lead scores, upload lists or tags, the Reports, Agencies, Activity, API and Access tabs, and can't download CSVs, create API keys or start runs. A member reads at most 2,000 sites a day (`MEMBER_ROWS_PER_DAY`), so the table can't be copied out page by page. SuperAdmins see every member on the *Access* tab and can block one (signed out at once, no more links) or unblock them. Staff who also sign up by e-mail are members in that session: sign in with Supertext for the full view.

## API

For your own scripts and tools: look up a domain's latest result, scan a domain now, list everything Web Stack Atlas recognises, and, with a key a SuperAdmin allowed to, start and stop runs. The full reference, with examples, is at **https://www.webstackatlas.com/api/docs** (the OpenAPI file: https://www.webstackatlas.com/api/v1/openapi.json).

**Your key.** On the *API* tab, name a key after where it's used (*CRM sync*), choose 30 days, 90 days or a year, and *Create key*. Copy it at once: it's shown only this one time (only a fingerprint of it is stored). Everyone signed in can have 10 keys. *Revoke* stops a key at once. SuperAdmins also see everyone's keys under *Everyone's keys* and can revoke them, e.g. when someone leaves. A key can see what its owner can see on the page; it stops working when it expires, is revoked, or when its owner was let in by the *Access* list and the entry is removed.

**Calls.** Send the key in the `Authorization` header, never in an address:

```
curl -H "Authorization: Bearer $WSA_KEY" https://www.webstackatlas.com/api/v1/domains/example.ch
curl -X POST -H "Authorization: Bearer $WSA_KEY" -H "Content-Type: application/json" -d '{"domain": "example.ch"}' https://www.webstackatlas.com/api/v1/scans
curl -H "Authorization: Bearer $WSA_KEY" https://www.webstackatlas.com/api/v1/technologies
```

- `GET /api/v1/domains/{domain}`: the latest stored result: systems (with category, whether context only, Supertext's plugin and its page, and the evidence in sentences), languages, title, final address, the company from the commercial register (Switzerland and Liechtenstein), the web agency and the lead score. `404 not_scanned` for a domain never scanned.
- `POST /api/v1/scans` with `{"domain": "example.ch"}`: scans it now and answers the same, plus `stored`. Domains on the lists are stored (with company data), like *Scan now*; others are answered, not stored.
- `GET /api/v1/technologies`: everything recognised, with category, plugin and signals.

**Runs (SuperAdmins).** A SuperAdmin can tick *Allow starting and stopping scans* when creating a key; the key is marked *May start and stop scans*. It can then start runs like the *New scan* form, see where they stand and stop them:

```
curl -X POST -H "Authorization: Bearer $WSA_KEY" -H "Content-Type: application/json" \
  -d '{"list": "all", "countries": ["ch", "li"], "found": true}' https://www.webstackatlas.com/api/v1/runs
curl -H "Authorization: Bearer $WSA_KEY" https://www.webstackatlas.com/api/v1/runs/scan-2026-12-27-abc123
curl -X POST -H "Authorization: Bearer $WSA_KEY" https://www.webstackatlas.com/api/v1/runs/scan-2026-12-27-abc123/stop
```

- `POST /api/v1/runs`: the form's choices as JSON: `list` (`all`, `tranco`, `commoncrawl` or an upload's id); with `all` also `source`, `countries`, and one of `unscanned`, `found`, `nothing`; a batch with `trial` (and `pick`: `top` or `random`, `perCountry`); `only` (technology ids); `subdomains` and `akeneoCertificates` (default on) and `companyData` (Zefix, default **off** through the API, it makes a run much slower); `name`. The same checks as the form; unknown fields are refused.
- `GET /api/v1/runs` and `GET /api/v1/runs/{id}`: status, totals, domains per second and results per technology so far.
- `POST /api/v1/runs/{id}/stop`: stops it for good; the results so far stay.

Other keys get `403 runs_not_allowed`. The activity log names the key and its owner for every run started or stopped this way. A key can't learn that its owner lost the SuperAdmin role (there's no sign-in to check), so it keeps the right until it expires or is revoked: give such keys 30 days and revoke them when someone leaves. Before you release a new version, check that no run started this way is going (*Activity*, or `GET /api/v1/runs`).

Per key and hour: 1,000 calls, of which 60 scans (Railway settings `API_REQUESTS_PER_HOUR`, `API_SCANS_PER_HOUR`). A SuperAdmin can tick *No hourly limit* when creating a key (marked *No hourly limit* in the list): that key isn't held to either number, e.g. for a bulk look-up from your own script. For a key that already exists, SuperAdmins press *No hourly limit* next to it (in their own list or under *Everyone's keys*), and *Limit hourly* to put the limit back; it applies from the next call, and the activity log says who changed it. Three domains are still scanned at a time across the service (`429 busy` beyond that), and the key keeps this until it expires or is revoked. A call with a key in the address (`?key=`, `?api_key=`, `?token=`, …) is refused: revoke that key, addresses end up in logs.

## Access

Who can sign in with a Supertext account: always the roles `Administrator` and `SuperAdmin` and the addresses set on Railway (`OIDC_ALLOWED_EMAILS`), plus the addresses and `@domains` on the *Access* tab. Everyone signed in looks at results, domains and activity, downloads CSVs and creates their own API keys. Only **SuperAdmins** (Person Service role `SuperAdmin`) start and manage runs, update and upload lists, and see and change the *Access* list. People on the list sign in with their own Supertext account as usual; removing their entry signs them out at their next click.

**Requests** at the top of the *Access* tab come from the public page's *Request access* form, newest first, with name, company, address, note and when they asked. *Approve* puts the address on the list (they can sign in with a Supertext account for that address); *Reject* removes the request without telling them. Open requests are kept for 90 days. The card also says whether new requests are e-mailed. The e-mail links straight to this tab (`#access`).
