/**
 * Sort orders for scan results. Every order keeps rows without a value last and breaks ties by
 * rank, then domain, so paging is stable. The SQL expressions read the stored row (jsonb).
 */
import { ToolError } from '../errors.js';
import type { Row } from './detect.js';
import type { DomainSort, DomainSortKey } from './store.js';

export type SortKey = 'rank' | 'lead' | 'size' | 'capital' | 'founded' | 'tools' | 'languages' | 'hosts' | 'company' | 'domain';
export type SortDir = 'asc' | 'desc';
export interface Sort {
  key: SortKey;
  dir: SortDir;
}

/** Larger companies score higher (see sizeHint in company.ts). */
const SIZE_SCORE: Record<string, number> = {
  'Big Four auditor': 4,
  audited: 3,
  'public body': 2,
  partnership: 1,
  '≤10 FTE (no auditor)': 1,
  'sole proprietorship': 0,
};

interface SortDef {
  /** The direction when none is given: the useful one ("largest first"). */
  dir: SortDir;
  /** The row's value, or null when it has none. */
  value: (row: Row, rank: number) => number | string | null;
  sql: string;
}

const capitalOf = (s: string | undefined) => {
  const digits = (s ?? '').replace(/[^0-9]/g, '');
  return digits ? Number(digits) : null;
};
// "before 2016" sorts as older than every date since.
const foundedOf = (s: string | undefined) => (s === 'before 2016' ? '2015-12-31' : s || null);

export const SORTS: Record<SortKey, SortDef> = {
  rank: { dir: 'asc', value: (_row, rank) => rank, sql: 'rank' },
  lead: { dir: 'desc', value: (row) => (row.lead_score ? Number(row.lead_score) : null), sql: `NULLIF(row->>'lead_score', '')::int` },
  size: {
    dir: 'desc',
    value: (row) => SIZE_SCORE[row.size_hint ?? ''] ?? null,
    sql: `(CASE row->>'size_hint' ${Object.entries(SIZE_SCORE).map(([k, v]) => `WHEN '${k.replace(/'/g, "''")}' THEN ${v}`).join(' ')} END)`,
  },
  capital: {
    dir: 'desc',
    value: (row) => capitalOf(row.capital),
    sql: `NULLIF(regexp_replace(COALESCE(row->>'capital', ''), '[^0-9]', '', 'g'), '')::numeric`,
  },
  founded: {
    dir: 'desc',
    value: (row) => foundedOf(row.founded),
    sql: `(CASE WHEN row->>'founded' = 'before 2016' THEN '2015-12-31' ELSE NULLIF(row->>'founded', '') END)`,
  },
  hosts: {
    dir: 'desc',
    value: (row) => (row.cc_hosts ? Number(row.cc_hosts) : null),
    sql: `NULLIF(row->>'cc_hosts', '')::numeric`,
  },
  tools: { dir: 'desc', value: (row) => row.tools.split(' ').filter(Boolean).length, sql: 'cardinality(tools)' },
  languages: {
    dir: 'desc',
    value: (row) => (row.languages ?? '').split(' ').filter(Boolean).length || null,
    sql: `NULLIF(COALESCE(cardinality(string_to_array(NULLIF(row->>'languages', ''), ' ')), 0), 0)`,
  },
  company: { dir: 'asc', value: (row) => (row.company ? row.company.toLowerCase() : null), sql: `NULLIF(lower(row->>'company'), '')` },
  domain: { dir: 'asc', value: (row) => row.domain, sql: 'domain' },
};

/** `?sort=size&dir=desc` → a Sort; no sort → rank order. */
export function parseSort(key: string | undefined, dir: string | undefined): Sort {
  if (!key) return { key: 'rank', dir: 'asc' };
  if (!(key in SORTS)) throw new ToolError(400, 'invalid_sort', `Sort by one of: ${Object.keys(SORTS).join(', ')}.`);
  if (dir !== undefined && dir !== 'asc' && dir !== 'desc') throw new ToolError(400, 'invalid_sort', 'dir is asc or desc.');
  return { key: key as SortKey, dir: (dir as SortDir | undefined) ?? SORTS[key as SortKey].dir };
}

/** ORDER BY clause for Postgres (the expression is fixed per key, never from the request). */
export function orderBy(sort: Sort): string {
  const def = SORTS[sort.key];
  if (sort.key === 'rank') return `rank ${sort.dir === 'desc' ? 'DESC' : 'ASC'}, domain`;
  return `${def.sql} ${sort.dir === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, rank, domain`;
}

/** The same order in memory. */
export function compareRows(sort: Sort) {
  const def = SORTS[sort.key];
  const sign = sort.dir === 'desc' ? -1 : 1;
  return (a: { row: Row; rank: number }, b: { row: Row; rank: number }) => {
    const va = def.value(a.row, a.rank);
    const vb = def.value(b.row, b.rank);
    if (va !== vb) {
      if (va === null) return 1;
      if (vb === null) return -1;
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
      if (c) return sign * c;
    }
    return a.rank - b.rank || a.row.domain.localeCompare(b.row.domain);
  };
}

// ---- The Domains view (the permanent list with each domain's latest result) ----


/** The direction when none is given. */
export const DOMAIN_SORTS: Record<DomainSortKey, 'asc' | 'desc'> = {
  rank: 'asc',
  domain: 'asc',
  hosts: 'desc',
  scanned: 'desc',
  tools: 'desc',
  company: 'asc',
  size: 'desc',
  languages: 'desc',
  lead: 'desc',
};

/** `?sort=hosts&dir=desc` → a DomainSort; no sort → list order (Tranco, then Common Crawl, then name). */
export function parseDomainSort(key: string | undefined, dir: string | undefined): DomainSort {
  if (!key) return { key: 'rank', dir: 'asc' };
  if (!(key in DOMAIN_SORTS)) throw new ToolError(400, 'invalid_sort', `Sort by one of: ${Object.keys(DOMAIN_SORTS).join(', ')}.`);
  if (dir !== undefined && dir !== 'asc' && dir !== 'desc') throw new ToolError(400, 'invalid_sort', 'dir is asc or desc.');
  return { key: key as DomainSortKey, dir: (dir as 'asc' | 'desc' | undefined) ?? DOMAIN_SORTS[key as DomainSortKey] };
}
