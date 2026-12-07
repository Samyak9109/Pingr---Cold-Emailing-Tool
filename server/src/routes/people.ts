import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { USER_ID, all, nowIso, one, run } from '../db/index.js';
import type { PersonRow } from '../db/types.js';
import { AppError, ah } from '../lib/errors.js';
import { safeArr } from '../lib/json.js';
import { findEmail } from '../services/emailFinder.js';
import { verifyEmail } from '../services/emailVerifier.js';
import { recomputeMatches, recomputeSoon } from '../services/matcher.js';
import { importPeople } from '../services/sources/people/csv.js';
import { syncGithub } from '../services/sources/people/github.js';
import { syncTeamPages } from '../services/sources/people/teampages.js';
import { runTask } from '../services/tasks.js';

export const peopleRouter = Router();
export const sourcesRouter = Router();
export const emailsRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

const shape = (p: PersonRow & { company_name?: string }) => ({ ...p, past_companies: safeArr(p.past_companies), skills: safeArr(p.skills) });

peopleRouter.get('/', ah(async (req, res) => {
  const q = z.object({ query: z.string().optional(), company: z.string().optional(), role_category: z.string().optional(), location: z.string().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) }).parse(req.query);
  const where: string[] = ['1=1']; const params: unknown[] = [];
  if (q.query) { where.push('(p.full_name LIKE ? OR p.role_title LIKE ? OR c.name LIKE ?)'); params.push(...Array(3).fill(`%${q.query}%`)); }
  if (q.company) { where.push(/^\d+$/.test(q.company) ? 'c.id = ?' : 'c.name LIKE ?'); params.push(/^\d+$/.test(q.company) ? Number(q.company) : `%${q.company}%`); }
  if (q.role_category) { where.push('p.role_category = ?'); params.push(q.role_category); }
  if (q.location) { where.push('p.location LIKE ?'); params.push(`%${q.location}%`); }
  const base = `FROM people p JOIN companies c ON c.id = p.company_id WHERE ${where.join(' AND ')}`;
  const total = one<{ n: number }>(`SELECT COUNT(*) AS n ${base}`, ...params)?.n ?? 0;
  const rows = all<PersonRow & { company_name: string }>(`SELECT p.*, c.name AS company_name ${base} ORDER BY p.id DESC LIMIT ? OFFSET ?`, ...params, q.pageSize, (q.page - 1) * q.pageSize);
  res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map(shape) });
}));

peopleRouter.post('/import', upload.single('file'), ah(async (req, res) => {
  const text = req.file ? req.file.buffer.toString('utf8') : typeof req.body?.csv === 'string' ? req.body.csv : '';
  if (!text.trim()) throw new AppError(400, 'NO_CSV', 'Upload a CSV file (field "file") or send {"csv": "..."}');
  const result = importPeople(text);
  recomputeSoon();
  res.json(result);
}));

peopleRouter.get('/:id', ah(async (req, res) => {
  const p = one<PersonRow & { company_name: string; company_domain: string | null }>('SELECT p.*, c.name AS company_name, c.domain AS company_domain FROM people p JOIN companies c ON c.id = p.company_id WHERE p.id = ?', Number(req.params.id));
  if (!p) throw new AppError(404, 'NOT_FOUND', 'Person not found');
  const signals = all('SELECT title, url, location, source FROM hiring_signals WHERE company_id = ? AND expires_at > ? ORDER BY detected_at DESC LIMIT 5', p.company_id, nowIso());
  res.json({ person: shape(p), signals });
}));

