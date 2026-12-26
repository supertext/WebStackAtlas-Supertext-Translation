import type { Hono } from 'hono';
import type { Activity } from './activity.js';
import type { Config } from './config.js';
import type { Mailer } from './mail.js';
import type { AccessRequests } from './requests.js';
import type { DiskMeter } from './store/disk.js';

/** What the scan gets from the service. */
export interface ToolContext {
  config: Config;
  /** The fetch used for every outgoing call (tests can wrap it). */
  fetch: typeof fetch;
  /** The activity log (Activity tab): what happened in the background, for people. */
  activity: Activity;
  /** How full the Postgres volume is; null without a database. */
  disk: DiskMeter | null;
  /** Requests for access from the public page. */
  requests: AccessRequests;
  /** E-mail for the access requests; null when not set up. */
  mailer: Mailer | null;
}

/**
 * The scan as the app mounts it: `api` at /ui/web-stack-atlas/api (behind the sign-in, see app.ts),
 * `ui` (static files) at /ui/web-stack-atlas, `start` after start-up (resume runs, refresh lists).
 */
export interface Tool {
  name: string;
  description: string;
  api(ctx: ToolContext): Hono;
  ui(ctx: ToolContext): Hono;
  /** The public page's API, mounted at /public/api (see scan/public.ts). */
  public(ctx: ToolContext): Hono;
  /** The API for scripts, mounted at /api/v1 behind an API key (see scan/api.ts and app.ts). */
  keyApi(ctx: ToolContext): Hono;
  /** Background work after start-up. Never throws. */
  start?(ctx: ToolContext): Promise<void>;
}
