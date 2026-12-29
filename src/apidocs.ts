import { VERSION } from './version.js';

/**
 * The API's documentation: a public page at /api/docs and the OpenAPI file at /api/v1/openapi.json.
 * Both describe /api/v1 (scan/api.ts); keep them in step with it and with docs/USER_GUIDE.md → API.
 */

const ERRORS: [code: string, status: number, when: string][] = [
  ['no_key', 401, 'No Authorization header, or not “Bearer wsa_…”.'],
  ['bad_key', 401, 'The key is unknown, revoked or expired, or its owner can no longer sign in.'],
  ['key_in_url', 400, 'A key was sent in the address (?key=, ?api_key=, ?token=, …). Send it in the header, and revoke that key: addresses end up in logs.'],
  ['bad_domain', 400, 'Not a domain Web Stack Atlas covers.'],
  ['not_scanned', 404, 'The domain hasn’t been scanned yet; scan it with POST /scans.'],
  ['rate_limited', 429, 'The key’s calls or scans for this hour are used up.'],
  ['busy', 429, 'Three domains are being scanned already; try again in a moment.'],
  ['runs_not_allowed', 403, 'The key may not start or stop scans (runs): only a key a SuperAdmin created with “Allow starting scans” may.'],
  ['invalid_request', 400, 'The body of POST /runs isn’t valid: not JSON, an unknown field, or a choice that doesn’t fit (the message says which).'],
  ['no_list', 400, 'The list of POST /runs doesn’t exist or is empty, or no domain matches the choice.'],
  ['not_found', 404, 'No run with that id.'],
  ['not_running', 409, 'The run can’t be stopped: it has finished, failed or was stopped already.'],
];

const RUN_EXAMPLE = `{
  "list": "all",
  "source": null,
  "found": true,
  "countries": ["ch", "li"],
  "subdomains": true,
  "akeneoCertificates": true,
  "companyData": false,
  "name": "Switzerland, sites with a result"
}`;

const SYSTEM_EXAMPLE = `{
  "domain": "example.ch",
  "scannedAt": "2026-12-26T09:12:44.120Z",
  "found": true,
  "systems": [
    {
      "id": "typo3",
      "name": "TYPO3",
      "category": "cms",
      "categoryName": "CMS",
      "contextOnly": false,
      "plugin": "live",
      "link": "https://integrations.supertext.com/en/integrations/typo3",
      "evidence": ["The homepage says it's made with \\"TYPO3 CMS\\" (generator tag)"]
    },
    {
      "id": "nginx",
      "name": "nginx",
      "category": "server",
      "categoryName": "Web server",
      "contextOnly": true,
      "plugin": null,
      "link": null,
      "evidence": ["The server answers with the header server: nginx"]
    }
  ],
  "languages": ["de", "fr", "it"],
  "mainLanguage": "de",
  "title": "Example AG – Home",
  "finalUrl": "https://www.example.ch/de/",
  "company": {
    "name": "Example AG", "uid": "CHE-123.456.789", "match": "uid", "legalForm": "AG", "seat": "Zürich", "zip": "8001",
    "status": "active", "founded": "1998", "size": "audited", "registerUrl": "https://www.zefix.ch/…"
  },
  "agency": { "name": "Muster Digital", "url": "https://muster.ch" },
  "lead": { "score": 72, "reasons": ["plugin for TYPO3", "3 languages (de fr it)"] }
}`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const API_DOCS_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Web Stack Atlas API</title>
<meta name="description" content="The Web Stack Atlas API: look up a domain's systems, languages, company and agency, scan a domain now, and list the technologies Web Stack Atlas detects.">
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
    <a href="/compare">Compare</a>
    <a href="/api/docs" aria-current="page">API</a>
    <a href="/#access">Request access</a>
  </nav>
  <a class="signin" href="/auth/login?next=/ui/web-stack-atlas">Sign in</a>
</header>

<main class="doc">
<section class="hero doc-hero" aria-labelledby="api-h">
  <div class="hero-text">
    <h1 id="api-h">Web Stack Atlas API</h1>
    <p class="lede">Ask for one website’s systems, languages, company and web agency, have a website scanned now, list everything Web Stack Atlas recognises, and, with a SuperAdmin’s key, start and stop scans of many domains. For people with access to Web Stack Atlas, with a key they create themselves.</p>
    <p class="small">Base address <code>https://www.webstackatlas.com/api/v1</code> · JSON · <a href="/api/v1/openapi.json">OpenAPI file</a> · version ${VERSION}</p>
  </div>
