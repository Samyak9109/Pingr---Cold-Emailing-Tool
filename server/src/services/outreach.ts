import { nowIso, one, run } from '../db/index.js';
import type { DraftRow, OutreachRow, PersonRow } from '../db/types.js';
import { AppError } from '../lib/errors.js';
import { enqueue } from '../jobs/queue.js';
import { getSendSettings } from './settings.js';
import { nextWindowStart } from './scheduler.js';
import { transition } from './tracker.js';

export interface ScheduleResult { outreach_id: number; ok: boolean; error?: string; scheduled_for?: string }

export function scheduleOutreach(userId: number, a: { outreach_ids: number[]; start_at?: string; confirmed_person_ids?: number[] }): ScheduleResult[] {
  const settings = getSendSettings(userId);
  const start = a.start_at ? new Date(a.start_at) : new Date();
  if (Number.isNaN(start.getTime())) throw new AppError(400, 'BAD_DATE', 'Invalid start_at');
  const when = nextWindowStart(new Date(Math.max(start.getTime(), Date.now())), settings);
  const confirmed = new Set(a.confirmed_person_ids ?? []);
  const out: ScheduleResult[] = [];
  for (const id of a.outreach_ids) {
    const fail = (error: string) => out.push({ outreach_id: id, ok: false, error });
    const o = one<OutreachRow>('SELECT * FROM outreach WHERE id = ? AND user_id = ?', id, userId);
    if (!o) { fail('Not found'); continue; }
    const p = one<PersonRow>('SELECT * FROM people WHERE id = ?', o.person_id)!;
    const isFollowup = o.status === 'sent' || o.status === 'no_response';
    if (!isFollowup && o.status !== 'approved') { fail(`Draft must be approved first (status: ${o.status})`); continue; }
    const draft = one<DraftRow>(`SELECT * FROM drafts WHERE outreach_id = ? AND status = 'approved' AND kind = ? ORDER BY id DESC LIMIT 1`, id, isFollowup ? 'followup' : 'first');
    if (!draft) { fail('No approved draft found'); continue; }
    if (p.do_not_contact) { fail('Person is marked do-not-contact'); continue; }
    if (!p.email) { fail('No email address yet. Find or enter one first'); continue; }
    if (p.email_status === 'invalid') { fail('Email is invalid and cannot be used'); continue; }
    if (one('SELECT 1 FROM suppression_list WHERE user_id = ? AND email = ?', userId, p.email.toLowerCase())) { fail('Address is on the suppression list'); continue; }
    if (['guessed', 'risky', 'unknown'].includes(p.email_status) && !p.email_confirmed) {
      if (confirmed.has(p.id)) run('UPDATE people SET email_confirmed = 1, updated_at = ? WHERE id = ?', nowIso(), p.id);
      else { fail(`Please confirm the ${p.email_status} address ${p.email} before sending`); continue; }
    }
    transition(id, 'scheduled', { draft_id: draft.id, scheduled_for: when.toISOString() });
    run('UPDATE outreach SET active_draft_id = ?, scheduled_for = ?, attach_resume = ? WHERE id = ?', draft.id, when.toISOString(), draft.attach_resume, id);
    enqueue('send', { outreach_id: id }, when);
    out.push({ outreach_id: id, ok: true, scheduled_for: when.toISOString() });
  }
  return out;
}

export function countRows(sql: string, ...p: unknown[]): number {
  return one<{ n: number }>(sql, ...p)?.n ?? 0;
}
