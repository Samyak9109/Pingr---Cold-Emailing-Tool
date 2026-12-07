import { db, nowIso, one, run } from '../db/index.js';
import type { OutreachRow } from '../db/types.js';
import { AppError } from '../lib/errors.js';
import { TERMINAL_STATUSES, type OutreachStatus } from '../shared/status.js';

/** Allowed status transitions. The tracker service is the ONLY writer of outreach.status. */
export const TRANSITIONS: Record<OutreachStatus, OutreachStatus[]> = {
  sourced: ['drafted'],
  drafted: ['approved', 'closed'],
  approved: ['scheduled', 'sent', 'drafted', 'closed'], // approved -> sent = you sent it yourself from your mail app
  scheduled: ['sent', 'approved', 'closed'],
  sent: ['replied', 'bounced', 'no_response', 'scheduled', 'declined', 'call_booked', 'closed'],
  replied: ['call_booked', 'declined', 'closed'],
  call_booked: ['call_done', 'replied', 'closed'],
  call_done: ['thanked', 'closed'],
  thanked: ['closed'],
  closed: [],
  bounced: ['closed'],
  no_response: ['scheduled', 'replied', 'closed'],
  declined: ['closed'],
};

export function canTransition(from: OutreachStatus, to: OutreachStatus): boolean {
  return from !== to && (TRANSITIONS[from] ?? []).includes(to);
}
export const isActive = (s: string): boolean => !(TERMINAL_STATUSES as readonly string[]).includes(s);

export function addEvent(outreachId: number, type: string, meta: Record<string, unknown> = {}): void {
  run('INSERT INTO outreach_events(outreach_id, type, meta, created_at) VALUES (?,?,?,?)', outreachId, type, JSON.stringify(meta), nowIso());
}

export function getOutreach(id: number): OutreachRow {
  const row = one<OutreachRow>('SELECT * FROM outreach WHERE id = ?', id);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Outreach not found');
  return row;
}

export function transition(id: number, to: OutreachStatus, meta: Record<string, unknown> = {}): OutreachRow {
  const row = getOutreach(id);
  const from = row.status as OutreachStatus;
  if (!canTransition(from, to)) throw new AppError(409, 'INVALID_TRANSITION', `Cannot move from "${from}" to "${to}"`);
  const now = nowIso();
  db.transaction(() => {
    const sets = ['status = ?', 'updated_at = ?'];
    const params: unknown[] = [to, now];
    if (to === 'sent') sets.push('sent_at = COALESCE(sent_at, ?)'), params.push(now);
    if (to === 'replied') sets.push('replied_at = COALESCE(replied_at, ?)'), params.push(now);
    run(`UPDATE outreach SET ${sets.join(', ')} WHERE id = ?`, ...params, id);
    addEvent(id, to, { from, to, ...meta });
  })();
  return getOutreach(id);
}

/** One active outreach per person (duplicate guard). Returns the existing active row if present. */
export function findActiveOutreach(userId: number, personId: number): OutreachRow | undefined {
  return one<OutreachRow>(
    `SELECT * FROM outreach WHERE user_id = ? AND person_id = ? AND status NOT IN ('closed','bounced','no_response','declined') ORDER BY id DESC LIMIT 1`,
    userId, personId,
  );
}

export function createOutreach(userId: number, personId: number, draftId: number, connectionType: string | null, templateId: number | null): OutreachRow {
  const now = nowIso();
  const r = run(
    `INSERT INTO outreach(user_id, person_id, draft_id, active_draft_id, template_id, status, connection_type, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    userId, personId, draftId, draftId, templateId, 'drafted', connectionType, now, now,
  );
  const id = Number(r.lastInsertRowid);
  addEvent(id, 'drafted', { draft_id: draftId });
  return getOutreach(id);
}
