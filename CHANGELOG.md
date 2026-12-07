# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

- **Split off from the Supertext Agent Toolbox** (its *stack scan* tool as of 26 November 2026, with every feature: lists, runs, per-country batches, detection incl. site generators, company data, agencies, lead scores, reports, the Access list and the activity log). Now its own service with its own database `supertext_system_scan`.
- The page is at `/ui/system-scan` (`/` leads there) and is the only way in: Supertext sign-in only, no toolbox token, no `/v1` API, no CLI and no MCP. Its data comes from `/ui/system-scan/api/*` (session cookie and header `X-System-Scan-UI: 1`).
- Settings are named for the service: `OIDC_*`, `SESSION_SECRET`, `DB_VOLUME_MB`, `SCAN_*` (were `TOOLBOX_OIDC_*`, `TOOLBOX_SESSION_SECRET`, `TOOLBOX_DB_VOLUME_MB`, `TOOLBOX_SCAN_*`). The service refuses to start without the sign-in settings.
- One-time import of the scan's data from the Toolbox's database at the first start (`IMPORT_FROM_DATABASE_URL`). `/health` answers while it runs; the page says it's starting. Columns an older Toolbox table lacks keep their defaults, and a failed import names the table, Postgres code and column.
- Address: https://www.webstackatlas.com.
- The page and the scanner say *System Scan* (the scanner's User-Agent is `SupertextSystemScan/1.0`).
