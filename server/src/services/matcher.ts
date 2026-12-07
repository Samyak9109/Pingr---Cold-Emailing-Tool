import { USER_ID, all, db, nowIso, run } from '../db/index.js';
import type { PersonRow, SignalRow } from '../db/types.js';
import { env } from '../env.js';
import { safeArr } from '../lib/json.js';
import { logger } from '../lib/logger.js';
import { classifyJobTitle } from '../lib/roles.js';
import { cosine, embed } from './llm/index.js';
import { getProfile, type Profile } from './profile.js';

/** All ranking weights live here. */
export const MATCH_CONFIG = {
  college: 25,
  pastCompany: 20,
  skillsMax: 20,
  roleFitMax: 15,
  hiringSignal: 10,
  city: 8,
  hometown: 5,
  githubMax: 8,
  githubPerLanguage: 4,
  hobby: 3,
  semanticMax: 5,
  roleFactor: { eng_manager: 1, founder_cto: 0.9, recruiter: 0.7, engineer: 0.6, other: 0.1 } as Record<string, number>,
  stageMultiplier: (stage: string | null): number => {
    const s = (stage ?? '').toLowerCase();
    if (!s) return 1;
    if (s.includes('seed')) return 1.3;
    if (s.includes('series a')) return 1.2;
    if (s.includes('series b')) return 1.1;
    if (s.includes('series c')) return 1.0;
    if (s.includes('bootstrap')) return 1.0;
    return 0.9; // series d+, late, public, acquired
  },
};

export interface MatchProfile {
  college?: string | null; hometown?: string | null; current_city?: string | null; target_roles: string[]; skills: string[];
  past_companies: string[]; orgs_clubs: string[]; hobbies: string[];
}
export interface MatchPerson {
  id: number; company_name: string; company_stage: string | null; github_org: string | null; role_title: string | null; role_category: string;
  location: string | null; college: string | null; past_companies: string[]; skills: string[]; github_username: string | null; bio: string | null;
}
export interface MatchSignal { title: string; role_category: string | null }
export interface Reason { type: string; label: string; weight: number }
export interface MatchResult { score: number; reasons: Reason[]; top_reason: string | null; top_type: string | null }

const CONNECTION_TYPES = ['college', 'past_company', 'skills', 'city', 'hometown', 'github', 'hobby'];
const PROGRAMMING_LANGS = new Set(['python', 'javascript', 'typescript', 'java', 'go', 'rust', 'cpp', 'csharp', 'kotlin', 'swift', 'ruby', 'php', 'scala', 'c', 'shell', 'dart']);
const CITY_ALIASES: Record<string, string> = { bangalore: 'bengaluru', bengaluru: 'bengaluru', gurgaon: 'gurugram', gurugram: 'gurugram', bombay: 'mumbai', madras: 'chennai', calcutta: 'kolkata', poona: 'pune', 'new delhi': 'delhi', 'delhi ncr': 'delhi', noida: 'noida' };

