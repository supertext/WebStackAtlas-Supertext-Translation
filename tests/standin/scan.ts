import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';

/**
 * A stand-in for the scan's upstreams under one base URL
 * (SCAN_BASE_URL_FOR_TESTS): Tranco (/tranco), the Common Crawl domain ranks file
 * (/commoncrawl), Zefix (/zefix), crt.sh (/crtsh) and DNS over HTTPS (/doh) answering from
 * a small zone. The websites themselves are not served here: tests inject a site fetcher.
 */

export interface ScanStandInOptions {
  /** name → type → records (lower-case names, no trailing dot). Unknown names are NXDOMAIN. */
  zone?: Record<string, { TXT?: string[]; CNAME?: string; A?: string[]; NS?: string[]; PTR?: string }>;
  /** Tranco CSV lines "rank,domain". */
  tranco?: string[];
  /** Common Crawl domains as [rank, domain]. */
  commonCrawl?: [number, string][];
  /** Common Crawl hosts, reversed (ch.example.shop), in rank order. */
  ccHosts?: string[];
  /** Zefix companies by UID digits. */
  companies?: Record<string, {
    name: string; ehraid: number; legalFormId: number; legalSeat: string; zip: number; auditor?: string; purpose?: string;
    shabPub?: { shabDate: string; message: string; mutationTypes?: { key: string }[] }[]; takenOver?: string[];
  }>;
  /** crt.sh names. */
  ct?: string[];
  /** Fake websites for the built service (smoke test): "host/path" → HTML. */
  sites?: Record<string, string>;
  port?: number;
}

export interface ScanStandIn {
  url: string;
  options: ScanStandInOptions;
  log: { method: string; path: string }[];
  /** Mails sent to the SendGrid stand-in (/sendgrid/v3/mail/send). */
  mails: { authorization: string; body: Record<string, unknown> }[];
  close(): Promise<void>;
}

export const DEFAULT_ZONE: NonNullable<ScanStandInOptions['zone']> = {
  'switch.ch': { TXT: ['v=spf1 -all'] },
  'chimp.ch': { TXT: ['v=spf1 include:servers.mcsv.net ~all'] },
  'k2._domainkey.chimp.ch': { CNAME: 'dkim2.mcsv.net' },
  'hubby.ch': { TXT: ['v=spf1 include:4711.spf03.hubspotemail.net ~all'] },
  'hs1._domainkey.hubby.ch': { CNAME: 'hubby-ch.hs01a.dkim.hubspotemail.net' },
  'wp.ch': { TXT: ['v=spf1 -all'], A: ['192.0.2.10'] },
  'www.wp.ch': { A: ['192.0.2.10'] },
  'shop.ch': { TXT: [] },
  'www.shop.ch': { CNAME: 'shops.myshopify.com' },
  'pimco.ch': { TXT: [] },
  'pim.pimco.ch': { CNAME: 'pimco.cloud.akeneo.com' },
  'plain.ch': { TXT: ['v=spf1 -all'] },
  'davidoff.ch': { TXT: [] },
};

export const DEFAULT_SITES: Record<string, string> = {
  'wp.ch/': '<html lang="de"><title>WP Test</title><meta name="generator" content="WordPress 6.6"><a href="/impressum">Impressum</a></html>',
  'wp.ch/impressum': '<p>CHE-109.322.551</p>',
  'shop.ch/': '<html lang="fr"><title>Shop</title><script src="https://cdn.shopify.com/s/files/x.js"></script></html>',
};

