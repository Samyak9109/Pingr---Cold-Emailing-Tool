import { Router } from 'express';
import { z } from 'zod';
import { USER_ID, all, nowIso, one, run } from '../db/index.js';
import type { OutreachRow } from '../db/types.js';
import { OUTREACH_STATUSES } from '../shared/status.js';
import { AppError, ah } from '../lib/errors.js';
import { safeJson } from '../lib/json.js';
import { createLinkedDraft } from '../services/drafts.js';
import { buildIcs } from '../services/ics.js';
import { scheduleOutreach } from '../services/outreach.js';
import { addEvent, getOutreach, transition } from '../services/tracker.js';

export const outreachRouter = Router();

const SELECT = `SELECT o.*, p.full_name, p.role_title, p.role_category, p.email, p.email_status, p.location, c.name AS company_name, c.stage AS company_stage,
  m.top_reason, d.subject AS draft_subject, (SELECT MAX(e.created_at) FROM outreach_events e WHERE e.outreach_id = o.id) AS last_activity,
  (SELECT COUNT(*) FROM drafts f WHERE f.outreach_id = o.id AND f.kind = 'followup' AND f.status IN ('generated','edited','approved') AND f.created_at > COALESCE(o.sent_at, o.created_at)) AS pending_followup_drafts
  FROM outreach o JOIN people p ON p.id = o.person_id JOIN companies c ON c.id = p.company_id
  LEFT JOIN matches m ON m.person_id = p.id AND m.user_id = o.user_id LEFT JOIN drafts d ON d.id = o.draft_id`;

function filters(q: Record<string, unknown>) {
  const where = ['o.user_id = ?']; const params: unknown[] = [USER_ID];
  const s = (k: string) => (typeof q[k] === 'string' && q[k] ? String(q[k]) : undefined);
  if (s('status')) { const st = s('status')!.split(','); where.push(`o.status IN (${st.map(() => '?').join(',')})`); params.push(...st); }
  if (s('company_id')) { where.push('c.id = ?'); params.push(Number(s('company_id'))); }
  if (s('connection_type')) { where.push('o.connection_type = ?'); params.push(s('connection_type')); }
  if (s('role_category')) { where.push('p.role_category = ?'); params.push(s('role_category')); }
  if (s('from')) { where.push('o.created_at >= ?'); params.push(`${s('from')}T00:00:00.000Z`); }
  if (s('to')) { where.push('o.created_at <= ?'); params.push(`${s('to')}T23:59:59.999Z`); }
  if (s('search')) { where.push('(p.full_name LIKE ? OR c.name LIKE ?)'); params.push(`%${s('search')}%`, `%${s('search')}%`); }
  return { where: where.join(' AND '), params };
}
const SORTS: Record<string, string> = { updated: 'o.updated_at DESC', sent: 'o.sent_at DESC', company: 'c.name ASC', person: 'p.full_name ASC', status: 'o.status ASC' };

outreachRouter.get('/digest', ah(async (_req, res) => {
  const now = nowIso(); const weekEnd = new Date(Date.now() + 7 * 86400_000).toISOString();
  const n = (sql: string, ...p: unknown[]) => one<{ n: number }>(sql, ...p)?.n ?? 0;
  res.json({
    replies_waiting: n("SELECT COUNT(*) AS n FROM outreach WHERE user_id = ? AND status = 'replied'", USER_ID),
    followups_due: n(`SELECT COUNT(*) AS n FROM outreach o WHERE o.user_id = ? AND o.status = 'sent' AND (o.followup_due_at <= ? OR EXISTS (SELECT 1 FROM drafts f WHERE f.outreach_id = o.id AND f.kind = 'followup' AND f.status IN ('generated','edited','approved') AND f.created_at > COALESCE(o.sent_at, o.created_at)))`, USER_ID, now),
    calls_this_week: n("SELECT COUNT(*) AS n FROM outreach WHERE user_id = ? AND status = 'call_booked' AND call_at BETWEEN ? AND ?", USER_ID, now, weekEnd),
    drafts_to_review: n("SELECT COUNT(*) AS n FROM drafts WHERE user_id = ? AND status IN ('generated','edited')", USER_ID),
  });
}));