const Patch = z.object({
  role_title: z.string().max(200).nullable().optional(), role_category: z.enum(['engineer', 'eng_manager', 'founder_cto', 'recruiter', 'other']).optional(),
  email: z.union([z.string().email(), z.literal(''), z.null()]).optional(), email_confirmed: z.boolean().optional(), do_not_contact: z.boolean().optional(),
  location: z.string().max(120).nullable().optional(), college: z.string().max(160).nullable().optional(), linkedin_url: z.string().max(300).nullable().optional(),
});
peopleRouter.patch('/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  const cur = one<PersonRow>('SELECT * FROM people WHERE id = ?', id);
  if (!cur) throw new AppError(404, 'NOT_FOUND', 'Person not found');
  const b = Patch.parse(req.body);
  const sets: string[] = []; const params: unknown[] = [];
  for (const k of ['role_title', 'role_category', 'location', 'college', 'linkedin_url'] as const) if (b[k] !== undefined) { sets.push(`${k} = ?`); params.push(b[k]); }
  if (b.email !== undefined) {
    const email = b.email ? b.email.toLowerCase() : null;
    if (email !== cur.email) { sets.push('email = ?', "email_status = 'unknown'", "email_source = 'manual'", 'email_confirmed = 0'); params.push(email); }
  }
  if (b.email_confirmed !== undefined) { sets.push('email_confirmed = ?'); params.push(b.email_confirmed ? 1 : 0); }
  if (b.do_not_contact !== undefined) {
    sets.push('do_not_contact = ?'); params.push(b.do_not_contact ? 1 : 0);
    if (b.do_not_contact && cur.email) run('INSERT OR IGNORE INTO suppression_list(user_id, email, reason, created_at) VALUES (?,?,?,?)', USER_ID, cur.email.toLowerCase(), 'do_not_contact', nowIso());
  }
  if (sets.length) { run(`UPDATE people SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...params, nowIso(), id); recomputeSoon(); }
  res.json({ person: shape(one<PersonRow>('SELECT * FROM people WHERE id = ?', id)!) });
}));

const SyncBody = z.object({ company_ids: z.array(z.number().int()).optional(), max_companies: z.number().int().min(1).max(20).optional() });
sourcesRouter.post('/github/sync', ah(async (req, res) => {
  const b = SyncBody.parse(req.body ?? {});
  const id = runTask('github_sync', 'Finding people on GitHub', async (h) => {
    const r = await syncGithub({ companyIds: b.company_ids, maxCompanies: b.max_companies, onProgress: (d, t, m) => h.progress(d, t, m) });
    h.message('Re-ranking people'); await recomputeMatches();
    return { result: r, summary: `${r.created} new people added${r.rateLimited ? `. GitHub rate limit reached (resets ${r.resetAt ?? 'later'})` : ''}` };
  }, { singleton: true });
  res.status(202).json({ task_id: id });
}));
sourcesRouter.post('/teams/sync', ah(async (req, res) => {
  const b = SyncBody.parse(req.body ?? {});
  const id = runTask('team_sync', 'Reading company team pages', async (h) => {
    const r = await syncTeamPages({ companyIds: b.company_ids, maxCompanies: b.max_companies, onProgress: (d, t, m) => h.progress(d, t, m) });
    h.message('Re-ranking people'); await recomputeMatches();
    return { result: r, summary: `${r.created} new people found on team pages (${r.skipped.length} pages unavailable or disallowed)` };
  }, { singleton: true });
  res.status(202).json({ task_id: id });
}));

emailsRouter.post('/find', ah(async (req, res) => {
  const { person_id } = z.object({ person_id: z.number().int() }).parse(req.body);
  const p = one<PersonRow & { domain: string | null }>('SELECT p.*, c.domain FROM people p JOIN companies c ON c.id = p.company_id WHERE p.id = ?', person_id);
  if (!p) throw new AppError(404, 'NOT_FOUND', 'Person not found');
  const r = await findEmail(p.full_name, p.domain);
  if (!p.email && r.selected) run("UPDATE people SET email = ?, email_status = 'guessed', email_source = ?, email_confirmed = 0, updated_at = ? WHERE id = ?", r.selected, r.source, nowIso(), p.id);
  res.json({ ...r, kept_existing: !!p.email });
}));
emailsRouter.post('/verify', ah(async (req, res) => {
  const b = z.object({ person_id: z.number().int().optional(), email: z.string().optional() }).parse(req.body);
  if (b.person_id) {
    const p = one<PersonRow>('SELECT * FROM people WHERE id = ?', b.person_id);
    if (!p?.email) throw new AppError(400, 'NO_EMAIL', 'This person has no email yet');
    const r = await verifyEmail(p.email, { trusted: ['csv', 'github_profile', 'team_page'].includes(p.email_source ?? '') });
    run('UPDATE people SET email_status = ?, updated_at = ? WHERE id = ?', r.status, nowIso(), p.id);
    res.json(r);
    return;
  }
  if (!b.email) throw new AppError(400, 'NO_EMAIL', 'Provide person_id or email');
  res.json(await verifyEmail(b.email));
}));
