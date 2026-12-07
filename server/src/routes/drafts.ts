import { Router } from 'express';
import { z } from 'zod';
import { USER_ID, all, nowIso, one, run } from '../db/index.js';
import type { DraftRow, JobRow, TemplateRow } from '../db/types.js';
import { AppError, ah } from '../lib/errors.js';
import { safeJson } from '../lib/json.js';
import { approveDraft, discardDraft, enqueueGenerate, ensureDefaultTemplates, regenerateDraft, resolveMode, type GenerateJobPayload } from '../services/drafts.js';
import { processGenerateJobs } from '../jobs/queue.js';
import { getUsage } from '../services/quota.js';

export const draftsRouter = Router();
export const templatesRouter = Router();
export const usageRouter = Router();

usageRouter.get('/', ah(async (_req, res) => { res.json(getUsage()); }));

draftsRouter.post('/generate', ah(async (req, res) => {
  const b = z.object({ person_ids: z.array(z.number().int()).min(1).max(200), mode: z.enum(['llm', 'template']).optional(), template_id: z.number().int().nullable().optional() }).parse(req.body);
  ensureDefaultTemplates();
  const { jobId, taskId } = enqueueGenerate(USER_ID, b.person_ids, resolveMode(b.mode), b.template_id);
  void processGenerateJobs();
  res.status(202).json({ job_id: jobId, task_id: taskId });
}));

draftsRouter.get('/jobs/:id', ah(async (req, res) => {
  const j = one<JobRow>("SELECT * FROM job_queue WHERE id = ? AND kind = 'generate_drafts'", Number(req.params.id));
  if (!j) throw new AppError(404, 'NOT_FOUND', 'Job not found');
  const p = safeJson<GenerateJobPayload>(j.payload, null as unknown as GenerateJobPayload);
  res.json({ id: j.id, status: p.finished ? 'done' : j.status, total: p.total, done: p.done, failed: p.failed, errors: p.errors, draft_ids: p.draft_ids, last_error: j.last_error });
}));

draftsRouter.get('/', ah(async (req, res) => {
  const q = z.object({ status: z.string().optional(), kind: z.string().optional() }).parse(req.query);
  const where = ['d.user_id = ?']; const params: unknown[] = [USER_ID];
  if (q.status) { const s = q.status.split(','); where.push(`d.status IN (${s.map(() => '?').join(',')})`); params.push(...s); } else where.push("d.status != 'discarded'");
  if (q.kind) { where.push('d.kind = ?'); params.push(q.kind); }
  const items = all(
    `SELECT d.*, p.full_name, p.role_title, p.email, p.email_status, p.email_confirmed, p.location, c.name AS company_name, m.top_reason, m.top_type, o.status AS outreach_status,
     (SELECT h.title FROM hiring_signals h WHERE h.company_id = c.id AND h.expires_at > ? ORDER BY h.detected_at DESC LIMIT 1) AS hiring_title
     FROM drafts d JOIN people p ON p.id = d.person_id JOIN companies c ON c.id = p.company_id
     LEFT JOIN matches m ON m.person_id = p.id AND m.user_id = d.user_id LEFT JOIN outreach o ON o.id = d.outreach_id
     WHERE ${where.join(' AND ')} ORDER BY d.updated_at DESC, d.id DESC LIMIT 500`, nowIso(), ...params);
  res.json({ items });
}));

draftsRouter.put('/:id', ah(async (req, res) => {
  const b = z.object({ subject: z.string().min(1).max(200), body: z.string().min(1).max(5000), attach_resume: z.boolean().optional() }).parse(req.body);
  const id = Number(req.params.id);
  const d = one<DraftRow>('SELECT * FROM drafts WHERE id = ? AND user_id = ?', id, USER_ID);
  if (!d) throw new AppError(404, 'NOT_FOUND', 'Draft not found');
  if (d.status === 'discarded') throw new AppError(409, 'DISCARDED', 'Draft was discarded');
  // editing an approved draft sends it back for re-approval
  run("UPDATE drafts SET subject = ?, body = ?, attach_resume = ?, status = 'edited', updated_at = ? WHERE id = ?", b.subject, b.body, b.attach_resume === undefined ? d.attach_resume : b.attach_resume ? 1 : 0, nowIso(), id);
  res.json({ draft: one<DraftRow>('SELECT * FROM drafts WHERE id = ?', id) });
}));
draftsRouter.post('/:id/regenerate', ah(async (req, res) => { res.json({ draft: await regenerateDraft(Number(req.params.id)) }); }));
draftsRouter.post('/:id/approve', ah(async (req, res) => { res.json({ draft: approveDraft(Number(req.params.id)) }); }));
draftsRouter.post('/:id/discard', ah(async (req, res) => { res.json({ draft: discardDraft(Number(req.params.id)) }); }));

const TplBody = z.object({ kind: z.enum(['first', 'followup', 'thankyou']), name: z.string().min(1).max(80), subject_tpl: z.string().min(1).max(200), body_tpl: z.string().min(1).max(4000), is_default: z.boolean().optional() });
templatesRouter.get('/', ah(async (_req, res) => { ensureDefaultTemplates(); res.json({ items: all<TemplateRow>('SELECT * FROM templates WHERE user_id = ? ORDER BY kind, id', USER_ID) }); }));
templatesRouter.post('/', ah(async (req, res) => {
  const b = TplBody.parse(req.body);
  if (b.is_default) run('UPDATE templates SET is_default = 0 WHERE user_id = ? AND kind = ?', USER_ID, b.kind);
  const r = run('INSERT INTO templates(user_id, kind, name, subject_tpl, body_tpl, is_default, updated_at) VALUES (?,?,?,?,?,?,?)', USER_ID, b.kind, b.name, b.subject_tpl, b.body_tpl, b.is_default ? 1 : 0, nowIso());
  res.status(201).json({ template: one<TemplateRow>('SELECT * FROM templates WHERE id = ?', r.lastInsertRowid) });
}));
templatesRouter.put('/:id', ah(async (req, res) => {
  const b = TplBody.parse(req.body); const id = Number(req.params.id);
  if (!one('SELECT 1 FROM templates WHERE id = ? AND user_id = ?', id, USER_ID)) throw new AppError(404, 'NOT_FOUND', 'Template not found');
  if (b.is_default) run('UPDATE templates SET is_default = 0 WHERE user_id = ? AND kind = ?', USER_ID, b.kind);
  run('UPDATE templates SET kind=?, name=?, subject_tpl=?, body_tpl=?, is_default=?, updated_at=? WHERE id=?', b.kind, b.name, b.subject_tpl, b.body_tpl, b.is_default ? 1 : 0, nowIso(), id);
  res.json({ template: one<TemplateRow>('SELECT * FROM templates WHERE id = ?', id) });
}));
templatesRouter.delete('/:id', ah(async (req, res) => {
  const r = run('DELETE FROM templates WHERE id = ? AND user_id = ?', Number(req.params.id), USER_ID);
  if (!r.changes) throw new AppError(404, 'NOT_FOUND', 'Template not found');
  res.json({ ok: true });
}));
