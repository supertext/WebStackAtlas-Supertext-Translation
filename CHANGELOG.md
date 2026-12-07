# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

- **Split off from the Supertext Agent Toolbox** (its *stack scan* tool as of 26 November 2026, with every feature: lists, runs, per-country batches, detection incl. site generators, company data, agencies, lead scores, reports, the Access list and the activity log). Now its own service with its own database `supertext_system_scan`.
- The page is at `/ui/system-scan` and is the only way in to the data: Supertext sign-in only, no toolbox token, no `/v1` API, no CLI and no MCP. Its data comes from `/ui/system-scan/api/*` (session cookie and header `X-System-Scan-UI: 1`).
- Settings are named for the service: `OIDC_*`, `SESSION_SECRET`, `DB_VOLUME_MB`, `SCAN_*` (were `TOOLBOX_OIDC_*`, `TOOLBOX_SESSION_SECRET`, `TOOLBOX_DB_VOLUME_MB`, `TOOLBOX_SCAN_*`). The service refuses to start without the sign-in settings.
- One-time import of the scan's data from the Toolbox's database at the first start (`IMPORT_FROM_DATABASE_URL`). `/health` answers while it runs; the page says it's starting. Columns an older Toolbox table lacks keep their defaults, and a failed import names the table, Postgres code and column.
- Address: https://www.webstackatlas.com.
- **New name: Web Stack Atlas** on the public page, the staff page, messages and e-mails. The repository, the Railway service, the paths (`/ui/system-scan`), cookies, headers and the database keep their technical names, and the scanner's User-Agent stays `SupertextSystemScan/1.0`.
- **Public page at `/`** (no sign-in): which website systems run in each of the 32 countries (each country's best ranked 2,000 domains), as a map and figures; counts only, no domains, companies or agencies.
- **Check a website** on the public page: shows the systems, languages and Supertext plugins found. A domain scanned in the last 90 days answers from the stored result; others are scanned at once (5 new scans per visitor and 60 in total per hour, `PUBLIC_SCANS_PER_HOUR`, `PUBLIC_SCANS_PER_HOUR_TOTAL`). Websites not on a list are scanned without being stored.
- **Request access** on the public page: requests appear on the *Access* tab (SuperAdmins approve, which adds the address to the list, or reject) and are e-mailed through SendGrid when `MAIL_SENDGRID_API_KEY`, `MAIL_FROM` and `ACCESS_REQUEST_MAIL_TO` are set. Kept for 90 days; names and addresses never go to the log.
