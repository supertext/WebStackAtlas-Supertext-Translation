import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { pipeline } from 'node:stream';
import zlib from 'node:zlib';
import type { Page } from './fingerprints.js';

/**
 * Fetches the websites being scanned. Not `ctx.fetch`: these are arbitrary hosts, and a
 * .ch name can point at any address, including Railway's private network or 127.0.0.1.
 * So every connection (redirects too) resolves the name itself and refuses private,
 * loopback, link-local, CGNAT, multicast and reserved addresses before connecting.
 */

export interface FetchOptions {
  /** Accept any content type (subdomain probes look at JSON APIs too). */
  anyType?: boolean;
  /** Accept 4xx/5xx answers (a 401 admin login still tells what's behind it). */
  anyStatus?: boolean;
  /** Also return the body's bytes (\`bytes\`; images), and null when it's longer than the fetcher's limit. */
  binary?: boolean;
}

export type SiteFetcher = (url: string, options?: FetchOptions) => Promise<Page | null>;

const BLOCKED = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) BLOCKED.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2001:db8::', 32], ['64:ff9b::', 96], ['100::', 64],
] as const) BLOCKED.addSubnet(net, prefix, 'ipv6');

/** True for addresses the scanner must never connect to. */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return BLOCKED.check(address, 'ipv4');
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return BLOCKED.check(mapped[1], 'ipv4');
    return BLOCKED.check(address, 'ipv6');
  }
  return true;
}

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** A `lookup` for http(s).request that refuses private addresses. */
export function guardedLookup(allowPrivate: boolean) {
  return (hostname: string, options: { all?: boolean }, callback: LookupCallback) => {
    dnsLookup(hostname, { all: true }, (error, addresses) => {
      if (error) return callback(error, options.all ? [] : '');
      const list = (addresses as LookupAddress[]) ?? [];
      const ok = allowPrivate ? list : list.filter((a) => !isPrivateAddress(a.address));
      if (!ok.length || ok.length !== list.length) {
        const blocked = Object.assign(new Error(`${hostname} resolves to a private address`), { code: 'EPRIVATE' });
        return callback(blocked, options.all ? [] : '');
      }
      if (options.all) return callback(null, ok);
      return callback(null, ok[0].address, ok[0].family);
    });
  };
}

const UA = 'Mozilla/5.0 (compatible; SupertextSystemScan/1.0; +https://www.supertext.com)';

export function siteFetcher(
  settings: { httpTimeoutMs: number; allowPrivateAddresses: boolean; sitesBaseForTests?: string },
  maxBytes = 768 * 1024,
): SiteFetcher {
  const lookup = guardedLookup(settings.allowPrivateAddresses);
  // Tests only (refused in production by loadConfig): https://host/path → <base>/host/path.
  const via = (u: URL) => (settings.sitesBaseForTests ? new URL(`${settings.sitesBaseForTests}/${u.host}${u.pathname}${u.search}`) : u);
  return async (startUrl, options = {}) => {
    const deadline = Date.now() + settings.httpTimeoutMs;
    let url = startUrl;
    for (let hop = 0; hop < 6; hop++) {
      let target: URL;
      try {
        target = new URL(url);
      } catch {
        return null;
      }
      if (target.protocol !== 'https:' && target.protocol !== 'http:') return null;
      // Literal IPs skip the lookup, so check them here.
      const literal = target.hostname.replace(/^\[|\]$/g, '');
      if (isIP(literal) && !settings.allowPrivateAddresses && isPrivateAddress(literal)) return null;
      const left = deadline - Date.now();
      if (left <= 0) return null;
      const answer = await request(via(target), left, lookup, maxBytes).catch(() => null);
      if (!answer) return null;
      if (answer.status >= 300 && answer.status < 400 && answer.headers.location) {
        url = new URL(answer.headers.location, target).toString();
        continue;
      }
      const type = answer.headers['content-type'] ?? '';
      if (answer.status >= 400 && !options.anyStatus) return null;
      if (!options.anyType && !type.includes('html')) return null;
      if (options.binary) {
        // A body cut at the limit isn't the whole file.
        if (answer.bytes.length >= maxBytes) return null;
        return { html: '', bytes: answer.bytes, url: target.toString(), status: answer.status, headers: answer.headers, cookies: answer.cookies };
      }
      return { html: answer.body, url: target.toString(), status: answer.status, headers: answer.headers, cookies: answer.cookies };
    }
    return null;
  };
}

interface RawAnswer {
  status: number;
  headers: Record<string, string>;
  cookies: string[];
  body: string;
  bytes: Buffer;
}

/** Sockets that already have the error listener below. */
const guarded = new WeakSet<object>();

function request(target: URL, timeoutMs: number, lookup: ReturnType<typeof guardedLookup>, maxBytes: number): Promise<RawAnswer> {
  const mod = target.protocol === 'https:' ? https : http;
  return new Promise((outerResolve, outerReject) => {
    // `timeout` below is only the idle timeout of the socket; this caps the whole request.
    const timer = setTimeout(() => req.destroy(new Error('timeout')), timeoutMs);
    const resolve = (a: RawAnswer) => {
      clearTimeout(timer);
      outerResolve(a);
    };
    const reject = (e: Error) => {
      clearTimeout(timer);
      outerReject(e);
    };
    const req = mod.request(
      target,
      {
        method: 'GET',
        lookup: lookup as never,
        timeout: timeoutMs,
        headers: {
          'user-agent': UA,
          accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
          'accept-language': 'de-CH,de;q=0.9,fr;q=0.8,it;q=0.7,en;q=0.6',
          'accept-encoding': 'gzip, deflate, br',
        },
      },
      (res) => {
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) {
          if (k === 'set-cookie') continue;
          headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v ?? '');
        }
        const cookies = res.headers['set-cookie'] ?? [];
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, headers, cookies, body: '', bytes: Buffer.alloc(0) });
        }
        const encoding = (headers['content-encoding'] ?? '').toLowerCase();
        // pipe() doesn't pass errors on: every stream gets its own handler (an unhandled
        // 'error' event would end the whole process).
        res.on('error', () => undefined);
        let stream: NodeJS.ReadableStream = res;
        const unzip = encoding.includes('gzip') ? zlib.createGunzip() : encoding.includes('br') ? zlib.createBrotliDecompress() : encoding.includes('deflate') ? zlib.createInflate() : null;
        if (unzip) stream = pipeline(res, unzip, () => undefined);
        const chunks: Buffer[] = [];
        let size = 0;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          req.destroy();
          const bytes = Buffer.concat(chunks);
          resolve({ status, headers, cookies, body: bytes.toString('utf8'), bytes });
        };
        stream.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= maxBytes) finish();
        });
        stream.on('end', finish);
        stream.on('error', () => (chunks.length ? finish() : reject(new Error('body'))));
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    // A reset socket (a site, or a proxy tunnel) can emit 'error' after the request is done
    // or before it's attached; never let that reach the process.
    // Once per socket: Node reuses connections (keep-alive), and a listener per request piled up
    // on them (MaxListenersExceededWarning, a slow leak).
    req.on('socket', (socket) => {
      if (guarded.has(socket)) return;
      guarded.add(socket);
      socket.on('error', () => undefined);
    });
    req.end();
  });
}
