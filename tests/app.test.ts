import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createWebStackAtlas } from '../src/scan/index.js';
import { MemoryScanStore } from '../src/scan/store.js';
import { API, AUTH, testConfig, uiHeaders } from './helpers.js';

const app = (log?: (line: string) => void) => createApp({ config: testConfig(), scan: createWebStackAtlas({ store: new MemoryScanStore() }), log });

describe('service', () => {
  it('serves /health and the public page without signing in', async () => {
    const a = app();
    const health = await a.request('/health');
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: 'ok' });
    const root = await a.request('/');
    expect(root.status).toBe(200);
    expect(await root.text()).toContain('href="/auth/login?next=/ui/web-stack-atlas"');
    const legacy = await a.request('/ui/system-scan');
    expect(legacy.status).toBe(301);
    expect(legacy.headers.get('location')).toBe('/ui/web-stack-atlas');
  });

  it('has no token API and no MCP endpoint', async () => {
    const a = app();
    for (const path of ['/v1/tools', '/v1/web-stack-atlas/settings', '/v1/stack-scan/jobs', '/mcp']) {
      const r = await a.request(path, { headers: { Authorization: 'Bearer anything-at-all-0123456789abcdef' } });
      expect(r.status).toBe(404);
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe('not_found');
    }
  });

  it('serves the page API only to a signed-in person from the page', async () => {
    const a = app();
    expect((await a.request(`${API}/settings`, { headers: AUTH })).status).toBe(200);
    expect((await a.request(`${API}/settings`)).status).toBe(403);
    expect((await a.request(`${API}/settings`, { headers: { 'X-Web-Stack-Atlas-UI': '1' } })).status).toBe(401);
    expect((await a.request(`${API}/settings`, { headers: { ...AUTH, Origin: 'https://evil.example' } })).status).toBe(403);
    // A session signed with another secret doesn't count.
    const other = createApp({ config: testConfig({ SESSION_SECRET: 'another-secret-0123456789abcdefghijklmnopqrstuv' }), scan: createWebStackAtlas({ store: new MemoryScanStore() }) });
    expect((await other.request(`${API}/settings`, { headers: AUTH })).status).toBe(401);
    // Looking is for everyone signed in; changing needs the SuperAdmin role.
    const viewer = uiHeaders({ superAdmin: false });
    expect((await a.request(`${API}/jobs`, { headers: viewer })).status).toBe(200);
    const post = await a.request(`${API}/lists/tranco/refresh`, { method: 'POST', headers: viewer });
    expect(post.status).toBe(403);
    expect(((await post.json()) as { error: { code: string } }).error.code).toBe('superadmin_only');
  });

  it('logs method, path, status and time, never the query', async () => {
    const lines: string[] = [];
    const a = app((l) => lines.push(l));
    await a.request(`${API}/results?q=secret-looking-query`, { headers: AUTH });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^GET \/ui\/web-stack-atlas\/api\/results \d{3} \d+ms$/);
    expect(lines.join('\n')).not.toContain('secret-looking-query');
  });

  it('answers unknown paths with a JSON 404', async () => {
    const r = await app().request('/nope');
    expect(r.status).toBe(404);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('not_found');
  });

  it('refuses the test-only stand-in setting in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', SCAN_BASE_URL_FOR_TESTS: 'http://127.0.0.1:1' })).toThrow(/tests only/);
  });
});

describe('compare page', () => {
  it('is public, static and linked from the home page', async () => {
    const a = createApp({ config: testConfig(), scan: createWebStackAtlas({ store: new MemoryScanStore() }) });
    const res = await a.request('/compare');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    const html = await res.text();
    expect(html).toContain('BuiltWith');
    expect(html).not.toMatch(/<script|\sstyle="/);
    expect(await (await a.request('/')).text()).toContain('href="/compare"');
    const old = await a.request('/builtwith-alternative');
    expect(old.status).toBe(301);
    expect(old.headers.get('location')).toBe('/compare');
  });
});
