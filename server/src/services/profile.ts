import { z } from 'zod';
import { USER_ID, nowIso, one, run } from '../db/index.js';
import type { ProfileRow } from '../db/types.js';
import { safeArr, safeJson } from '../lib/json.js';
import { normalizeSkills } from '../lib/skills.js';

const str = z.string().default('');
const strArr = z.array(z.string()).default([]);
export const ProfileInput = z.object({
  name: str, college: str, degree: str,
  grad_year: z.union([z.number().int(), z.null()]).default(null),
  hometown: str, current_city: str,
  target_roles: strArr, skills: strArr, past_companies: strArr,
  experience: z.array(z.object({ company: str, role: str, duration: str })).default([]),
  education: z.array(z.object({ school: str, degree: str, year: str })).default([]),
  projects: z.array(z.object({ name: str, stack: strArr, summary: str })).default([]),
  orgs_clubs: strArr, hobbies: strArr, summary: str,
  github_username: str, linkedin_url: str, portfolio_url: str,
  resume_text: z.string().max(60_000).optional(),
  resume_filename: z.string().max(200).optional(),
});
export type ProfileInputT = z.infer<typeof ProfileInput>;

export interface Profile {
  name: string; college: string; degree: string; grad_year: number | null; hometown: string; current_city: string;
  target_roles: string[]; skills: string[]; past_companies: string[];
  experience: { company: string; role: string; duration: string }[];
  education: { school: string; degree: string; year: string }[];
  projects: { name: string; stack: string[]; summary: string }[];
  orgs_clubs: string[]; hobbies: string[]; summary: string;
  github_username: string; linkedin_url: string; portfolio_url: string;
  resume_filename: string | null; has_resume: boolean; updated_at: string;
}

export function latestEducation<T extends { year: string }>(edu: T[]): T | undefined {
  return [...edu].sort((a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0))[0];
}

export function rowToProfile(r: ProfileRow): Profile {
  return {
    name: r.name ?? '', college: r.college ?? '', degree: r.degree ?? '', grad_year: r.grad_year,
    hometown: r.hometown ?? '', current_city: r.current_city ?? '',
    target_roles: safeArr(r.target_roles), skills: safeArr(r.skills), past_companies: safeArr(r.past_companies),
    experience: safeJson(r.experience, []), education: safeJson(r.education, []), projects: safeJson(r.projects, []),
    orgs_clubs: safeArr(r.orgs_clubs), hobbies: safeArr(r.hobbies), summary: r.summary ?? '',
    github_username: r.github_username ?? '', linkedin_url: r.linkedin_url ?? '', portfolio_url: r.portfolio_url ?? '',
    resume_filename: r.resume_filename, has_resume: !!r.resume_filename, updated_at: r.updated_at,
  };
}

export function getProfile(userId = USER_ID): Profile | null {
  const r = one<ProfileRow>('SELECT * FROM profiles WHERE user_id = ?', userId);
  return r ? rowToProfile(r) : null;
}

export function saveProfile(input: ProfileInputT, userId = USER_ID): Profile {
  const edu = latestEducation(input.education);
  const college = input.college.trim() || edu?.school || '';
  const degree = input.degree.trim() || edu?.degree || '';
  const pastCompanies = input.past_companies.length
    ? input.past_companies
    : [...new Set(input.experience.map((e) => e.company.trim()).filter(Boolean))];
  const existing = one<ProfileRow>('SELECT * FROM profiles WHERE user_id = ?', userId);
  const resumeText = input.resume_text ?? existing?.resume_text ?? null;
  const resumeFile = input.resume_filename ?? existing?.resume_filename ?? null;
  const now = nowIso();
  const vals = [
    input.name, college, degree, input.grad_year ?? (edu ? parseInt(edu.year, 10) || null : null), input.hometown, input.current_city,
    JSON.stringify(input.target_roles), JSON.stringify(normalizeSkills(input.skills)), JSON.stringify(pastCompanies),
    JSON.stringify(input.experience), JSON.stringify(input.education), JSON.stringify(input.projects),
    JSON.stringify(input.orgs_clubs), JSON.stringify(input.hobbies), input.summary,
    input.github_username.replace(/^@/, '').trim(), input.linkedin_url, input.portfolio_url, resumeText, resumeFile, now,
  ];
  if (existing) {
    run(
      `UPDATE profiles SET name=?, college=?, degree=?, grad_year=?, hometown=?, current_city=?, target_roles=?, skills=?, past_companies=?,
       experience=?, education=?, projects=?, orgs_clubs=?, hobbies=?, summary=?, github_username=?, linkedin_url=?, portfolio_url=?,
       resume_text=?, resume_filename=?, updated_at=? WHERE user_id=?`,
      ...vals, userId,
    );
  } else {
    run(
      `INSERT INTO profiles(name, college, degree, grad_year, hometown, current_city, target_roles, skills, past_companies, experience,
       education, projects, orgs_clubs, hobbies, summary, github_username, linkedin_url, portfolio_url, resume_text, resume_filename, updated_at, user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ...vals, userId,
    );
  }
  if (input.name) run('UPDATE users SET name = ? WHERE id = ?', input.name, userId);
  return getProfile(userId)!;
}
