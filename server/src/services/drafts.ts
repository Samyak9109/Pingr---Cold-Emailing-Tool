import { USER_ID, db, nowIso, one, run } from '../db/index.js';
import type { DraftRow, JobRow, PersonRow, SignalRow, TemplateRow } from '../db/types.js';
import { AppError } from '../lib/errors.js';
import { safeJson } from '../lib/json.js';
import { logger } from '../lib/logger.js';
import { completeJson, getProvider, llmEnabled } from './llm/index.js';
import { DRAFT_SYSTEM, draftUser } from './llm/prompts.js';
import { getProfile, type Profile } from './profile.js';
import { checkQuota, consumeQuota } from './quota.js';
import { addEvent, createOutreach, findActiveOutreach, transition } from './tracker.js';
import { getHandle, startTask } from './tasks.js';
import { z } from 'zod';

export type DraftKind = 'first' | 'followup' | 'thankyou';
export type DraftMode = 'llm' | 'template';

export const DEFAULT_TEMPLATES: { kind: DraftKind; name: string; subject_tpl: string; body_tpl: string }[] = [
  { kind: 'first', name: 'Intro + 15-minute call', subject_tpl: 'Quick question from a fellow {{connection_short}}',
    body_tpl: 'Hi {{first_name}},\n\nI\'m {{user_name}}. {{connection}}\n\n{{hiring_signal}}\n\nWould you be open to a 15-minute call, or could you point me to the right person? I\'ve attached my resume.\n\nThanks,\n{{user_name}}\n\nConnect: GitHub {{github_url}} | LinkedIn {{linkedin_url}}' },
  { kind: 'followup', name: 'Gentle follow-up', subject_tpl: 'Re: Quick question from a fellow {{connection_short}}',
    body_tpl: 'Hi {{first_name}},\n\nJust a short follow-up on my note last week. I know things get busy at {{company}}. If a 15-minute call isn\'t possible, even a pointer to the right person would help a lot.\n\nThanks,\n{{user_name}}\n\nConnect: GitHub {{github_url}} | LinkedIn {{linkedin_url}}' },
  { kind: 'thankyou', name: 'Thank you after the call', subject_tpl: 'Thank you, {{first_name}}',
    body_tpl: 'Hi {{first_name}},\n\nThank you for taking the time to speak with me. I really appreciated your advice and will act on it. I\'ll keep you posted on how things go.\n\nBest,\n{{user_name}}\n\nConnect: GitHub {{github_url}} | LinkedIn {{linkedin_url}}' },
];

export function ensureDefaultTemplates(userId = USER_ID): void {
  const n = one<{ n: number }>('SELECT COUNT(*) AS n FROM templates WHERE user_id = ?', userId)?.n ?? 0;
  if (n > 0) return;
  for (const t of DEFAULT_TEMPLATES) run('INSERT INTO templates(user_id, kind, name, subject_tpl, body_tpl, is_default, updated_at) VALUES (?,?,?,?,?,1,?)', userId, t.kind, t.name, t.subject_tpl, t.body_tpl, nowIso());
}

export function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => {
    if (k === 'github_url') {
      const username = vars.github_username ?? '';
      return username ? `https://github.com/${username}` : '';
    }
    if (k === 'linkedin_url') {
      return vars.linkedin_url ?? '';
    }
    return vars[k] ?? '';
  }).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ').trim();
}