</section>

<section class="band" aria-labelledby="key-h">
  <h2 id="key-h">Your key</h2>
  <ol class="steps">
    <li><a href="/auth/login?next=/ui/web-stack-atlas">Sign in</a> with your Supertext account and open the <strong>API</strong> tab.</li>
    <li>Name the key after where you’ll use it, choose how long it lasts (30 days, 90 days or a year) and create it.</li>
    <li>Copy it straight away: it’s shown once. Only a fingerprint of it is stored, so nobody can show it to you again.</li>
  </ol>
  <p>Send it with every call in the <code>Authorization</code> header:</p>
  <pre><code>curl -H "Authorization: Bearer $WSA_KEY" https://www.webstackatlas.com/api/v1/domains/example.ch</code></pre>
  <p>Never put a key in an address: calls with <code>?key=</code>, <code>?api_key=</code>, <code>?token=</code> and the like are refused. Revoke a key you no longer need, or one that was shared by mistake, on the API tab. A key stops working when it expires, when it’s revoked, and when its owner can no longer sign in to Web Stack Atlas (removed from the access list).</p>
</section>

<section class="band" aria-labelledby="ep-h">
  <h2 id="ep-h">Endpoints</h2>

  <h3 id="get-domain"><code>GET /domains/{domain}</code></h3>
  <p>The latest stored result for a domain: what runs it, with the evidence for each system, its languages and title, and for Swiss and Liechtenstein companies the entry in the commercial register, plus the web agency credited on the site and the lead score. Works for every domain Web Stack Atlas has scanned; <code>404 not_scanned</code> for the others.</p>
  <pre><code>curl -H "Authorization: Bearer $WSA_KEY" https://www.webstackatlas.com/api/v1/domains/example.ch</code></pre>
  <pre><code>${esc(SYSTEM_EXAMPLE)}</code></pre>
  <dl class="fields">
    <div><dt><code>found</code></dt><dd>True when at least one system beyond the context-only ones was found.</dd></div>
    <div><dt><code>systems[].contextOnly</code></dt><dd>Microsoft 365, Google Workspace and similar records, front-end frameworks (React, Vue.js, Angular, …) and web servers (nginx, Apache, IIS, …). They describe the site but don’t make it a result on their own.</dd></div>
    <div><dt><code>systems[].plugin</code></dt><dd><code>live</code> when Supertext has a plugin for it, <code>planned</code> when one is in development or on the roadmap, else <code>null</code>; <code>link</code> is its page on integrations.supertext.com.</dd></div>
    <div><dt><code>company</code></dt><dd>Only for companies in the Swiss or Liechtenstein commercial register; <code>match</code> says how it was found (<code>uid</code>, <code>imprint</code> or <code>name</code>: check name matches).</dd></div>
    <div><dt><code>lead</code></dt><dd>0 to 100, with the reasons. Higher: a Supertext plugin, several languages, a translation tool, a bigger company.</dd></div>
  </dl>
  <p class="small">A domain that was scanned with nothing but context-only findings (say only nginx and React) has those in <code>systems</code> without evidence, and <code>null</code> for the rest.</p>

  <h3 id="post-scan"><code>POST /scans</code></h3>
  <p>Scans one domain now and answers with the same fields as above, plus <code>stored</code>. A domain on Web Stack Atlas’s lists (2.3 million in 32 European countries) is stored with its company data, like <em>Scan now</em> on the Domains tab. Any other domain is scanned and answered, but not stored. A scan takes from a few seconds to about a minute.</p>
  <pre><code>curl -X POST -H "Authorization: Bearer $WSA_KEY" -H "Content-Type: application/json" \
  -d '{"domain": "example.ch"}' https://www.webstackatlas.com/api/v1/scans</code></pre>
  <p>Domains: the 32 country domains Web Stack Atlas covers (<code>.ch</code>, <code>.li</code>, <code>.de</code>, <code>.fr</code>, <code>.it</code>, <code>.at</code>, …) and <code>.com</code>, <code>.net</code>, <code>.org</code>, <code>.eu</code>, <code>.io</code>, <code>.info</code>, <code>.biz</code>, <code>.swiss</code>, <code>.app</code>, <code>.dev</code>, <code>.shop</code>, <code>.online</code>, <code>.site</code>, <code>.co</code>, <code>.me</code>, <code>.ai</code>, <code>.xyz</code>, <code>.tech</code>, <code>.studio</code>, <code>.agency</code>, <code>.digital</code>, <code>.cloud</code> and a few more. An address like <code>https://www.example.ch/de/</code> is read as <code>example.ch</code>.</p>

  <h3 id="get-tech"><code>GET /technologies</code></h3>
  <p>Everything Web Stack Atlas recognises: id, name, category, whether it’s context only, Supertext’s plugin for it, and how it’s recognised (<code>signals</code>, the same as “How detection works” on the staff page).</p>
  <pre><code>curl -H "Authorization: Bearer $WSA_KEY" https://www.webstackatlas.com/api/v1/technologies</code></pre>

  <h3 id="runs">Runs: <code>GET /runs</code>, <code>POST /runs</code>, <code>GET /runs/{id}</code>, <code>POST /runs/{id}/stop</code></h3>
  <p>Start and stop scans of many domains, like the <em>New scan</em> form on the staff page. Only for keys a SuperAdmin created with <em>Allow starting scans</em> on the API tab; other keys get <code>403 runs_not_allowed</code>. Such a key keeps this right until it expires or is revoked: give it a short life. One run goes at a time; a new one waits behind the current one and replaces the finished ones in the list (their results stay with the domains).</p>
  <pre><code>curl -X POST -H "Authorization: Bearer $WSA_KEY" -H "Content-Type: application/json" \
  -d @run.json https://www.webstackatlas.com/api/v1/runs</code></pre>
  <pre><code>${esc(RUN_EXAMPLE)}</code></pre>
  <dl class="fields">
    <div><dt><code>list</code></dt><dd><code>all</code> (all known domains), <code>tranco</code>, <code>commoncrawl</code> or the id of an upload.</dd></div>
    <div><dt><code>source</code>, <code>countries</code></dt><dd>Only with <code>all</code>: one source (<code>tranco</code>, <code>commoncrawl</code>, <code>upload</code> or an upload’s id) and country domains (<code>["ch", "li"]</code>).</dd></div>
    <div><dt><code>unscanned</code>, <code>found</code>, <code>nothing</code></dt><dd>Only with <code>all</code>, at most one: domains never scanned, domains with a result, or domains scanned with nothing found.</dd></div>
    <div><dt><code>trial</code>, <code>pick</code>, <code>perCountry</code></dt><dd>A batch instead of everything: <code>trial</code> domains, the best ranked (<code>top</code>, default) or a <code>random</code> sample; <code>perCountry: true</code> for that many per country.</dd></div>
    <div><dt><code>only</code></dt><dd>Technology ids (see <code>GET /technologies</code>) to keep; leave it out to keep every result.</dd></div>
    <div><dt><code>subdomains</code>, <code>akeneoCertificates</code>, <code>companyData</code></dt><dd>Probe subdomains (default on), look Akeneo Cloud up in the certificate logs (default on), read company data from Zefix (default <em>off</em> here; it makes a run much slower).</dd></div>
  </dl>
  <p><code>GET /runs/{id}</code> shows where a run stands: <code>status</code> (<code>queued</code>, <code>running</code>, <code>enriching</code> (reading company data), <code>paused</code>, <code>done</code>, <code>failed</code>, <code>cancelled</code>), <code>total</code>, <code>processed</code>, <code>matches</code>, <code>errors</code>, domains per second (<code>rate</code>) and the results per technology so far (<code>counts</code>). <code>POST /runs/{id}/stop</code> stops it for good (the results found so far stay); <code>202</code> with <code>"stopping": true</code> while the running one winds down. The results are the domains’ results: look them up with <code>GET /domains/{domain}</code> or on the staff page.</p>
