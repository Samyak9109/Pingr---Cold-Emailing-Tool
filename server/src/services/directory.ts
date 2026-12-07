import { all, nowIso, one, run } from '../db/index.js';
import type { CompanyRow, PersonRow } from '../db/types.js';
import { classifyPersonRole } from '../lib/roles.js';
import { normalizeSkills } from '../lib/skills.js';

export function normName(s: string): string {
  return s.toLowerCase().replace(/&/g, ' and ').replace(/\b(pvt|private|ltd|limited|inc|llp|technologies|technology|labs|software|solutions|india)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

export function findCompanyByName(name: string): CompanyRow | undefined {
  const n = normName(name);
  if (!n) return undefined;
  return all<CompanyRow>('SELECT * FROM companies').find((c) => normName(c.name) === n);
}

export function findOrCreateCompany(name: string, source: string, extra: Partial<CompanyRow> = {}): CompanyRow {
  const found = findCompanyByName(name);
  if (found) return found;
  const r = run('INSERT INTO companies(name, domain, city, stage, tags, source) VALUES (?,?,?,?,?,?)', name.trim(), extra.domain ?? null, extra.city ?? null, extra.stage ?? null, '[]', source);
  return one<CompanyRow>('SELECT * FROM companies WHERE id = ?', r.lastInsertRowid)!;
}

export interface PersonInput {
  company_id: number; full_name: string; role_title?: string | null; role_category?: string; location?: string | null;
  college?: string | null; past_companies?: string[]; skills?: string[]; github_username?: string | null; github_url?: string | null;
  linkedin_url?: string | null; personal_site?: string | null; email?: string | null; email_status?: string; email_source?: string | null;
  bio?: string | null; source: string; source_url?: string | null;
}

const blank = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

/** Insert or enrich. Existing non-empty values are never overwritten by empty ones. Dedupes on (company, name) and email. */
export function upsertPerson(p: PersonInput): { id: number; created: boolean } {
  const name = p.full_name.trim().replace(/\s+/g, ' ');
  const email = p.email?.trim().toLowerCase() || null;
  let existing = one<PersonRow>('SELECT * FROM people WHERE company_id = ? AND full_name = ? COLLATE NOCASE', p.company_id, name);
  if (!existing && email) existing = one<PersonRow>('SELECT * FROM people WHERE lower(email) = ?', email);
  const now = nowIso();
  const category = p.role_category ?? classifyPersonRole(p.role_title ?? p.bio);
  const past = JSON.stringify(p.past_companies ?? []);
  const skills = JSON.stringify(normalizeSkills(p.skills ?? []));
  if (!existing) {
    const r = run(
      `INSERT INTO people(company_id, full_name, role_title, role_category, location, college, past_companies, skills, github_username, github_url,
       linkedin_url, personal_site, email, email_status, email_source, bio, source, source_url, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      p.company_id, name, p.role_title ?? null, category, p.location ?? null, p.college ?? null, past, skills, p.github_username ?? null,
      p.github_url ?? null, p.linkedin_url ?? null, p.personal_site ?? null, email, email ? (p.email_status ?? 'unknown') : 'unknown',
      email ? (p.email_source ?? p.source) : null, p.bio ?? null, p.source, p.source_url ?? null, now, now,
    );
    return { id: Number(r.lastInsertRowid), created: true };
  }
  const pick = <T,>(oldV: T, newV: T): T => (blank(oldV) && !blank(newV) ? newV : oldV);
  const mergedRole = pick(existing.role_title, p.role_title ?? null);
  run(
    `UPDATE people SET role_title=?, role_category=?, location=?, college=?, past_companies=?, skills=?, github_username=?, github_url=?,
     linkedin_url=?, personal_site=?, email=?, email_status=?, email_source=?, bio=?, source_url=?, updated_at=? WHERE id=?`,
    mergedRole,
    existing.role_category === 'other' ? category : existing.role_category,
    pick(existing.location, p.location ?? null), pick(existing.college, p.college ?? null),
    existing.past_companies === '[]' ? past : existing.past_companies,
    existing.skills === '[]' ? skills : existing.skills,
    pick(existing.github_username, p.github_username ?? null), pick(existing.github_url, p.github_url ?? null),
    pick(existing.linkedin_url, p.linkedin_url ?? null), pick(existing.personal_site, p.personal_site ?? null),
    existing.email ?? email, existing.email ? existing.email_status : email ? (p.email_status ?? 'unknown') : existing.email_status,
    existing.email ? existing.email_source : email ? (p.email_source ?? p.source) : existing.email_source,
    pick(existing.bio, p.bio ?? null), pick(existing.source_url, p.source_url ?? null), now, existing.id,
  );
  return { id: existing.id, created: false };
}