/** Strips HTML/markdown and any URL that is not explicitly allowed. GitHub and LinkedIn profiles are always preserved. */
export function sanitizeDraft(text: string, allowedUrls: string[] = []): string {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/\*\*|__|`/g, '')
    // Preserve GitHub and LinkedIn profile URLs always
    .replace(/https?:\/\/github\.com\/[A-Za-z0-9-]+/gi, (u) => u)
    .replace(/https?:\/\/www\.linkedin\.com\/in\/[A-Za-z0-9_%-]+/gi, (u) => u)
    .replace(/https?:\/\/linkedin\.com\/in\/[A-Za-z0-9_%-]+/gi, (u) => u)
    .replace(/https?:\/\/[^\s)]+/gi, (u) => (allowedUrls.some((a) => u.startsWith(a)) ? u : ''))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export const wordCount = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;

export interface DraftContext {
  userId: number; profile: Profile; person: PersonRow & { company_name: string; company_domain: string | null };
  top_reason: string | null; top_type: string | null; signal: { title: string; url: string } | null;
}

export function loadContext(userId: number, personId: number): DraftContext {
  const profile = getProfile(userId);
  if (!profile) throw new AppError(400, 'NO_PROFILE', 'Complete onboarding first (no profile yet)');
  const person = one<PersonRow & { company_name: string; company_domain: string | null }>(
    'SELECT p.*, c.name AS company_name, c.domain AS company_domain FROM people p JOIN companies c ON c.id = p.company_id WHERE p.id = ?', personId,
  );
  if (!person) throw new AppError(404, 'NOT_FOUND', `Person ${personId} not found`);
  const m = one<{ top_reason: string | null; top_type: string | null }>('SELECT top_reason, top_type FROM matches WHERE user_id = ? AND person_id = ?', userId, personId);
  const sig = one<SignalRow>('SELECT * FROM hiring_signals WHERE company_id = ? AND expires_at > ? ORDER BY detected_at DESC LIMIT 1', person.company_id, nowIso());
  return { userId, profile, person, top_reason: m?.top_reason ?? null, top_type: m?.top_type ?? null, signal: sig ? { title: sig.title, url: sig.url } : null };
}

function vars(ctx: DraftContext): Record<string, string> {
  const first = ctx.person.full_name.split(' ')[0] ?? ctx.person.full_name;
  const conn = ctx.top_reason ? `${ctx.top_reason.replace(/\.$/, '')}.` : `I'm interested in engineering work at ${ctx.person.company_name}.`;
  return {
    first_name: first, company: ctx.person.company_name, user_name: ctx.profile.name || 'a fellow engineer',
    connection: conn, connection_short: ctx.top_type === 'college' ? 'alum' : ctx.top_type === 'past_company' ? 'colleague' : 'engineer',
    hiring_signal: ctx.signal ? `I noticed ${ctx.person.company_name} is hiring for "${ctx.signal.title}" (${ctx.signal.url}).` : '',
    github_username: ctx.profile.github_username ?? '',
    linkedin_url: ctx.profile.linkedin_url ?? '',
  };
}

const DraftOut = z.object({ subject: z.string().min(3).max(140), body: z.string().min(20) });

export async function composeDraft(ctx: DraftContext, opts: { mode: DraftMode; kind: DraftKind; template?: TemplateRow | null; attachResume: boolean }): Promise<{ subject: string; body: string; model: string }> {
  const v = vars(ctx);
  const tpl = opts.template ?? one<TemplateRow>('SELECT * FROM templates WHERE user_id = ? AND kind = ? ORDER BY is_default DESC, id LIMIT 1', ctx.userId, opts.kind);
  const fallback = () => {
    const t = tpl ?? DEFAULT_TEMPLATES.find((d) => d.kind === opts.kind)!;
    const subjectTpl = 'subject_tpl' in t ? t.subject_tpl : '';
    const bodyTpl = 'body_tpl' in t ? t.body_tpl : '';
    return { subject: renderTemplate(subjectTpl, v), body: sanitizeDraft(renderTemplate(bodyTpl, v), ctx.signal ? [ctx.signal.url] : []) };
  };
  if (opts.mode === 'template' || !llmEnabled()) return { ...fallback(), model: 'template' };

  const maxWords = opts.kind === 'first' ? 100 : 70;
  const facts = {
    kind: opts.kind,
    sender: { name: ctx.profile.name, college: ctx.profile.college, summary: ctx.profile.summary, skills: ctx.profile.skills.slice(0, 8), target_roles: ctx.profile.target_roles, past_companies: ctx.profile.past_companies.slice(0, 3) },
    recipient: { first_name: v.first_name, role_title: ctx.person.role_title, company: ctx.person.company_name },
    connection: ctx.top_reason, hiring_signal: ctx.signal, resume_attached: opts.attachResume && opts.kind === 'first',
    github_url: `https://github.com/${ctx.profile.github_username ?? ''}`,
    linkedin_url: ctx.profile.linkedin_url ?? '',
  };
  const system = DRAFT_SYSTEM.replace('MAX_WORDS', String(maxWords)).replace('FIRST_NAME', v.first_name!) +
    (opts.kind === 'followup' ? '\nThis is a short follow-up to an earlier email that got no reply. Do not repeat the whole pitch.' : '') +
    (opts.kind === 'thankyou' ? '\nThis is a thank-you note after a call. Thank them specifically and briefly; no new ask.' : '');
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const out = await completeJson(DraftOut, { system: attempt ? `${system}\nIMPORTANT: the body MUST be under ${maxWords - 15} words.` : system, user: draftUser(facts), temperature: 0.5 });
      const body = sanitizeDraft(out.body, ctx.signal ? [ctx.signal.url] : []);
      if (wordCount(body) <= maxWords + 10 && wordCount(body) >= 15) return { subject: sanitizeDraft(out.subject).replace(/\n/g, ' ').slice(0, 120), body, model: getProvider().model };
    }
  } catch (e) {
    logger.warn({ err: (e as Error).message }, 'LLM draft failed, using template');
  }
  return { ...fallback(), model: 'template-fallback' };
}

