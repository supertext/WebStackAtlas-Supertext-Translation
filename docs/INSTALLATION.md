# Installation: Web Stack Atlas

For Remy: hosting on Railway, settings, the sign-in client, and moving the data over from the Agent Toolbox.

## Overview

- One Railway service, **Web-Stack-Atlas**, in the project *supertext-cms-demos*, built from this repository's `Dockerfile`. Every push to `main` deploys.
- Its own database **`supertext_web_stack_atlas`** on the shared Postgres (created on first start).
- Staff sign in with their Supertext account (Person Service, client `Supertext.WebstackAtlas.UI`). There is no token: nothing to hand out.
- `/` is a public page: Europe-wide statistics (counts only, no domains), a check of one website, and a form to request access. Requests show up on the *Access* tab and, with SendGrid set up (step 2, *E-mail*), are mailed to you.
- Outbound only: DNS lookups and web requests to the scanned sites, Tranco, Common Crawl, Zefix, crt.sh, integrations.supertext.com and, when set up, SendGrid.

## 1. Secret

Only one: the session secret, generated on your machine and put straight into Railway (never in the repo, a chat or a log):

```sh
openssl rand -base64 48     # SESSION_SECRET
```

Changing it later signs everyone out; nothing else depends on it.

Optional: a SendGrid API key for the access-request e-mails (`MAIL_SENDGRID_API_KEY`, see *E-mail* below). It goes into Railway the same way.

## 2. Railway

Service **Web-Stack-Atlas** in *supertext-cms-demos*:

