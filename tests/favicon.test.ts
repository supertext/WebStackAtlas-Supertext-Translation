import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { Activity } from '../src/activity.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createWebStackAtlas } from '../src/scan/index.js';
import { MemoryScanStore } from '../src/scan/store.js';
import { API, AUTH, testConfig } from './helpers.js';
import { declaredIcons, faviconService, imageType } from '../src/scan/favicon.js';
import type { Page } from '../src/scan/fingerprints.js';
import { siteFetcher, type SiteFetcher } from '../src/scan/http.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const ICO = Buffer.from([0, 0, 1, 0, 1, 0, 16, 16]);
const page = (url: string, init: Partial<Page>): Page => ({ html: '', url, status: 200, headers: {}, cookies: [], ...init });

describe('site icons', () => {
  it('knows an image by its first bytes, not by what the site claims', () => {
    expect(imageType(PNG)).toBe('image/png');
    expect(imageType(ICO)).toBe('image/x-icon');
    expect(imageType(Buffer.from('GIF89a......'))).toBe('image/gif');
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('image/jpeg');
    expect(imageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(imageType(Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('image/svg+xml');
    expect(imageType(Buffer.from('<!doctype html><title>404</title>'))).toBeNull();
    expect(imageType(Buffer.from('<?xml version="1.0"?><rss/>'))).toBeNull();
    expect(imageType(Buffer.alloc(2))).toBeNull();
  });

  it('reads the icons a page declares, best first', () => {
    const html = `<head>
      <link rel="apple-touch-icon" href="/apple.png">
      <link rel="shortcut icon" href="/old.ico">
      <link href="/static/icon.svg?v=2&amp;x=1" rel="icon" type="image/svg+xml">
      <link rel="stylesheet" href="/x.css">
      <link rel="icon" href="data:image/png;base64,AAAA">
      <link rel=icon href=https://cdn.example.ch/f.png>`;
    expect(declaredIcons(html, 'https://www.example.ch/de/')).toEqual([
      'https://www.example.ch/static/icon.svg?v=2&x=1',
      'https://cdn.example.ch/f.png',
      'https://www.example.ch/old.ico',
    ]);
  });

  it('falls back to the declared icons, and caches hits and misses', async () => {
    const asked: string[] = [];
    const site: SiteFetcher = async (url) => {
      asked.push(url);
      if (url === 'https://a.ch/') return page(url, { html: '<link rel="icon" href="/i.png">' });
      return null;
    };
    const icons: SiteFetcher = async (url) => {
      asked.push(url);
      // favicon.ico is an HTML page here; the declared PNG is real.
      if (url === 'https://a.ch/favicon.ico') return page(url, { bytes: Buffer.from('<html>not found</html>') });
      if (url === 'https://a.ch/i.png') return page(url, { bytes: PNG });
      return null;
    };
    let t = 0;
    const svc = faviconService(site, icons, () => t);
    expect((await svc.get('a.ch'))?.type).toBe('image/png');
    expect(asked).toEqual(['https://a.ch/favicon.ico', 'https://a.ch/', 'https://a.ch/i.png']);
    expect(await svc.get('none.ch')).toBeNull();
    const before = asked.length;
    // Both cached: no more requests …
    await Promise.all([svc.get('a.ch'), svc.get('none.ch'), svc.get('a.ch')]);
    expect(asked.length).toBe(before);
    // … until a miss is a day old.
    t += 25 * 3600_000;
    await svc.get('none.ch');
    expect(asked.length).toBeGreaterThan(before);
  });

  it('downloads icons as bytes, and refuses one over the limit', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(200_000)]);
    const server = createServer((req, res) => {
      if (req.url === '/favicon.ico') res.writeHead(200, { 'content-type': 'image/x-icon' }).end(ICO);
      else if (req.url === '/big.png') res.writeHead(200, { 'content-type': 'image/png' }).end(big);
      else res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    try {
      const fetchIcon = siteFetcher({ httpTimeoutMs: 2000, allowPrivateAddresses: true }, 100 * 1024);
      const got = await fetchIcon(`http://127.0.0.1:${port}/favicon.ico`, { binary: true, anyType: true });
      expect(got?.bytes?.equals(ICO)).toBe(true);
      expect(await fetchIcon(`http://127.0.0.1:${port}/big.png`, { binary: true, anyType: true })).toBeNull();
      // Without binary, an image isn't a page.
      expect(await fetchIcon(`http://127.0.0.1:${port}/favicon.ico`)).toBeNull();
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  });

  it('serves a known domain\'s icon as an image, with headers that keep an SVG harmless', async () => {
    const config = testConfig();
    const store = new MemoryScanStore();
    await store.mergeDomains('tranco', [{ rank: 1, domain: 'icon.ch' }, { rank: 2, domain: 'plain.ch' }]);
    const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const fetchSite: SiteFetcher = async () => null;
    const iconFetch: SiteFetcher = async (url) => (url === 'https://icon.ch/favicon.ico' ? page(url, { bytes: SVG }) : null);
    const app = createApp({ config, scan: createWebStackAtlas({ store, fetchSite, iconFetch }), activity: new Activity({ console: false }) });
    const get = (q: string) => app.request(`${API}/favicon${q}`, { headers: AUTH });
    const res = await get('?domain=icon.ch');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await res.arrayBuffer()).equals(SVG)).toBe(true);
    expect((await (await get('?domain=plain.ch')).json()).error.code).toBe('no_icon');
    expect((await get('?domain=elsewhere.ch')).status).toBe(404);
    expect((await get('?domain=not a domain')).status).toBe(400);
    expect((await app.request(API + '/favicon?domain=icon.ch', { headers: { 'X-Web-Stack-Atlas-UI': '1' } })).status).toBe(401);
  });
});
