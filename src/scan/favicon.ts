import type { SiteFetcher } from './http.js';
import { withinTime } from './guard.js';

/**
 * Site icons for the pages: the service fetches them (the browser never contacts the scanned sites or
 * a third-party icon service) through the scanner's guarded fetcher, keeps them in memory (one
 * replica) and serves them. /favicon.ico first, else the icons the homepage declares.
 *
 * Only real images get through: the type comes from the file's first bytes, not from the site's
 * Content-Type (an HTML error page served as favicon.ico is refused).
 */

export interface Icon {
  type: string;
  bytes: Buffer;
}

const MAX_BYTES = 100 * 1024;
const HIT_MS = 7 * 24 * 3600_000;
const MISS_MS = 24 * 3600_000;
const MAX_CACHED = 3000;
const PARALLEL = 6;

/** The image type from the file's first bytes, or null when it isn't an image we serve. */
export function imageType(bytes: Buffer): string | null {
  if (bytes.length < 4) return null;
  if (bytes[0] === 0x89 && bytes.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (bytes[0] === 0 && bytes[1] === 0 && (bytes[2] === 1 || bytes[2] === 2) && bytes[3] === 0) return 'image/x-icon';
  if (bytes.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  const head = bytes.toString('utf8', 0, 512).replace(/^﻿/, '').trimStart().toLowerCase();
  if ((head.startsWith('<svg') || head.startsWith('<?xml')) && bytes.toString('utf8').toLowerCase().includes('<svg')) return 'image/svg+xml';
  return null;
}

/** The icons the page declares (<link rel="icon" …>), best first, as absolute URLs. */
export function declaredIcons(html: string, base: string): string[] {
  const head = html.slice(0, 200_000);
  const found: { url: string; score: number }[] = [];
  for (const tag of head.match(/<link\b[^>]{0,2000}>/gi) ?? []) {
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1].toLowerCase() ?? '';
    if (!/\bicon\b/.test(rel)) continue;
    const href = /\bhref\s*=\s*["']([^"']{1,2000})["']/i.exec(tag)?.[1] ?? /\bhref\s*=\s*([^\s>"']{1,2000})/i.exec(tag)?.[1];
    if (!href || href.startsWith('data:')) continue;
    let url: string;
    try {
      url = new URL(href.replace(/&amp;/g, '&'), base).toString();
    } catch {
      continue;
    }
    if (!/^https?:/.test(url)) continue;
    // A plain "icon" first, then "shortcut icon", then Apple's; PNG and SVG before the rest.
    const score = (rel.includes('apple') ? 2 : rel.includes('shortcut') ? 1 : 0) * 10 + (/\.(png|svg)(\?|$)/i.test(url) ? 0 : 1);
    found.push({ url, score });
  }
  return [...new Set(found.sort((a, b) => a.score - b.score).map((f) => f.url))].slice(0, 3);
}

export function faviconService(fetchSite: SiteFetcher, iconFetch: SiteFetcher, now = () => Date.now()) {
  const cache = new Map<string, { at: number; icon: Icon | null }>();
  const pending = new Map<string, Promise<Icon | null>>();
  let running = 0;
  const waiting: (() => void)[] = [];
  const slot = async () => {
    if (running >= PARALLEL) await new Promise<void>((r) => waiting.push(r));
    running++;
  };
  const release = () => {
    running--;
    waiting.shift()?.();
  };

  const tryIcon = async (url: string): Promise<Icon | null> => {
    const page = await iconFetch(url, { binary: true, anyType: true });
    if (!page?.bytes || page.status !== 200) return null;
    const type = imageType(page.bytes);
    return type ? { type, bytes: page.bytes } : null;
  };

  const find = async (domain: string): Promise<Icon | null> => {
    await slot();
    try {
      const first = await tryIcon(`https://${domain}/favicon.ico`);
      if (first) return first;
      const home = await fetchSite(`https://${domain}/`);
      if (!home) return null;
      for (const url of withinTime('icons', () => declaredIcons(home.html, home.url))) {
        const icon = await tryIcon(url);
        if (icon) return icon;
      }
      return home.url.startsWith(`https://${domain}/`) ? null : tryIcon(new URL('/favicon.ico', home.url).toString());
    } catch {
      return null;
    } finally {
      release();
    }
  };

  return {
    async get(domain: string): Promise<Icon | null> {
      const hit = cache.get(domain);
      if (hit && now() - hit.at < (hit.icon ? HIT_MS : MISS_MS)) {
        // Most recently used last, so the oldest goes first when the cache is full.
        cache.delete(domain);
        cache.set(domain, hit);
        return hit.icon;
      }
      let job = pending.get(domain);
      if (!job) {
        job = find(domain).then((icon) => {
          cache.set(domain, { at: now(), icon });
          while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
          pending.delete(domain);
          return icon;
        });
        pending.set(domain, job);
      }
      return job;
    },
    size: () => cache.size,
  };
}

export const FAVICON_MAX_BYTES = MAX_BYTES;
