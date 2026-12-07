import { Router } from 'express';
import { z } from 'zod';
import { USER_ID, all, nowIso, one } from '../db/index.js';
import { ah } from '../lib/errors.js';
import { safeArr, safeJson } from '../lib/json.js';
import { recomputeMatches } from '../services/matcher.js';

export const matchRouter = Router();
export const signalsRouter = Router();

matchRouter.post('/recompute', ah(async (_req, res) => { res.json({ ranked: await recomputeMatches() }); }));

matchRouter.get('/facets', ah(async (_req, res) => {
  res.json({
    companies: all('SELECT c.id, c.name, COUNT(*) AS people FROM matches m JOIN people p ON p.id = m.person_id JOIN companies c ON c.id = p.company_id WHERE m.user_id = ? GROUP BY c.id ORDER BY people DESC, c.name LIMIT 200', USER_ID),
    cities: all<{ location: string }>("SELECT DISTINCT trim(substr(p.location, 1, instr(p.location || ',', ',') - 1)) AS location FROM people p WHERE p.location IS NOT NULL AND p.location != '' ORDER BY 1 LIMIT 100").map((r) => r.location).filter(Boolean),
    connection_types: ['college', 'past_company', 'skills', 'city', 'hometown', 'github', 'hobby', 'role', 'hiring'],
  });
}));

matchRouter.get('/', ah(async (req, res) => {
  const q = z.object({
    query: z.string().optional(), company_id: z.coerce.number().int().optional(), city: z.string().optional(), role_category: z.string().optional(),
    verified: z.enum(['1', '0']).optional(), connection_type: z.string().optional(), hiring: z.enum(['1', '0']).optional(),
    page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(50),
  }).parse(req.query);
  const now = nowIso();
  const where = ['m.user_id = ?', 'p.do_not_contact = 0']; const params: unknown[] = [USER_ID];
  if (q.query) { where.push('(p.full_name LIKE ? OR p.role_title LIKE ? OR c.name LIKE ?)'); params.push(...Array(3).fill(`%${q.query}%`)); }
  if (q.company_id) { where.push('c.id = ?'); params.push(q.company_id); }
  if (q.city) { where.push('p.location LIKE ?'); params.push(`%${q.city}%`); }
  if (q.role_category) { where.push('p.role_category = ?'); params.push(q.role_category); }
  if (q.verified === '1') where.push("p.email_status = 'verified'");
  if (q.connection_type) { where.push('m.top_type = ?'); params.push(q.connection_type); }
  if (q.hiring === '1') { where.push('EXISTS (SELECT 1 FROM hiring_signals h WHERE h.company_id = c.id AND h.expires_at > ?)'); params.push(now); }
  const from = `FROM matches m JOIN people p ON p.id = m.person_id JOIN companies c ON c.id = p.company_id WHERE ${where.join(' AND ')}`;
  const total = one<{ n: number }>(`SELECT COUNT(*) AS n ${from}`, ...params)?.n ?? 0;
  const rows = all<Record<string, unknown>>(
    `SELECT m.rank, m.score, m.reasons, m.top_reason, m.top_type, p.id AS person_id, p.full_name, p.role_title, p.role_category, p.location, p.email, p.email_status, p.email_confirmed,
     p.source, p.source_url, p.github_url, p.linkedin_url, p.bio, p.skills, p.college, c.id AS company_id, c.name AS company_name, c.stage AS company_stage, c.domain AS company_domain,
     (SELECT COUNT(*) FROM hiring_signals h WHERE h.company_id = c.id AND h.expires_at > ?) AS hiring_count,
     (SELECT h.title FROM hiring_signals h WHERE h.company_id = c.id AND h.expires_at > ? ORDER BY h.detected_at DESC LIMIT 1) AS hiring_title,
     (SELECT h.url FROM hiring_signals h WHERE h.company_id = c.id AND h.expires_at > ? ORDER BY h.detected_at DESC LIMIT 1) AS hiring_url,
     (SELECT o.status FROM outreach o WHERE o.person_id = p.id AND o.user_id = m.user_id ORDER BY o.id DESC LIMIT 1) AS outreach_status
     ${from} ORDER BY m.rank LIMIT ? OFFSET ?`,
    now, now, now, ...params, q.pageSize, (q.page - 1) * q.pageSize,
  );
  res.json({ total, page: q.page, pageSize: q.pageSize, items: rows.map((r) => ({ ...r, reasons: safeJson(r.reasons, []), skills: safeArr(r.skills) })) });
}));

signalsRouter.get('/', ah(async (req, res) => {
  const q = z.object({ company_id: z.coerce.number().int().optional(), role_category: z.string().optional(), limit: z.coerce.number().int().max(500).default(100) }).parse(req.query);
  const where = ['h.expires_at > ?']; const params: unknown[] = [nowIso()];
  if (q.company_id) { where.push('h.company_id = ?'); params.push(q.company_id); }
  if (q.role_category) { where.push('h.role_category = ?'); params.push(q.role_category); }
  res.json({ items: all(`SELECT h.*, c.name AS company_name FROM hiring_signals h JOIN companies c ON c.id = h.company_id WHERE ${where.join(' AND ')} ORDER BY h.detected_at DESC LIMIT ?`, ...params, q.limit) });
}));
