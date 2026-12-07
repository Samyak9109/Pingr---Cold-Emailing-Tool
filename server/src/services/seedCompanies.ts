import fs from 'node:fs';
import { all, one, run } from '../db/index.js';
import { safeFetch } from '../lib/http.js';
import { seedPath } from '../lib/paths.js';
import { detectAts } from './sources/signals/index.js';

interface SeedCompany { name: string; domain?: string; careers_url?: string; city?: string; stage?: string; tags?: string[]; github_org?: string }

export function seedCompanies(): number {
  const list = JSON.parse(fs.readFileSync(seedPath('companies.json'), 'utf8')) as SeedCompany[];
  let n = 0;
  for (const c of list) {
    if (one('SELECT 1 FROM companies WHERE name = ? COLLATE NOCASE', c.name)) continue;
    const ats = detectAts(c.careers_url);
    run('INSERT INTO companies(name, domain, careers_url, ats_type, ats_token, github_org, city, stage, tags, source) VALUES (?,?,?,?,?,?,?,?,?,?)', c.name, c.domain ?? null, c.careers_url ?? null, ats.ats_type, ats.ats_token, c.github_org ?? null, c.city ?? null, c.stage ?? null, JSON.stringify(c.tags ?? []), 'seed');
    n++;
  }
  return n;
}
export function seedIfEmpty(): void {
  if ((all<{ id: number }>('SELECT id FROM companies LIMIT 1')).length === 0) seedCompanies();
}

/** Open YC dataset (https://github.com/yc-oss/api), filtered to India-based companies. */
export async function ingestYc(): Promise<number> {
  const r = await safeFetch('https://yc-oss.github.io/api/companies/all.json', { maxBytes: 40_000_000, timeoutMs: 60_000 });
  if (r.status !== 200) throw new Error(`YC dataset responded ${r.status}`);
  const rows = r.json<{ name: string; website?: string; all_locations?: string; tags?: string[]; batch?: string }[]>();
  let n = 0;
  for (const c of rows) {
    if (!/india/i.test(c.all_locations ?? '')) continue;
    if (one('SELECT 1 FROM companies WHERE name = ? COLLATE NOCASE', c.name)) continue;
    let domain: string | null = null;
    try { domain = c.website ? new URL(c.website).hostname.replace(/^www\./, '') : null; } catch { /* ignore */ }
    run('INSERT INTO companies(name, domain, careers_url, city, stage, tags, source) VALUES (?,?,?,?,?,?,?)', c.name, domain, domain ? `https://${domain}/careers` : null, (c.all_locations ?? '').split(',')[0]?.trim() ?? null, 'Seed', JSON.stringify(c.tags ?? []), 'yc');
    n++;
  }
  return n;
}