export async function startScanStandIn(options: ScanStandInOptions = {}): Promise<ScanStandIn> {
  const zone = options.zone ?? DEFAULT_ZONE;
  const log: ScanStandIn['log'] = [];
  const mails: ScanStandIn['mails'] = [];
  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      res.statusCode = 500;
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, '127.0.0.1', () => resolve()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const u = new URL(req.url ?? '/', url);
    log.push({ method: req.method ?? '', path: u.pathname });
    const send = (status: number, body: unknown, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };

    if (u.pathname === '/sendgrid/v3/mail/send' && req.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const authorization = String(req.headers.authorization ?? '');
      if (!authorization.startsWith('Bearer ')) return send(401, { errors: [{ message: 'unauthorized' }] });
      mails.push({ authorization, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown> });
      res.writeHead(202);
      return res.end();
    }
    if (u.pathname === '/doh') {
      const name = (u.searchParams.get('name') ?? '').toLowerCase().replace(/\.$/, '');
      const type = u.searchParams.get('type') as 'TXT' | 'CNAME' | 'A' | 'NS' | 'PTR';
      const entry = zone[name];
      if (!entry) return send(200, { Status: 3 });
      const code = { A: 1, NS: 2, CNAME: 5, PTR: 12, TXT: 16 }[type];
      let data: string[] = [];
      if (type === 'TXT') data = (entry.TXT ?? []).map((t) => `"${t}"`);
      if (type === 'CNAME' && entry.CNAME) data = [`${entry.CNAME}.`];
      if (type === 'A') data = entry.A ?? (entry.CNAME ? ['192.0.2.99'] : []);
      if (type === 'NS') data = (entry.NS ?? []).map((n) => `${n}.`);
      if (type === 'PTR' && entry.PTR) data = [`${entry.PTR}.`];
      return send(200, { Status: 0, Answer: data.map((d) => ({ name, type: code, data: d })) });
    }

    if (u.pathname === '/tranco/api/lists/date/latest') {
      return send(200, { list_id: 'TEST1', available: true, download: `${url}/tranco/download/TEST1/1000000` });
    }
    if (u.pathname.startsWith('/tranco/download/')) {
      const lines = options.tranco ?? ['1,google.com', '2,switch.ch', '3,chimp.ch', '4,www.wp.ch', '5,hubby.ch', '6,example.org', '7,shop.ch', '8,plain.ch'];
      return send(200, `${lines.join('\r\n')}\r\n`, 'text/csv');
    }

    const cc = /^\/commoncrawl\/(cc-main-[a-z0-9-]+)\/domain\/\1-domain-ranks\.txt\.gz$/.exec(u.pathname);
    if (cc) {
      const rows = options.commonCrawl ?? [[1, 'google.com'], [2, 'switch.ch'], [3, 'pimco.ch'], [4, 'wp.ch'], [5, 'admin.ch'], [6, 'davidoff.ch'], [7, 'liechtenstein.li']];
      const reversed = (d: string) => d.split('.').reverse().join('.');
      const text = ['#harmonicc_pos\t#harmonicc_val\t#pr_pos\t#pr_val\t#host_rev\t#n_hosts',
        ...rows.map(([rank, d]) => `${rank}\t1.0E6\t${rank}\t0.001\t${reversed(d)}\t3`)].join('\n');
      return send(200, gzipSync(Buffer.from(`${text}\n`)), 'application/octet-stream');
    }

    const hosts = /^\/commoncrawl\/(cc-main-[a-z0-9-]+)\/host\/\1-host-ranks\.txt\.gz$/.exec(u.pathname);
    if (hosts) {
      // Host level: reversed host names. www and mail are noise the import drops; produkte. is a PIM.
      const rows = options.ccHosts ?? ['com.google.www', 'ch.pimco.www', 'ch.pimco.produkte', 'ch.pimco.mail', 'ch.wp.shop', 'ch.wp.blog.en', 'li.liechtenstein.portal'];
      const text = ['#harmonicc_pos\t#harmonicc_val\t#pr_pos\t#pr_val\t#host_rev', ...rows.map((h, i) => `${i + 1}\t1.0E6\t${i + 1}\t0.001\t${h}`)].join('\n');
      return send(200, gzipSync(Buffer.from(`${text}\n`)), 'application/octet-stream');
    }

    if (u.pathname.startsWith('/zefix/')) {
      const companies = options.companies ?? {
        '109322551': { name: 'Supertext AG', ehraid: 1001, legalFormId: 3, legalSeat: 'Zürich', zip: 8005, auditor: 'Revisions AG', purpose: 'Übersetzungen',
          shabPub: [{ shabDate: '2016-05-02', message: 'Supertext AG, in Zürich, CHE-109.322.551. Aktienkapital neu: CHF 250&apos;000.00 [bisher: CHF 100&apos;000.00].' }],
          takenOver: ['Wortwerk GmbH'] },
        '116268023': { name: 'Plain GmbH', ehraid: 1002, legalFormId: 4, legalSeat: 'Bern', zip: 3011 },
      };
      if (u.pathname === '/zefix/legalForm.json') {
        return send(200, [{ id: 3, kurzform: { de: 'AG' } }, { id: 4, kurzform: { de: 'GmbH' } }]);
      }
      if (u.pathname === '/zefix/firm/search.json' && req.method === 'POST') {
        const body = JSON.parse(await text(req)) as { name: string };
        const q = body.name.toLowerCase();
        const digits = q.replace(/\D/g, '');
        const list = Object.entries(companies)
          .filter(([uid, c]) => (q.startsWith('che-') ? uid === digits : c.name.toLowerCase().includes(q)))
          .map(([uid, c]) => ({ name: c.name, ehraid: c.ehraid, uid: `CHE${uid}`, legalSeat: c.legalSeat, legalFormId: c.legalFormId }));
        return send(200, { list, hasMoreResults: false });
      }
      const firm = /^\/zefix\/firm\/(\d+)(?:\/withoutShabPub)?\.json$/.exec(u.pathname);
      if (firm) {
        const entry = Object.entries(companies).find(([, c]) => String(c.ehraid) === firm[1]);
        if (!entry) return send(404, {});
        const [uid, c] = entry;
        return send(200, {
          name: c.name, uid: `CHE${uid}`, legalFormId: c.legalFormId, legalSeat: c.legalSeat, status: 'EXISTIEREND',
          address: { swissZipCode: c.zip }, auditFirms: c.auditor ? [{ name: c.auditor }] : [], branchOffices: [],
          purpose: c.purpose ?? '', cantonalExcerptWeb: `https://example.org/excerpt/${uid}`,
          hasTakenOver: (c.takenOver ?? []).map((name) => ({ name })),
          ...(u.pathname.includes('withoutShabPub') ? {} : { shabPub: c.shabPub ?? [] }),
        });
      }
      return send(404, {});
    }

    if (u.pathname.startsWith('/sites/')) {
      const key = u.pathname.slice('/sites/'.length);
      const sites = options.sites ?? DEFAULT_SITES;
      const html = sites[key];
      return html === undefined ? send(404, 'not found', 'text/html') : send(200, html, 'text/html; charset=utf-8');
    }

    if (u.pathname === '/crtsh/') {
      const names = options.ct ?? ['davidoff-pim-p.cloud.akeneo.com', 'demo-training.cloud.akeneo.com', '*.cloud.akeneo.com'];
      return send(200, names.map((n) => ({ name_value: n })));
    }
    send(404, { error: 'not found' });
  }

  return {
    url,
    options,
    log,
    mails,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

function text(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
