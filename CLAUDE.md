# Working on this repository

**Web Stack Atlas**: an internal service on Railway with a staff page and a public page. It finds websites (Switzerland, Liechtenstein and 30 other European countries) that run a system Supertext integrates with, reads the company and the web agency behind them and scores them as leads. Staff sign in with their Supertext account; anyone else can sign up as a *member* with an e-mail address and a one-time sign-in link (systems only); scripts use the API (`/api/v1`) with a key a staff member created. There is no CLI or MCP. Split off from the Agent Toolbox's *stack scan* on 26 November 2026. Internal, English only. Repo `supertext/WebStackAtlas-Supertext-Translation` (was `Website-System-Scan` until 8 December 2026).

## Stack and commands

- Node 22, TypeScript 5, Hono, Vitest, `pg`; page fonts from `@fontsource-variable/inter` and `/lexend-exa` (served by the service, never from Google).
- Before committing: `npm run typecheck`, `npm test` (with `TEST_DATABASE_URL` for the Postgres tests when you can), `npm run build`, `bash scripts/smoke.sh` (built service + scan and Person Service stand-ins).
- Workflow changes: `actionlint` and `zizmor --offline .github/workflows`; third-party actions pinned to commit SHAs.
- Local run against the stand-ins: `docs/DEVELOPER.md` → *Local development*.

## Rules (always)

- Only `/health`, `/auth/*`, the pages' static files (`/`, `/compare`, `/landing.*`, `/ui/web-stack-atlas/…`), the API docs (`/api/docs`, `/api/v1/openapi.json`) and `/public/api/*` are public. `/public/api/*` gives aggregates only (counts and shares, never domains, companies, agencies or scores), the result of the one site a visitor asks about (systems, languages, title), one random example from the best ranked sites with a CMS or site generator (same fields), and takes access requests; its POSTs need `X-Web-Stack-Atlas-Public: 1` and the own `Origin`, and are rate limited. The page's data comes from `/ui/web-stack-atlas/api/*`, which needs the session cookie **and** the `X-Web-Stack-Atlas-UI: 1` header and refuses other origins; anything but GET/HEAD needs the SuperAdmin role, except creating and revoking one's own API keys (`/keys`, `/keys/revoke`). `/api/v1/*` needs an API key in `Authorization: Bearer` (never the session cookie); a key in the query is refused (`key_in_url`). Keys are created by a signed-in person, shown once, stored only as SHA-256 (`keys.ts`), expire (at most 365 days), and die with an Access-list entry. The API only reads, except `POST /scans` and the runs (`/api/v1/runs*`), which need a key a SuperAdmin created with `canRun`; never let another key write. Only a SuperAdmin's key may skip the hourly limits (`unlimited`). Never add a route that answers per-domain data without a signed-in person or their key, and never accept a token, key or session in a URL.
- Sign-in: OIDC against the Person Service, own client `Supertext.WebstackAtlas.UI` (set up like Supertext Plugin Health's), `Administrator` role (or the Access list) to look, `SuperAdmin` to change. Pages keep the referrer policy `same-origin` and sign out with `fetch`.
- Members (`members.ts`): sign up and in by e-mail link. The link's code is after `#` (never in the request line), posted by `/auth/email` to `/auth/email/verify`, stored only as SHA-256, 15 minutes, once. Members reach only the routes in `MEMBER_GET` (app.ts) plus `POST /scan-site`; `scan/index.ts` strips company, agency, lead score, tags and uploads from what they get, ignores lead/company sorts and filters, and limits rows per day and scans per hour. Never give members CSV, reports, agencies, activity, API keys, lists of uploads or anything that writes. Their addresses never go to a log or the activity log; SuperAdmins block them on the Access tab.
- Pages are static files with a strict CSP (`script-src 'self'`, no inline styles or scripts); values from scanned websites are set with `textContent` only, never `innerHTML`.
- **Never log** session secrets, cookies, OAuth codes, ID tokens, API keys (or their hashes), query strings or request bodies. The request log is method, path, status, duration. The smoke test greps the log for secrets; keep that.
- The secrets are `SESSION_SECRET` and the optional `MAIL_SENDGRID_API_KEY` (Railway variables). Names and addresses from access requests never go to a log or the activity log. Never put a secret in the repo, in chat or in logs.
- Outgoing calls go through `ctx.fetch` with base URLs from `src/config.ts`, except fetching the scanned websites (`scan/http.ts`, with the private-address guard). `SCAN_BASE_URL_FOR_TESTS` must stay refused when `NODE_ENV=production`.
- Reading a page goes through `withinTime` (`scan/guard.ts`); patterns that run over whole pages must stay linear (bounded quantifiers, anchored starts).
- Errors are `ToolError(status, code, message)` → `{"error": {code, message}}`. Codes are a contract with the page: don't rename them.
- Only state facts about the scanned sources (Tranco, Common Crawl, Zefix, vendors' signals) that you've checked on their own docs or sites; record them with a link in `docs/DEVELOPER.md` → *Facts* / *Sources*.
- The Postgres is shared with the CMS demos: big imports check the disk (`DB_VOLUME_MB`). Don't release while a run or a list download is going (check the logs for `[web-stack-atlas]`).
- One replica on Railway: in-memory state (runs in progress, pending sign-ins, caches) is fine, but say so in the docs.

## Docs (same commit)

`docs/INSTALLATION.md` (Remy: Railway, settings, sign-in client, data move), `docs/USER_GUIDE.md` (the page and the API), `docs/DEVELOPER.md` (architecture, detection, protocols, tests, releasing), `CHANGELOG.md` under *Unreleased* for every visible change, `README.md` a short overview; API changes also in `src/apidocs.ts` (the /api/docs page and the OpenAPI file). New settings: `src/config.ts`, `.env.example` and the settings table in INSTALLATION.

## Releases

`.github/workflows/release.yml` publishes when `CHANGELOG.md` gets a new `## X.Y.Z — YYYY-MM-DD` section and `package.json` has the same version. Never tag or create a release by hand. Railway deploys every push to `main`.

## Hosting

Railway project *supertext-cms-demos*, service **Web-Stack-Atlas** (`46cf7bfe-1ef8-459f-848c-0bfe886b381b`), https://www.webstackatlas.com (DNS at cyon) → port 8080, `Dockerfile` (set on the service; Railway ignores `railway.json`), health check `/health`, own database `supertext_web_stack_atlas` on the shared Postgres. Don't `export-ignore` anything the Dockerfile copies.

## Checks and alerts

Before starting work, look at open findings: `gh api 'repos/supertext/WebStackAtlas-Supertext-Translation/code-scanning/alerts?state=open'`, `…/secret-scanning/alerts?state=open`, open Dependabot PRs and the issue "Broken links in the docs". Fix what the task touches or what is quick.

## License

MIT (`LICENSE`, `package.json`; chosen by Remy on 8 December 2026). `"private": true` stays: it only keeps the package off npm.