- **Source:** the GitHub repo `supertext/WebStackAtlas-Supertext-Translation` (was `Website-System-Scan`; GitHub redirects the old name), branch `main`.
- **Build:** Dockerfile `Dockerfile` at the repo root (set on the service; Railway ignores `railway.json`).
- **Health check:** path `/health`.
- **Networking:** a public domain → port 8080 (**www.webstackatlas.com**, DNS at cyon: `www` CNAME to the target Railway shows; Railway's own `website-system-scan-production.up.railway.app` also answers).
- **Region:** like the other services (Amsterdam). **Replicas:** 1 (runs, pending sign-ins and caches live in the process).
- **Volume:** not needed: everything is in Postgres.

### Settings

| Variable | Required | Value |
| --- | --- | --- |
| `DATABASE_URL` | yes | `postgresql://${{Postgres.PGUSER}}:${{Postgres.PGPASSWORD}}@${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/supertext_web_stack_atlas` (the shared Postgres, own database, created on first start; was `supertext_system_scan`, which the service renames once when it finds it). Without it everything is in memory and lost on restart |
| `PUBLIC_URL` | yes | The service's address with `https://`, without trailing slash, e.g. `https://www.webstackatlas.com`. The Person Service sends people back to `<PUBLIC_URL>/auth/callback` |
| `OIDC_ISSUER` | yes | The Person Service: `https://www.supertext.com/person`. https only |
| `OIDC_CLIENT_ID` | yes | `Supertext.WebstackAtlas.UI`, Web Stack Atlas's own client (see *3. Sign-in*) |
| `SESSION_SECRET` | yes | From step 1 (at least 32 characters); signs the session cookies |
| `DB_VOLUME_MB` | no | Size of the Postgres volume in MB (Railway → Postgres → the volume → Settings), default `5000`; the volume is 20 GB, so set `20000`. Downloads and uploads stop at 85 % of it, so the shared database never fills up; `0` turns the check off. Change it when you resize the volume |
| `PORT` | no | `8080` (default; the domain routes to it) |
| `OIDC_ALLOWED_ROLES` | no | Person Service roles that may sign in and look, default `Administrator` |
| `OIDC_ALLOWED_EMAILS` | no | More people by address or domain (`ada@supertext.com, @supertext.com`). The *Access* tab does the same without a redeploy |
| `OIDC_SUPERADMIN_ROLES` | no | Roles that may also change things (start and manage runs, update and upload lists, the *Access* list), default `SuperAdmin` |
| `OIDC_SCOPES` | no | Default `openid profile email custom.profile` (`custom.profile` carries the role) |
| `OIDC_CLIENT_SECRET` | no | Only if the client has a secret; `Supertext.WebstackAtlas.UI` is PKCE without one |
| `SCAN_CONCURRENCY` | no | Domains scanned at the same time, default `40` (1–400). Each domain is ~25 DNS lookups and a few web requests; raise it if Railway's metrics show room |
| `SCAN_PAUSE_MS` | no | Pause of each of those after a domain, default `500` ms (0–10,000), to spread the load |
| `SCAN_DNS` | no | `auto` (default: plain DNS to the resolvers below, DNS over HTTPS if that doesn't answer), `udp` or `doh` |
| `SCAN_RESOLVERS` | no | Resolvers for plain DNS, default `1.1.1.1,8.8.8.8,9.9.9.9` |
| `SCAN_COMMONCRAWL_GRAPH` | no | The Common Crawl web graph release, default `cc-main-2026-may-jun-jul`. Common Crawl publishes a new one every few months |
| `SCAN_ZEFIX_RPS` | no | Zefix requests per second, default `2` |
| `SCAN_DNS_TIMEOUT_MS`, `SCAN_HTTP_TIMEOUT_MS` | no | Default `3000` and `8000` |
| `MAIL_SENDGRID_API_KEY` | no | SendGrid API key for the access-request e-mails. Without it (or without the next two) requests only appear on the *Access* tab |
| `MAIL_FROM` | no | Sender, a verified SendGrid sender identity, e.g. `Web Stack Atlas <scan@webstackatlas.com>` |
| `ACCESS_REQUEST_MAIL_TO` | no | Who gets the requests, e.g. `remy@supertext.com`. Reply goes to the person who asked |
| `MAIL_SENDGRID_API_BASE` | no | `https://api.sendgrid.com` (default) or `https://api.eu.sendgrid.com` for an EU-region SendGrid account; nothing else is accepted |
| `PUBLIC_SCANS_PER_HOUR` | no | New website scans one visitor (IP address) may start per hour on the public page, default `5`. Answers from stored results (scanned in the last 90 days) don't count |
| `PUBLIC_SCANS_PER_HOUR_TOTAL` | no | New public scans per hour for everyone together, default `60` |
| `API_REQUESTS_PER_HOUR` | no | Calls per API key and hour, default `1000` |
| `MEMBER_ROWS_PER_DAY` | no | Sites a member (signed up by e-mail) may read per day in the results and Domains tables, default `2000` |
| `MEMBER_SCANS_PER_HOUR` | no | Single websites a member may scan per hour, default `10`. Members need e-mail set up (`MAIL_SENDGRID_API_KEY`, `MAIL_FROM`, `ACCESS_REQUEST_MAIL_TO`): the sign-in links go out through SendGrid from `MAIL_FROM` |
| `API_SCANS_PER_HOUR` | no | Scans (`POST /api/v1/scans`) per API key and hour, default `60`. The service scans three domains at a time whatever the keys |

`SCAN_BASE_URL_FOR_TESTS` is for local tests only: the service refuses to start with it in production. It also refuses to start without the sign-in settings (nobody could use it), with a `SESSION_SECRET` shorter than 32 characters, or with an issuer or `PUBLIC_URL` that isn't https in production.

Check: `<PUBLIC_URL>/health` answers `{"status":"ok","version":"…"}`.

### E-mail (SendGrid, optional)

1. In SendGrid, verify the sender: *Settings → Sender Authentication*, best by authenticating the domain (`webstackatlas.com` or `supertext.com`); SendGrid only sends from a verified sender identity. Single sender verification is meant for testing.
2. Create an API key (*Settings → API Keys*) and put it into Railway as `MAIL_SENDGRID_API_KEY`, never in the repo or a chat.
3. Set `MAIL_FROM` to the verified address and `ACCESS_REQUEST_MAIL_TO` to yours, then deploy.
   With an **EU** SendGrid setup, SendGrid only sends for an EU subuser, with that subuser's API key, through `https://api.eu.sendgrid.com` (`MAIL_SENDGRID_API_BASE`) and with an EU dedicated IP address; otherwise it refuses with *User is not authorized to send mail based on their regional attribute*. A key of the parent (global) account goes with the default `https://api.sendgrid.com`.
4. Check: send a request on the public page. The *Activity* tab says *New access request (mailed)*; *the e-mail could not be sent, SendGrid says …* gives SendGrid's own reason; usually the API key or a `MAIL_FROM` that isn't a verified sender.

## 3. Sign-in with Supertext accounts

Staff open the page with their Supertext account (the same login as Supertext Plugin Health), through Web Stack Atlas's own Person Service client **`Supertext.WebstackAtlas.UI`**. Only the role `Administrator`, an address in `OIDC_ALLOWED_EMAILS`, or an address or domain on the page's *Access* tab gets in. A session lasts 12 hours; *Sign out* ends it here and at the Person Service.

1. **The client** (repository `Supertext.Person`, Azure DevOps): in `Supertext.Person.Web/charts/appsettings/appsettings.Starprod.k8s.sn.json` (production) and `appsettings.Starstage.k8s.sn.json` (staging), in `IdentityServer.Clients`:

   ```json
   {
     "Enabled": true,
     "ClientId": "Supertext.WebstackAtlas.UI",
     "ClientName": "Supertext WebstackAtlas",
     "AllowedGrantTypes": [ "authorization_code" ],
     "RequireClientSecret": false,
     "RequirePkce": true,
     "AllowAccessTokensViaBrowser": false,
     "AllowOfflineAccess": false,
     "RedirectUris": [
       "https://website-system-scan-production.up.railway.app/auth/callback",
       "https://www.webstackatlas.com/auth/callback"
     ],
     "PostLogoutRedirectUris": [
       "https://website-system-scan-production.up.railway.app/auth/signed-out",
       "https://www.webstackatlas.com/auth/signed-out"
     ],
     "AllowedScopes": [ "openid", "profile", "email", "custom.profile" ],
     "RequireConsent": false,
     "AlwaysIncludeUserClaimsInIdToken": true,
     "AccessTokenLifetime": 300
   }
   ```

   The addresses must match `PUBLIC_URL` exactly (with `www.`). Deploy the Person Service. Staging is shared: a later staging deploy of another branch drops the client again (*unauthorized_client: Unknown client or client not enabled*), so keep it on `develop`.
   Set `OIDC_ISSUER` to `https://www.supertext.com/person` for production, or `https://staging.supertext.com/person` to test against staging.
2. **Check:** open the page, *Sign in with Supertext*, sign in with a staff account.

Who may do what: everyone signed in looks at results, domains and activity and downloads CSVs. Only the role `SuperAdmin` starts and manages runs, updates and uploads lists and manages the *Access* list; someone who just got the role signs out and in again once. Removing a role ends access within 12 hours; changing `SESSION_SECRET` signs everyone out at once.

## 4. Moving the data from the Agent Toolbox (once)

The scan's tables move from the Toolbox's database `supertext_toolbox` into `supertext_web_stack_atlas` by the service itself, at its first start, while **no run and no list download is going** in the Toolbox:

1. Set on the new service, next to the settings above:

   ```
   IMPORT_FROM_DATABASE_URL=postgresql://${{Postgres.PGUSER}}:${{Postgres.PGPASSWORD}}@${{Postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/supertext_toolbox
   ```

2. Deploy. At start the service creates its tables and, only if it has no domains and no results yet, copies `scan_cache`, `scan_lists`, `scan_list_domains`, `scan_domains`, `scan_hosts`, `scan_jobs`, `scan_job_domains`, `scan_results` and the Access list (`toolbox_access` → `scan_access`) in one transaction (`src/store/import.ts`). `/health` answers from the first second; the page says *starting* until the copy is done (on Railway in December 2026: 3 min 41 s for 7.6 million rows). The activity log isn't moved.
3. The *Activity* tab says `Import done in … s: scan_domains …, scan_results …`. Compare with the Toolbox (same known domains, sites found and runs). If it says `Import failed`, nothing was copied and the next start tries again.
4. Remove `IMPORT_FROM_DATABASE_URL` or set it empty (a restart with it still there does nothing, but it keeps a way into the Toolbox's database).
5. Remove the scan from the Toolbox (its own change), then drop its scan tables from `supertext_toolbox` to free the disk (they take about as much as the copy).

The copy needs about as much free space on the Postgres volume as the scan takes now (check the *Activity* tab's disk figure first; 85 % of `DB_VOLUME_MB` is the limit for downloads).

## Update and uninstall

- **Update:** push to `main`; Railway deploys. Database changes are made on start (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE … ADD COLUMN IF NOT EXISTS`). Don't release while a run is going: it pauses and resumes from its checkpoint, but a long first ranking or migration can hold up the run's writes.
- **Uninstall:** delete the Railway service, drop the database `supertext_web_stack_atlas`, remove the service's addresses from the Person Service client.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| The service doesn't start: *Supertext sign-in is not set up* or *SESSION_SECRET must be at least 32 characters* | Set `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `SESSION_SECRET` (step 1); the start-up error names the setting that's wrong |
| The Person Service shows *unauthorized_client: Unknown client or client not enabled* | The Person Service that's running doesn't have the client: on staging, usually because another branch was deployed since. Deploy the branch with the client again (step 3.1) |
| The Person Service shows *invalid redirect_uri* or *unauthorized client* | The service's `/auth/callback` address isn't in the client's `RedirectUris` (step 3.1), or `PUBLIC_URL` differs from the registered address |
| *Your Supertext account isn't allowed to use Web Stack Atlas* | No `Administrator` role, and the address isn't in `OIDC_ALLOWED_EMAILS` or on the *Access* tab. The log says `Sign-in refused: not allowed by the staff rule` |
| No *New scan* and no *Access* tab after signing in, or `superadmin_only` | The account doesn't have the `SuperAdmin` role in its sign-in. Give it the role in the Person Service, then sign out and in again |
| *Signing in with Supertext didn't work* | The log line `Sign-in failed: …` gives the reason without names or tokens, e.g. `id_token audience mismatch` (wrong client id) |
| After *Sign out* the Person Service shows its own *logged out* page | `PostLogoutRedirectUris` doesn't contain `<address>/auth/signed-out` |
| A download stops with *The database disk is … % full*, or an upload with `disk_full` | The Postgres volume is close to full (85 % of `DB_VOLUME_MB`). Make the volume larger (Railway → Postgres → volume → Settings), set `DB_VOLUME_MB` to the new size and start the download again |
| Postgres crash-loops with `No space left on device` (all demos down) | The volume is full. Grow it in Railway as above; if Postgres then has no running deployment, redeploy its last deployment |
| The page shows *Web Stack Atlas isn't answering* | The service is down or restarting. Railway → Web-Stack-Atlas → Deployments and logs; the *Activity* tab says what happened last |
| No e-mail for access requests | The *Access* tab says whether e-mail is set up. *Activity* says *the e-mail could not be sent*: check the SendGrid key and that `MAIL_FROM` is a verified sender (step 2, *E-mail*) |
| The Activity log says *skipped <domain>, reading the page took longer than 3 s* | That site's page made the detection slow; the domain counts as an error and the run goes on. If it happens often, report the domain |