export function resolveMode(requested?: string): DraftMode {
  if (requested === 'template') return 'template';
  return llmEnabled() ? 'llm' : 'template';
}

/** Creates (or replaces an unsent) first draft for a person and links it to an outreach row. Consumes 1 quota unit. */
export async function generateForPerson(userId: number, personId: number, mode: DraftMode, templateId?: number | null): Promise<DraftRow> {
  const ctx = loadContext(userId, personId);
  if (ctx.person.do_not_contact) throw new AppError(409, 'DO_NOT_CONTACT', `${ctx.person.full_name} is marked do-not-contact`);
  if (ctx.person.email && one('SELECT 1 FROM suppression_list WHERE user_id = ? AND email = ?', userId, ctx.person.email.toLowerCase())) throw new AppError(409, 'SUPPRESSED', `${ctx.person.full_name}'s address is on the suppression list`);
  const active = findActiveOutreach(userId, personId);
  if (active && !['drafted', 'approved'].includes(active.status)) throw new AppError(409, 'ALREADY_IN_PIPELINE', `${ctx.person.full_name} is already in your pipeline (${active.status})`);
  const template = templateId ? one<TemplateRow>('SELECT * FROM templates WHERE id = ? AND user_id = ?', templateId, userId) : null;
  consumeQuota(1, userId);
  const composed = await composeDraft(ctx, { mode, kind: 'first', template, attachResume: !!ctx.profile.resume_filename });
  const now = nowIso();
  const draftId = db.transaction(() => {
    if (active) {
      run("UPDATE drafts SET status = 'discarded', updated_at = ? WHERE outreach_id = ? AND status != 'discarded'", now, active.id);
      if (active.status === 'approved') transition(active.id, 'drafted', { reason: 'regenerated' });
    }
    const r = run(
      `INSERT INTO drafts(user_id, person_id, template_id, kind, outreach_id, subject, body, status, attach_resume, model, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      userId, personId, template?.id ?? one<TemplateRow>('SELECT id FROM templates WHERE user_id = ? AND kind = ? ORDER BY is_default DESC LIMIT 1', userId, 'first')?.id ?? null,
      'first', active?.id ?? null, composed.subject, composed.body, 'generated', ctx.profile.resume_filename ? 1 : 0, composed.model, now, now,
    );
    const id = Number(r.lastInsertRowid);
    if (active) {
      run('UPDATE outreach SET draft_id = ?, active_draft_id = ?, connection_type = ?, updated_at = ? WHERE id = ?', id, id, ctx.top_type, now, active.id);
      run('UPDATE drafts SET outreach_id = ? WHERE id = ?', active.id, id);
    } else {
      const o = createOutreach(userId, personId, id, ctx.top_type, null);
      run('UPDATE drafts SET outreach_id = ? WHERE id = ?', o.id, id);
      run('UPDATE outreach SET template_id = (SELECT template_id FROM drafts WHERE id = ?) WHERE id = ?', id, o.id);
    }
    return id;
  })();
  return one<DraftRow>('SELECT * FROM drafts WHERE id = ?', draftId)!;
}

export async function regenerateDraft(draftId: number, userId = USER_ID): Promise<DraftRow> {
  const d = one<DraftRow>('SELECT * FROM drafts WHERE id = ? AND user_id = ?', draftId, userId);
  if (!d) throw new AppError(404, 'NOT_FOUND', 'Draft not found');
  if (d.status === 'discarded') throw new AppError(409, 'DISCARDED', 'This draft was discarded');
  const ctx = loadContext(userId, d.person_id);
  consumeQuota(1, userId); // regenerations count against the quota
  const template = d.template_id ? one<TemplateRow>('SELECT * FROM templates WHERE id = ?', d.template_id) : null;
  const composed = await composeDraft(ctx, { mode: resolveMode(), kind: d.kind as DraftKind, template, attachResume: !!d.attach_resume });
  run("UPDATE drafts SET subject = ?, body = ?, status = 'generated', regen_count = regen_count + 1, model = ?, updated_at = ? WHERE id = ?", composed.subject, composed.body, composed.model, nowIso(), draftId);
  if (d.outreach_id && d.status === 'approved') { try { transition(d.outreach_id, 'drafted', { reason: 'regenerated' }); } catch { /* not in approved state */ } }
  return one<DraftRow>('SELECT * FROM drafts WHERE id = ?', draftId)!;
}

export function approveDraft(draftId: number, userId = USER_ID): DraftRow {
  const d = one<DraftRow>('SELECT * FROM drafts WHERE id = ? AND user_id = ?', draftId, userId);
  if (!d) throw new AppError(404, 'NOT_FOUND', 'Draft not found');
  if (d.status === 'discarded') throw new AppError(409, 'DISCARDED', 'Discarded drafts cannot be approved');
  if (d.subject.trim().length < 2 || d.body.trim().length < 10) throw new AppError(400, 'EMPTY_DRAFT', 'Subject and body are required');
  run("UPDATE drafts SET status = 'approved', updated_at = ? WHERE id = ?", nowIso(), draftId);
  if (d.outreach_id) {
    const o = one<{ status: string }>('SELECT status FROM outreach WHERE id = ?', d.outreach_id);
    if (o?.status === 'drafted') transition(d.outreach_id, 'approved', { draft_id: draftId });
    else addEvent(d.outreach_id, 'approved', { draft_id: draftId, kind: d.kind });
  }
  return one<DraftRow>('SELECT * FROM drafts WHERE id = ?', draftId)!;
}

export function discardDraft(draftId: number, userId = USER_ID): DraftRow {
  const d = one<DraftRow>('SELECT * FROM drafts WHERE id = ? AND user_id = ?', draftId, userId);
  if (!d) throw new AppError(404, 'NOT_FOUND', 'Draft not found');
  run("UPDATE drafts SET status = 'discarded', updated_at = ? WHERE id = ?", nowIso(), draftId);
  if (d.outreach_id && d.kind === 'first') {
    const o = one<{ status: string }>('SELECT status FROM outreach WHERE id = ?', d.outreach_id);
    if (o && ['drafted', 'approved'].includes(o.status)) transition(d.outreach_id, 'closed', { reason: 'draft_discarded' });
  }
  return one<DraftRow>('SELECT * FROM drafts WHERE id = ?', draftId)!;
}

/** Creates a follow-up / thank-you draft tied to an existing outreach row. */
export async function createLinkedDraft(outreachId: number, kind: 'followup' | 'thankyou', userId = USER_ID): Promise<DraftRow> {
  const o = one<{ id: number; person_id: number; connection_type: string | null }>('SELECT id, person_id, connection_type FROM outreach WHERE id = ? AND user_id = ?', outreachId, userId);
  if (!o) throw new AppError(404, 'NOT_FOUND', 'Outreach not found');
  const ctx = loadContext(userId, o.person_id);
  consumeQuota(1, userId);
  const composed = await composeDraft(ctx, { mode: resolveMode(), kind, attachResume: false });
  const now = nowIso();
  const r = run(
    `INSERT INTO drafts(user_id, person_id, template_id, kind, outreach_id, subject, body, status, attach_resume, model, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,0,?,?,?)`,
    userId, o.person_id, one<TemplateRow>('SELECT id FROM templates WHERE user_id = ? AND kind = ? ORDER BY is_default DESC LIMIT 1', userId, kind)?.id ?? null, kind, outreachId,
    composed.subject, composed.body, 'generated', composed.model, now, now,
  );
  addEvent(outreachId, kind === 'followup' ? 'followup_drafted' : 'note', { draft_id: Number(r.lastInsertRowid), kind });
  return one<DraftRow>('SELECT * FROM drafts WHERE id = ?', r.lastInsertRowid)!;
}

// ---- bulk generation job (job_queue) ----------------------------------------
export interface GenerateJobPayload {
  user_id: number; task_id?: string; person_ids: number[]; mode: DraftMode; template_id?: number | null;
  total: number; done: number; failed: number; errors: { person_id: number; message: string }[]; draft_ids: number[]; finished?: boolean;
}

export function enqueueGenerate(userId: number, personIds: number[], mode: DraftMode, templateId?: number | null): { jobId: number; taskId: string } {
  const ids = [...new Set(personIds)];
  const d = checkQuota(ids.length, userId);
  if (!d.ok) throw new AppError(429, 'QUOTA_EXCEEDED', `Not enough draft quota: ${d.reason === 'month' ? 'monthly' : 'rolling 7-day'} limit leaves room for ${d.allowed} more`, d);
  const h = startTask('drafts', `Writing ${ids.length} draft email${ids.length === 1 ? '' : 's'}`, ids.length);
  h.message('Waiting to start');
  const payload: GenerateJobPayload = { user_id: userId, task_id: h.id, person_ids: ids, mode, template_id: templateId ?? null, total: ids.length, done: 0, failed: 0, errors: [], draft_ids: [] };
  const now = nowIso();
  const jobId = Number(run("INSERT INTO job_queue(kind, payload, run_at, status, created_at, updated_at) VALUES ('generate_drafts', ?, ?, 'pending', ?, ?)", JSON.stringify(payload), now, now, now).lastInsertRowid);
  return { jobId, taskId: h.id };
}

export async function runGenerateJob(job: JobRow): Promise<void> {
  const p = safeJson<GenerateJobPayload>(job.payload, null as unknown as GenerateJobPayload);
  if (!p) throw new Error('bad job payload');
  const h = p.task_id ? getHandle(p.task_id) : undefined;
  const save = () => run('UPDATE job_queue SET payload = ?, updated_at = ? WHERE id = ?', JSON.stringify(p), nowIso(), job.id);
  for (const pid of p.person_ids) {
    const who = one<{ full_name: string }>('SELECT full_name FROM people WHERE id = ?', pid)?.full_name ?? 'contact';
    h?.progress(p.done + p.failed, p.total, `Writing email for ${who} (${p.done + p.failed + 1}/${p.total})`);
    try {
      const d = await generateForPerson(p.user_id, pid, p.mode, p.template_id);
      p.done++; p.draft_ids.push(d.id);
    } catch (e) {
      p.failed++; p.errors.push({ person_id: pid, message: (e as Error).message });
      if (e instanceof AppError && e.code === 'QUOTA_EXCEEDED') {
        const rest = p.person_ids.slice(p.person_ids.indexOf(pid) + 1);
        for (const r of rest) { p.failed++; p.errors.push({ person_id: r, message: 'Skipped: quota reached' }); }
        save();
        break;
      }
    }
    save();
  }
  p.finished = true;
  save();
  h?.finish({ done: p.done, failed: p.failed, errors: p.errors.slice(0, 5) }, `${p.done} draft${p.done === 1 ? '' : 's'} ready${p.failed ? `, ${p.failed} skipped (${p.errors[0]?.message ?? ''})` : ''}`);
}
