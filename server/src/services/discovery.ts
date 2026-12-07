// Finds people at companies that are hiring but where we do not know anyone yet.
// Only real sources are used (company team pages and public GitHub orgs). Nothing is invented.
import { all, nowIso, one } from '../db/index.js';
import type { CompanyRow } from '../db/types.js';
import { recomputeMatches, targetCategories } from './matcher.js';
import { getProfile } from './profile.js';
import { syncGithub } from './sources/people/github.js';
import { syncTeamPages } from './sources/people/teampages.js';
import type { TaskHandle } from './tasks.js';

export interface HiringCompany {
  id: number; name: string; city: string | null; stage: string | null; domain: string | null; careers_url: string | null; github_org: string | null;
  people_count: number; signal_count: number; matches_target: boolean;
  signals: { title: string; url: string; location: string | null; source: string; role_category: string | null }[];
  contacts: { email: string; context: string | null; source: string; source_url: string }[];
}

export function listHiring(o: { query?: string; role_category?: string; onlyWithoutPeople?: boolean; limit?: number } = {}): HiringCompany[] {
  const now = nowIso();
  const targets = targetCategories(getProfile()?.target_roles ?? []);
  const where = ['EXISTS (SELECT 1 FROM hiring_signals h WHERE h.company_id = c.id AND h.expires_at > ?' + (o.role_category ? ' AND h.role_category = ?' : '') + ')'];
  const params: unknown[] = [now]; if (o.role_category) params.push(o.role_category);
  if (o.query) { where.push('c.name LIKE ?'); params.push(`%${o.query}%`); }
  const rows = all<CompanyRow & { people_count: number }>(`SELECT c.*, (SELECT COUNT(*) FROM people p WHERE p.company_id = c.id AND p.do_not_contact = 0) AS people_count FROM companies c WHERE ${where.join(' AND ')}`, ...params);
  const out: HiringCompany[] = rows.map((c) => {
    const signals = all<HiringCompany['signals'][number]>('SELECT title, url, location, source, role_category FROM hiring_signals WHERE company_id = ? AND expires_at > ? ORDER BY detected_at DESC LIMIT 8', c.id, now);
    const count = one<{ n: number }>('SELECT COUNT(*) AS n FROM hiring_signals WHERE company_id = ? AND expires_at > ?', c.id, now)?.n ?? signals.length;
    const contacts = all<HiringCompany['contacts'][number]>('SELECT email, context, source, source_url FROM hiring_contacts WHERE company_id = ? AND expires_at > ? LIMIT 3', c.id, now);
    return { id: c.id, name: c.name, city: c.city, stage: c.stage, domain: c.domain, careers_url: c.careers_url, github_org: c.github_org, people_count: c.people_count, signal_count: count, matches_target: targets.size ? signals.some((s) => s.role_category && targets.has(s.role_category)) : false, signals, contacts };
  }).filter((c) => !o.onlyWithoutPeople || c.people_count < 3);
  out.sort((a, b) => Number(b.matches_target) - Number(a.matches_target) || b.signal_count - a.signal_count || a.name.localeCompare(b.name));
  return out.slice(0, o.limit ?? 200);
}

export async function discoverForCompanies(ids: number[], h: TaskHandle): Promise<{ result: unknown; summary: string }> {
  const total = ids.length * 2 + 1;
  let step = 0, created = 0, checked = 0, rateLimited = false;
  const pages: string[] = [];
  for (const id of ids) {
    const c = one<CompanyRow>('SELECT * FROM companies WHERE id = ?', id);
    if (!c) { step += 2; continue; }
    checked++;
    h.progress(step++, total, `Looking for people at ${c.name}: team pages`);
    try { created += (await syncTeamPages({ companyIds: [id], maxCompanies: 1 })).created; } catch (e) { pages.push(`${c.name}: ${(e as Error).message}`); }
    h.progress(step++, total, `Looking for people at ${c.name}: GitHub`);
    if (c.github_org && !rateLimited) {
      try { const g = await syncGithub({ companyIds: [id], maxCompanies: 1 }); created += g.created; rateLimited = g.rateLimited; } catch (e) { pages.push(`${c.name}: ${(e as Error).message}`); }
    }
  }
  h.progress(step, total, 'Re-ranking people');
  await recomputeMatches();
  return { result: { companies: checked, created, rateLimited, problems: pages.slice(0, 10) }, summary: `${created} new people found at ${checked} hiring compan${checked === 1 ? 'y' : 'ies'}${rateLimited ? ' (GitHub rate limit reached)' : ''}` };
}