</section>

<section class="band" aria-labelledby="lim-h">
  <h2 id="lim-h">Limits and errors</h2>
  <p>Per key and hour: 1,000 calls, of which 60 scans; keys a SuperAdmin created with <em>No hourly limit</em> aren’t held to these. Across the service, three domains are scanned at a time. Errors come as <code>{"error": {"code": "…", "message": "…"}}</code>; the codes stay the same, the messages may change.</p>
  <div class="cmp-wrap">
    <table class="cmp errs">
      <thead><tr><th scope="col">Code</th><th scope="col">Status</th><th scope="col">When</th></tr></thead>
      <tbody>
${ERRORS.map(([code, status, when]) => `        <tr><th scope="row" data-tool="Code"><code>${code}</code></th><td data-tool="Status">${status}</td><td data-tool="When">${esc(when)}</td></tr>`).join('\n')}
      </tbody>
    </table>
  </div>
</section>
</main>
</body>
</html>`;

/** The OpenAPI 3.1 description of /api/v1. */
export function openApi(publicUrl: string) {
  const err = { $ref: '#/components/responses/Error' };
  const site = {
    type: 'object',
    required: ['domain', 'scannedAt', 'found', 'systems', 'languages'],
    properties: {
      domain: { type: 'string', example: 'example.ch' },
      scannedAt: { type: ['string', 'null'], format: 'date-time' },
      found: { type: 'boolean', description: 'At least one system beyond the context-only ones.' },
      systems: { type: 'array', items: { $ref: '#/components/schemas/System' } },
      languages: { type: 'array', items: { type: 'string', example: 'de' } },
      mainLanguage: { type: ['string', 'null'] },
      title: { type: ['string', 'null'] },
      finalUrl: { type: ['string', 'null'] },
      company: {
        type: ['object', 'null'],
        description: 'Swiss and Liechtenstein companies from the commercial register.',
        properties: Object.fromEntries(['name', 'uid', 'match', 'legalForm', 'seat', 'zip', 'status', 'founded', 'size', 'registerUrl'].map((k) => [k, { type: ['string', 'null'] }])),
      },
      agency: { type: ['object', 'null'], properties: { name: { type: 'string' }, url: { type: ['string', 'null'] } } },
      lead: { type: ['object', 'null'], properties: { score: { type: 'integer', minimum: 0, maximum: 100 }, reasons: { type: 'array', items: { type: 'string' } } } },
    },
  };
  return {
    openapi: '3.1.0',
    info: {
      title: 'Web Stack Atlas API',
      version: VERSION,
      description: 'Systems, languages, company and web agency of European websites. Create a key on the API tab of the staff page and send it as a bearer token. Documentation: ' + `${publicUrl}/api/docs`,
    },
    servers: [{ url: `${publicUrl}/api/v1` }],
    security: [{ apiKey: [] }],
    paths: {
      '/domains/{domain}': {
        get: {
          operationId: 'getDomain',
          summary: 'The latest stored result for a domain',
          parameters: [{ name: 'domain', in: 'path', required: true, schema: { type: 'string' }, example: 'example.ch' }],
          responses: { 200: { description: 'The result', content: { 'application/json': { schema: { $ref: '#/components/schemas/Site' } } } }, 400: err, 401: err, 404: err, 429: err },
        },
      },
      '/scans': {
        post: {
          operationId: 'scanDomain',
          summary: 'Scan one domain now',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['domain'], properties: { domain: { type: 'string', example: 'example.ch' } } } } } },
          responses: {
            200: {
              description: 'The fresh result; stored when the domain is on Web Stack Atlas’s lists',
              content: { 'application/json': { schema: { allOf: [{ $ref: '#/components/schemas/Site' }, { type: 'object', properties: { stored: { type: 'boolean' } } }] } } },
            },
            400: err, 401: err, 429: err,
          },
        },
      },
      '/runs': {
        get: {
          operationId: 'listRuns',
          summary: 'The runs (scans of many domains): only keys that may start scans',
          responses: { 200: { description: 'The runs', content: { 'application/json': { schema: { type: 'object', properties: { runs: { type: 'array', items: { $ref: '#/components/schemas/Run' } } } } } } }, 401: err, 403: err, 429: err },
        },
        post: {
          operationId: 'startRun',
          summary: 'Starts a run like the staff page’s New scan form',
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RunRequest' } } } },
          responses: { 201: { description: 'The run, queued', content: { 'application/json': { schema: { type: 'object', properties: { run: { $ref: '#/components/schemas/Run' } } } } } }, 400: err, 401: err, 403: err, 429: err },
        },
      },
      '/runs/{id}': {
        get: {
          operationId: 'getRun',
          summary: 'Where a run stands',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'The run', content: { 'application/json': { schema: { type: 'object', properties: { run: { $ref: '#/components/schemas/Run' } } } } } }, 401: err, 403: err, 404: err, 429: err },
        },
      },
      '/runs/{id}/stop': {
        post: {
          operationId: 'stopRun',
          summary: 'Stops a run for good (results so far stay)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            200: { description: 'Stopped', content: { 'application/json': { schema: { type: 'object', properties: { run: { $ref: '#/components/schemas/Run' }, stopping: { type: 'boolean' } } } } } },
            202: { description: 'Stopping (the running one winds down)', content: { 'application/json': { schema: { type: 'object', properties: { run: { $ref: '#/components/schemas/Run' }, stopping: { type: 'boolean' } } } } } },
            401: err, 403: err, 404: err, 409: err, 429: err,
          },
        },
      },
      '/technologies': {
        get: {
          operationId: 'listTechnologies',
          summary: 'Everything Web Stack Atlas recognises',
          responses: {
            200: {
              description: 'The technologies',
              content: { 'application/json': { schema: { type: 'object', properties: { technologies: { type: 'array', items: { $ref: '#/components/schemas/Technology' } }, pluginsReadAt: { type: ['string', 'null'], format: 'date-time' } } } } },
            },
            401: err, 429: err,
          },
        },
      },
    },
    components: {
      securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', bearerFormat: 'wsa_…', description: 'A key from the API tab of the staff page. Never in the URL.' } },
      responses: {
        Error: {
          description: 'An error. Codes: ' + ERRORS.map(([c, s]) => `${c} (${s})`).join(', '),
          content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string', enum: ERRORS.map(([c]) => c) }, message: { type: 'string' } } } } } } },
        },
      },
      schemas: {
        Site: site,
        System: {
          type: 'object',
          properties: {
            id: { type: 'string', example: 'typo3' },
            name: { type: 'string', example: 'TYPO3' },
            category: { type: 'string', example: 'cms' },
            categoryName: { type: 'string', example: 'CMS' },
            contextOnly: { type: 'boolean' },
            plugin: { type: ['string', 'null'], enum: ['live', 'planned', null] },
            link: { type: ['string', 'null'] },
            evidence: { type: 'array', items: { type: 'string' } },
          },
        },
        RunRequest: {
          type: 'object',
          required: ['list'],
          additionalProperties: false,
          properties: {
            list: { type: 'string', example: 'all' }, source: { type: ['string', 'null'] }, countries: { type: 'array', items: { type: 'string' }, example: ['ch', 'li'] },
            unscanned: { type: 'boolean' }, found: { type: 'boolean' }, nothing: { type: 'boolean' },
            trial: { type: 'integer', minimum: 1 }, pick: { type: 'string', enum: ['top', 'random'] }, perCountry: { type: 'boolean' },
            only: { type: 'array', items: { type: 'string' } }, subdomains: { type: 'boolean', default: true }, akeneoCertificates: { type: 'boolean', default: true },
            companyData: { type: 'boolean', default: false }, name: { type: 'string', maxLength: 100 },
          },
        },
        Run: {
          type: 'object',
          properties: {
            id: { type: 'string' }, name: { type: 'string' }, status: { type: 'string', enum: ['queued', 'running', 'enriching', 'paused', 'done', 'failed', 'cancelled'] },
            list: { type: 'string' }, listName: { type: 'string' }, pick: { type: 'string' }, limit: { type: ['integer', 'null'] }, filter: { type: ['object', 'null'] },
            only: { type: 'array', items: { type: 'string' } }, subdomains: { type: 'boolean' }, companyData: { type: 'boolean' }, akeneoCertificates: { type: 'boolean' },
            total: { type: 'integer' }, processed: { type: 'integer' }, matches: { type: 'integer' }, errors: { type: 'integer' }, rate: { type: 'number' },
            createdAt: { type: 'string', format: 'date-time' }, startedAt: { type: ['string', 'null'], format: 'date-time' }, finishedAt: { type: ['string', 'null'], format: 'date-time' },
            error: { type: ['string', 'null'] }, counts: { type: 'object', additionalProperties: { type: 'integer' } },
          },
        },
        Technology: {
          type: 'object',
          properties: {
            id: { type: 'string' }, name: { type: 'string' }, category: { type: 'string' }, categoryName: { type: 'string' },
            contextOnly: { type: 'boolean' }, plugin: { type: ['string', 'null'], enum: ['live', 'planned', null] }, link: { type: ['string', 'null'] },
            signals: { type: 'array', items: { type: 'object', properties: { where: { type: 'string' }, pattern: { type: 'string' } } } },
          },
        },
      },
    },
  };
}
