import type { Hono } from 'hono';
import type { Activity } from './activity.js';
import type { Config } from './config.js';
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
}

/**
 * The scan as the app mounts it: `api` at /ui/system-scan/api (behind the sign-in, see app.ts),
 * `ui` (static files) at /ui/system-scan, `start` after start-up (resume runs, refresh lists).
 */
export interface Tool {
  name: string;
  description: string;
  api(ctx: ToolContext): Hono;
  ui(ctx: ToolContext): Hono;
  /** Background work after start-up. Never throws. */
  start?(ctx: ToolContext): Promise<void>;
}