export const norm = (s: string | null | undefined): string => (s ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
export function normCollege(s: string | null | undefined): string {
  return norm(s).replace(/\bindian institute of technology\b/g, 'iit').replace(/\bnational institute of technology\b/g, 'nit')
    .replace(/\bbirla institute of technology and science\b/g, 'bits').replace(/\binternational institute of information technology\b/g, 'iiit').replace(/\buniversity of\b/g, '').replace(/\b(the|of|and)\b/g, '').replace(/\s+/g, ' ').trim();
}
export function normCity(s: string | null | undefined): string {
  const n = norm(s);
  for (const [k, v] of Object.entries(CITY_ALIASES)) if (n.includes(k)) return v;
  return n.split(' ')[0] ?? '';
}
const companyKey = (s: string): string => norm(s).replace(/\b(pvt|private|ltd|limited|inc|technologies|technology|labs|india)\b/g, '').replace(/\s+/g, ' ').trim();

export function jaccard(a: string[], b: string[]): { value: number; shared: string[] } {
  const A = new Set(a), B = new Set(b);
  const shared = [...A].filter((x) => B.has(x));
  const union = new Set([...A, ...B]).size;
  return { value: union ? shared.length / union : 0, shared };
}

const ROLE_TO_CAT: [string, string[]][] = [
  ['full stack', ['fullstack', 'frontend', 'backend']], ['fullstack', ['fullstack', 'frontend', 'backend']],
  ['genai', ['ai_ml']], ['ai engineer', ['ai_ml']], ['ml', ['ai_ml']], ['machine learning', ['ai_ml']], ['data scientist', ['ai_ml']],
  ['data engineer', ['data']], ['backend', ['backend']], ['frontend', ['frontend']], ['devops', ['devops']], ['mobile', ['mobile']],
];
export function targetCategories(targets: string[]): Set<string> {
  const out = new Set<string>();
  for (const t of targets) {
    const n = norm(t);
    const hit = ROLE_TO_CAT.find(([k]) => n.includes(k));
    if (hit) hit[1].forEach((c) => out.add(c));
    else {
      const c = classifyJobTitle(t);
      if (c && c !== 'other') out.add(c);
    }
  }
  return out;
}

export function scorePerson(profile: MatchProfile, person: MatchPerson, signals: MatchSignal[], cfg = MATCH_CONFIG): MatchResult {
  const reasons: Reason[] = [];
  const add = (type: string, label: string, weight: number) => { if (weight > 0) reasons.push({ type, label, weight: Math.round(weight * 100) / 100 }); };

  // 1. same college
  const pc = normCollege(profile.college), qc = normCollege(person.college);
  if (pc && qc && (pc === qc || pc.includes(qc) || qc.includes(pc))) add('college', `Both studied at ${profile.college}`, cfg.college);

  // 2. past company overlap (they work where you worked, or they worked where you worked)
  const mine = profile.past_companies.map(companyKey).filter(Boolean);
  const theirCurrent = companyKey(person.company_name);
  const theirPast = person.past_companies.map(companyKey);
  const hitCurrent = profile.past_companies.find((c) => companyKey(c) === theirCurrent);
  const hitPast = profile.past_companies.find((c) => theirPast.includes(companyKey(c)));
  if (hitCurrent && mine.length) add('past_company', `You worked at ${hitCurrent}, where they work now`, cfg.pastCompany);
  else if (hitPast) add('past_company', `Both worked at ${hitPast}`, cfg.pastCompany);

  // 3. skills Jaccard (scaled so a 50% overlap earns full marks)
  const j = jaccard(profile.skills, person.skills);
  if (j.shared.length) add('skills', `Shared stack: ${j.shared.slice(0, 4).join(', ')}`, cfg.skillsMax * Math.min(1, j.value * 2));

  // 4. role fit
  let factor = cfg.roleFactor[person.role_category] ?? 0.1;
  const targets = targetCategories(profile.target_roles);
  const personCat = classifyJobTitle(person.role_title ?? '');
  if (personCat && targets.has(personCat)) factor = Math.min(1, factor + 0.3);
  if (!profile.target_roles.length) factor *= 0.7;
  if (factor > 0.2) {
    const label = { eng_manager: 'Engineering manager', founder_cto: 'Founder / CTO', recruiter: 'Tech recruiter', engineer: 'Engineer (referral route)', other: 'Team member' }[person.role_category] ?? 'Team member';
    add('role', `${label}${personCat && targets.has(personCat) ? ' in your target area' : ''}`, cfg.roleFitMax * factor);
  }

  // 5. active hiring signal for a role the user wants
  const hit = signals.find((s) => (s.role_category ? (targets.size ? targets.has(s.role_category) : true) : false)) ?? (targets.size ? undefined : signals[0]);
  if (hit) add('hiring', `${person.company_name} is hiring: ${hit.title}`, cfg.hiringSignal);

  // 6. city / hometown
  const myCity = normCity(profile.current_city), theirCity = normCity(person.location);
  if (myCity && theirCity && myCity === theirCity) add('city', `Both based in ${profile.current_city}`, cfg.city);
  const myHome = normCity(profile.hometown);
  if (myHome && theirCity && myHome === theirCity && myHome !== myCity) add('hometown', `Both from ${profile.hometown}`, cfg.hometown);

  // 7. GitHub signal: same org (listed in your clubs/orgs) or overlapping languages
  if (person.github_org && profile.orgs_clubs.some((o) => norm(o) === norm(person.github_org))) add('github', `Both part of the ${person.github_org} GitHub org`, cfg.githubMax);
  else if (person.github_username) {
    const langs = j.shared.filter((s) => PROGRAMMING_LANGS.has(s));
    if (langs.length) add('github', `Both write ${langs.slice(0, 3).join(', ')} on GitHub`, Math.min(cfg.githubMax, langs.length * cfg.githubPerLanguage));
  }

  // 8. shared hobby / club
  const bio = norm(`${person.bio ?? ''}`);
  const interest = [...profile.hobbies, ...profile.orgs_clubs].find((h) => norm(h).length > 2 && bio.includes(norm(h)));
  if (interest) add('hobby', `Shared interest: ${interest}`, cfg.hobby);

  const raw = reasons.reduce((a, r) => a + r.weight, 0);
  const score = Math.round(raw * cfg.stageMultiplier(person.company_stage) * 100) / 100;
  reasons.sort((a, b) => b.weight - a.weight);
  const top = reasons.find((r) => CONNECTION_TYPES.includes(r.type)) ?? reasons[0];
  return { score, reasons, top_reason: top?.label ?? null, top_type: top?.type ?? null };
}

interface PersonJoin extends PersonRow { company_name: string; company_stage: string | null; github_org: string | null }

function toMatchProfile(p: Profile): MatchProfile {
  return { college: p.college, hometown: p.hometown, current_city: p.current_city, target_roles: p.target_roles, skills: p.skills, past_companies: p.past_companies, orgs_clubs: p.orgs_clubs, hobbies: p.hobbies };
}

const embedCache = new Map<string, number[] | null>();

export async function recomputeMatches(userId = USER_ID): Promise<number> {
  const profile = getProfile(userId);
  if (!profile) {
    run('DELETE FROM matches WHERE user_id = ?', userId);
    return 0;
  }
  const mp = toMatchProfile(profile);
  const people = all<PersonJoin>(
    `SELECT p.*, c.name AS company_name, c.stage AS company_stage, c.github_org FROM people p JOIN companies c ON c.id = p.company_id WHERE p.do_not_contact = 0`,
  );
  const sigRows = all<SignalRow>('SELECT * FROM hiring_signals WHERE expires_at > ?', nowIso());
  const byCompany = new Map<number, MatchSignal[]>();
  for (const s of sigRows) byCompany.set(s.company_id, [...(byCompany.get(s.company_id) ?? []), { title: s.title, role_category: s.role_category }]);

  let profileVec: number[] | null = null;
  if (env.ENABLE_EMBEDDINGS) profileVec = await embed(`${profile.summary}\n${profile.skills.join(', ')}\n${profile.target_roles.join(', ')}`);

  const scored: { id: number; res: MatchResult }[] = [];
  for (const p of people) {
    const mpers: MatchPerson = {
      id: p.id, company_name: p.company_name, company_stage: p.company_stage, github_org: p.github_org, role_title: p.role_title,
      role_category: p.role_category, location: p.location, college: p.college, past_companies: safeArr(p.past_companies),
      skills: safeArr(p.skills), github_username: p.github_username, bio: p.bio,
    };
    const res = scorePerson(mp, mpers, byCompany.get(p.company_id) ?? []);
    if (profileVec) {
      const key = `${p.id}:${p.updated_at}`;
      if (!embedCache.has(key)) embedCache.set(key, await embed(`${p.role_title ?? ''}\n${p.bio ?? ''}\n${mpers.skills.join(', ')}`));
      const v = embedCache.get(key);
      if (v) {
        const sim = Math.max(0, cosine(profileVec, v));
        const w = Math.round(sim * MATCH_CONFIG.semanticMax * 100) / 100;
        if (w > 0) { res.reasons.push({ type: 'semantic', label: 'Similar background (embeddings)', weight: w }); res.score = Math.round((res.score + w) * 100) / 100; }
      }
    }
    scored.push({ id: p.id, res });
  }
  scored.sort((a, b) => b.res.score - a.res.score || a.id - b.id);
  const now = nowIso();
  db.transaction(() => {
    run('DELETE FROM matches WHERE user_id = ?', userId);
    const ins = db.prepare('INSERT INTO matches(user_id, person_id, score, rank, reasons, top_reason, top_type, computed_at) VALUES (?,?,?,?,?,?,?,?)');
    scored.forEach((s, i) => ins.run(userId, s.id, s.res.score, i + 1, JSON.stringify(s.res.reasons), s.res.top_reason, s.res.top_type, now));
  })();
  logger.info({ count: scored.length }, 'matches recomputed');
  return scored.length;
}

/** Fire-and-forget recompute that never throws into callers. */
export function recomputeSoon(userId = USER_ID): void {
  setImmediate(() => { recomputeMatches(userId).catch((e) => logger.warn({ err: (e as Error).message }, 'recompute failed')); });
}
