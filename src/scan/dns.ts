import { Resolver } from 'node:dns/promises';
import type { ScanSettings } from '../config.js';

/**
 * The DNS questions the scanner asks. `txt` reports NXDOMAIN separately (a domain
 * that doesn't exist is skipped without further lookups).
 */
export interface Dns {
  readonly mode: 'udp' | 'doh';
  txt(name: string): Promise<{ records: string[]; nx: boolean; error: string | null }>;
  cname(name: string): Promise<string | null>;
  /** Does the name have an A record (directly or through a CNAME)? */
  resolves(name: string): Promise<boolean>;
  /** The domain's nameservers (lower case, no trailing dot); empty when there are none or on errors. */
  ns(name: string): Promise<string[]>;
  /** The name's IPv4 addresses (through CNAMEs); empty on errors. */
  a(name: string): Promise<string[]>;
  /** The reverse DNS name (PTR) of an IPv4 address, or null. */
  ptr(ip: string): Promise<string | null>;
}

/** 192.0.2.1 → 1.2.0.192.in-addr.arpa (IPv4 only). */
export const reverseName = (ip: string) => (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip) ? `${ip.split('.').reverse().join('.')}.in-addr.arpa` : null);

const NOT_THERE = new Set(['ENODATA', 'ENOTFOUND', 'ENONAME']);
const clean = (name: string) => name.toLowerCase().replace(/\.$/, '');

/** Plain DNS (UDP 53) to the configured resolvers, round robin. */
export function udpDns(settings: ScanSettings): Dns {
  const resolvers = settings.resolvers.map((server) => {
    const r = new Resolver({ timeout: settings.dnsTimeoutMs, tries: 2 });
    r.setServers([server]);
    return r;
  });
  let next = 0;
  const pick = () => resolvers[next++ % resolvers.length];
  return {
    mode: 'udp',
    async txt(name) {
      try {
        const recs = await pick().resolveTxt(name);
        return { records: recs.map((chunks) => chunks.join('')), nx: false, error: null };
      } catch (error) {
        const code = (error as { code?: string }).code ?? 'ERR';
        if (code === 'ENOTFOUND') return { records: [], nx: true, error: null };
        return { records: [], nx: false, error: NOT_THERE.has(code) ? null : code };
      }
    },
    async cname(name) {
      try {
        const recs = await pick().resolveCname(name);
        return recs[0] ? clean(recs[0]) : null;
      } catch {
        return null;
      }
    },
    async resolves(name) {
      try {
        return (await pick().resolve4(name)).length > 0;
      } catch {
        return false;
      }
    },
    async ns(name) {
      try {
        return (await pick().resolveNs(name)).map(clean);
      } catch {
        return [];
      }
    },
    async a(name) {
      try {
        return await pick().resolve4(name);
      } catch {
        return [];
      }
    },
    async ptr(ip) {
      if (!reverseName(ip)) return null;
      try {
        const names = await pick().reverse(ip);
        return names[0] ? clean(names[0]) : null;
      } catch {
        return null;
      }
    },
  };
}

const TYPE = { A: 1, NS: 2, CNAME: 5, PTR: 12, TXT: 16 } as const;

/** DNS over HTTPS (the JSON API of Cloudflare and Google), for hosts where UDP 53 is blocked. */
export function dohDns(settings: ScanSettings, fetchFn: typeof fetch): Dns {
  const endpoints = settings.endpoints.doh;
  let next = 0;
  async function ask(name: string, type: keyof typeof TYPE): Promise<{ status: number; data: string[] }> {
    let last = 'ERR';
    for (let attempt = 0; attempt < 3; attempt++) {
      const base = endpoints[next++ % endpoints.length];
      try {
        const res = await fetchFn(`${base}?name=${encodeURIComponent(name)}&type=${type}`, {
          headers: { accept: 'application/dns-json' },
          signal: AbortSignal.timeout(settings.dnsTimeoutMs * 2),
        });
        if (!res.ok) {
          last = `HTTP${res.status}`;
          await res.body?.cancel();
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
        const json = (await res.json()) as { Status?: number; Answer?: { type: number; data: string }[] };
        const data = (json.Answer ?? []).filter((a) => a.type === TYPE[type]).map((a) => String(a.data));
        return { status: Number(json.Status ?? 2), data };
      } catch (error) {
        last = (error as Error).name === 'TimeoutError' ? 'ETIMEOUT' : 'ERR';
      }
    }
    throw Object.assign(new Error(last), { code: last });
  }
  const unquote = (d: string) => d.replace(/"\s+"/g, '').replace(/^"|"$/g, '');
  return {
    mode: 'doh',
    async txt(name) {
      try {
        const { status, data } = await ask(name, 'TXT');
        if (status === 3) return { records: [], nx: true, error: null };
        return { records: data.map(unquote), nx: false, error: status === 0 ? null : `RCODE${status}` };
      } catch (error) {
        return { records: [], nx: false, error: (error as { code?: string }).code ?? 'ERR' };
      }
    },
    async cname(name) {
      try {
        const { data } = await ask(name, 'CNAME');
        return data[0] ? clean(data[0]) : null;
      } catch {
        return null;
      }
    },
    async resolves(name) {
      try {
        const { status, data } = await ask(name, 'A');
        return status === 0 && data.length > 0;
      } catch {
        return false;
      }
    },
    async ns(name) {
      try {
        return (await ask(name, 'NS')).data.map(clean);
      } catch {
        return [];
      }
    },
    async a(name) {
      try {
        const { status, data } = await ask(name, 'A');
        return status === 0 ? data : [];
      } catch {
        return [];
      }
    },
    async ptr(ip) {
      const rev = reverseName(ip);
      if (!rev) return null;
      try {
        const { data } = await ask(rev, 'PTR');
        return data[0] ? clean(data[0]) : null;
      } catch {
        return null;
      }
    },
  };
}

/**
 * Picks the DNS for a job: `udp` and `doh` as configured; `auto` tries plain DNS on a
 * name that certainly has TXT records and falls back to DNS over HTTPS if that fails.
 */
export async function chooseDns(settings: ScanSettings, fetchFn: typeof fetch, probeName = 'switch.ch'): Promise<Dns> {
  if (settings.dns === 'doh') return dohDns(settings, fetchFn);
  const udp = udpDns(settings);
  if (settings.dns === 'udp') return udp;
  const probe = await udp.txt(probeName);
  return probe.records.length ? udp : dohDns(settings, fetchFn);
}