outreachRouter.get('/export.csv', ah(async (req, res) => {
  const f = filters(req.query);
  const rows = all<Record<string, unknown>>(`${SELECT} WHERE ${f.where} ORDER BY o.updated_at DESC`, ...f.params);
  const esc = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
  const cols = ['full_name', 'company_name', 'role_title', 'status', 'connection_type', 'attempt_no', 'sent_at', 'replied_at', 'call_at', 'notes'];
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', 'attachment; filename="pingr-outreach.csv"');
  res.send([cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n'));
}));

outreachRouter.get('/', ah(async (req, res) => {
  const f = filters(req.query);
  const sort = SORTS[String(req.query.sort ?? 'updated')] ?? SORTS.updated!;
  res.json({ items: all(`${SELECT} WHERE ${f.where} ORDER BY ${sort} LIMIT 1000`, ...f.params) });
}));

outreachRouter.post('/schedule', ah(async (req, res) => {
  const b = z.object({ outreach_ids: z.array(z.number().int()).min(1).max(100), start_at: z.string().optional(), confirmed_person_ids: z.array(z.number().int()).optional() }).parse(req.body);
  res.json({ results: scheduleOutreach(USER_ID, b) });
}));

outreachRouter.patch('/:id', ah(async (req, res) => {
  const id = Number(req.params.id);
  const b = z.object({ status: z.enum(OUTREACH_STATUSES).optional(), notes: z.string().max(5000).optional(), call_at: z.string().nullable().optional() }).parse(req.body);
  let o = getOutreach(id);
  if (o.user_id !== USER_ID) throw new AppError(404, 'NOT_FOUND', 'Outreach not found');
  if (b.call_at !== undefined) {
    if (b.call_at && Number.isNaN(new Date(b.call_at).getTime())) throw new AppError(400, 'BAD_DATE', 'Invalid call_at');
    run('UPDATE outreach SET call_at = ?, updated_at = ? WHERE id = ?', b.call_at ? new Date(b.call_at).toISOString() : null, nowIso(), id);
    if (b.call_at && !b.status && o.status === 'replied') o = transition(id, 'call_booked', { call_at: b.call_at });
    else if (b.call_at) addEvent(id, 'note', { text: `Call time set to ${b.call_at}` });
  }
  if (b.status && b.status !== o.status) {
    o = transition(id, b.status, b.status === 'call_booked' ? { call_at: b.call_at ?? o.call_at } : {});
  }
  if (b.notes !== undefined) run('UPDATE outreach SET notes = ?, updated_at = ? WHERE id = ?', b.notes, nowIso(), id);
  res.json({ outreach: one(`${SELECT} WHERE o.id = ?`, id) });
}));

outreachRouter.post('/:id/notes', ah(async (req, res) => {
  const id = Number(req.params.id); getOutreach(id);
  const { text } = z.object({ text: z.string().min(1).max(2000) }).parse(req.body);
  addEvent(id, 'note', { text });
  res.status(201).json({ ok: true });
}));
outreachRouter.post('/:id/draft', ah(async (req, res) => {
  const { kind } = z.object({ kind: z.enum(['followup', 'thankyou']) }).parse(req.body);
  res.status(201).json({ draft: await createLinkedDraft(Number(req.params.id), kind) });
}));
outreachRouter.get('/:id/events', ah(async (req, res) => {
  const id = Number(req.params.id); getOutreach(id);
  res.json({ items: all<{ meta: string }>('SELECT * FROM outreach_events WHERE outreach_id = ? ORDER BY id', id).map((e) => ({ ...e, meta: safeJson(e.meta, {}) })) });
}));
outreachRouter.get('/:id/ics', ah(async (req, res) => {
  const o = one<OutreachRow & { full_name: string; company_name: string }>('SELECT o.*, p.full_name, c.name AS company_name FROM outreach o JOIN people p ON p.id = o.person_id JOIN companies c ON c.id = p.company_id WHERE o.id = ? AND o.user_id = ?', Number(req.params.id), USER_ID);
  if (!o) throw new AppError(404, 'NOT_FOUND', 'Outreach not found');
  if (!o.call_at) throw new AppError(400, 'NO_CALL_TIME', 'Set a call date/time first');
  res.setHeader('content-type', 'text/calendar; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="call-${o.id}.ics"`);
  res.send(buildIcs({ id: o.id, start: new Date(o.call_at), summary: `Call with ${o.full_name} (${o.company_name})`, description: o.notes ?? '' }));
}));
