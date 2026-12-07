import { all, nowIso, run } from '../../../db/index.js';
import type { CompanyRow } from '../../../db/types.js';
import { env } from '../../../env.js';
import { safeFetch } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';
import { classifyPersonRole } from '../../../lib/roles.js';
import { normalizeSkill } from '../../../lib/skills.js';
import { upsertPerson } from '../../directory.js';

class RateLimited extends Error {
  constructor(public resetAt: string | null) { super('GitHub rate limit reached'); }
}

interface GhUser { login: string; type?: string; name?: string | null; company?: string | null; location?: string | null; bio?: string | null; blog?: string | null; email?: string | null; html_url: string }

async function gh<T>(path: string): Promise<T> {
  // https://docs.github.com/en/rest
  const r = await safeFetch(`https://api.github.com${path}`, {
    cache: true,
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(env.GITHUB_TOKEN ? { authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}) },
  });
  const remaining = Number(r.headers['x-ratelimit-remaining'] ?? 100);
  const reset = r.headers['x-ratelimit-reset'] ? new Date(Number(r.headers['x-ratelimit-reset']) * 1000).toISOString() : null;
  if (r.status === 403 || r.status === 429) throw new RateLimited(reset);
  if (r.status === 404) return [] as unknown as T;
  if (r.status < 200 || r.status >= 300) throw new Error(`GitHub ${r.status} for ${path}`);
  if (remaining <= 2) { const data = r.json<T>(); (data as { __lowRate?: string | null }).__lowRate = reset; throw Object.assign(new RateLimited(reset), { partial: data }); }
  return r.json<T>();
}

export interface GithubSyncResult { orgs: number; created: number; updated: number; skipped: number; rateLimited: boolean; resetAt: string | null; authenticated: boolean }

export async function syncGithub(opts: { companyIds?: number[]; maxCompanies?: number; perOrg?: number; onProgress?: (done: number, total: number, message: string) => void } = {}): Promise<GithubSyncResult> {
  const res: GithubSyncResult = { orgs: 0, created: 0, updated: 0, skipped: 0, rateLimited: false, resetAt: null, authenticated: !!env.GITHUB_TOKEN };
  const perOrg = opts.perOrg ?? 25;
  let companies = all<CompanyRow>('SELECT * FROM companies WHERE github_org IS NOT NULL ORDER BY last_enriched_at IS NOT NULL, last_enriched_at ASC');
  if (opts.companyIds?.length) companies = companies.filter((c) => opts.companyIds!.includes(c.id));
  companies = companies.slice(0, opts.maxCompanies ?? 5);

  try {
    let ci = 0;
    for (const c of companies) {
      const org = c.github_org!;
      opts.onProgress?.(ci++, companies.length, `Reading GitHub org ${org} (${ci}/${companies.length})`);
      const logins = new Map<string, 'member' | 'contributor'>();
      const members = await gh<GhUser[]>(`/orgs/${encodeURIComponent(org)}/members?per_page=${perOrg}`);
      for (const m of Array.isArray(members) ? members : []) if (m.type !== 'Bot') logins.set(m.login, 'member');
      const repos = await gh<{ name: string }[]>(`/orgs/${encodeURIComponent(org)}/repos?sort=pushed&per_page=3&type=public`);
      for (const r of Array.isArray(repos) ? repos : []) {
        const contribs = await gh<GhUser[]>(`/repos/${encodeURIComponent(org)}/${encodeURIComponent(r.name)}/contributors?per_page=15`);
        for (const u of Array.isArray(contribs) ? contribs : []) if (u.type !== 'Bot' && !u.login.endsWith('[bot]') && !logins.has(u.login)) logins.set(u.login, 'contributor');
      }
      res.orgs++;
      let count = 0;
      for (const [login, kind] of logins) {
        if (count++ >= perOrg) break;
        const u = await gh<GhUser>(`/users/${encodeURIComponent(login)}`);
        if (!u || !('login' in u)) { res.skipped++; continue; }
        // contributors only count if their profile ties them to the company
        const affiliated = kind === 'member' || (u.company ?? '').toLowerCase().replace(/^@/, '').includes(org.toLowerCase()) || (u.company ?? '').toLowerCase().includes(c.name.toLowerCase());
        if (!affiliated) { res.skipped++; continue; }
        const name = (u.name ?? '').trim();
        if (name.split(' ').length < 2) { res.skipped++; continue; } // need a real full name
        const urepos = await gh<{ language: string | null; fork: boolean }[]>(`/users/${encodeURIComponent(login)}/repos?sort=pushed&per_page=30`);
        const tally = new Map<string, number>();
        for (const r of Array.isArray(urepos) ? urepos : []) if (r.language && !r.fork) tally.set(r.language, (tally.get(r.language) ?? 0) + 1);
        const langs = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([l]) => normalizeSkill(l));
        const r = upsertPerson({
          company_id: c.id, full_name: name, role_title: null, role_category: classifyPersonRole(u.bio) === 'other' ? 'engineer' : classifyPersonRole(u.bio),
          location: u.location ?? null, skills: langs, github_username: u.login, github_url: u.html_url, personal_site: u.blog || null,
          email: u.email ?? null, email_status: u.email ? 'unknown' : undefined, email_source: u.email ? 'github_profile' : null,
          bio: u.bio ?? null, source: 'github', source_url: u.html_url,
        });
        if (r.created) res.created++; else res.updated++;
      }
      run('UPDATE companies SET last_enriched_at = ? WHERE id = ?', nowIso(), c.id);
    }
  } catch (e) {
    if (e instanceof RateLimited) { res.rateLimited = true; res.resetAt = e.resetAt; logger.warn({ resetAt: e.resetAt }, 'github rate limit reached, stopping sync'); }
    else throw e;
  }
  return res;
}
