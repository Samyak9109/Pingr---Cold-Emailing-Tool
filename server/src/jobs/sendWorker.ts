import { all, nowIso, one, run } from '../db/index.js';
import type { DraftRow, OutreachRow, PersonRow } from '../db/types.js';
import { env } from '../env.js';
import { logger } from '../lib/logger.js';
import { getCredentials } from '../services/mailbox.js';
import { sendMail } from '../services/mailer.js';
import { canSendNow, randomDelayMs } from '../services/scheduler.js';
import { getSendSettings } from '../services/settings.js';
import { addEvent, transition } from '../services/tracker.js';
import { getProfile } from '../services/profile.js';
import { USER_ID } from '../db/index.js';
import { claim, complete, fail } from './queue.js';

let nextAllowedAt = 0;
let running = false;

/** Called every minute. Sends at most ONE email per tick, only inside the window and under the daily cap. */
export async function sendTick(now = new Date()): Promise<{ sent: boolean; reason?: string }> {
  if (running) return { sent: false, reason: 'busy' };
  running = true;
  try {
    const settings = getSendSettings(USER_ID);
    const since = new Date(now.getTime() - 36 * 3600_000).toISOString();
    const sentTs = all<{ created_at: string }>(`SELECT e.created_at FROM outreach_events e JOIN outreach o ON o.id = e.outreach_id WHERE o.user_id = ? AND e.type = 'sent' AND e.created_at >= ?`, USER_ID, since).map((r) => r.created_at);
    const d = canSendNow({ now, settings, sentTimestamps: sentTs, hardMaxCap: env.MAX_DAILY_SEND_CAP, nextAllowedAt });
    if (!d.ok) return { sent: false, reason: d.reason };
    const job = claim('send');
    if (!job) return { sent: false, reason: 'no_jobs' };
    const payload = JSON.parse(job.payload) as { outreach_id: number };
    try {
      const ok = await sendOne(payload.outreach_id);
      complete(job.id);
      if (ok) nextAllowedAt = Date.now() + randomDelayMs(settings);
      return { sent: ok };
    } catch (e) {
      const msg = (e as Error).message;
      const exhausted = fail(job, msg);
      addEvent(payload.outreach_id, 'send_failed', { error: msg.slice(0, 200), attempt: job.attempts });
      if (exhausted) {
        try { transition(payload.outreach_id, 'approved', { reason: 'send failed repeatedly' }); } catch { /* already moved */ }
      }
      logger.warn({ outreach: payload.outreach_id, err: msg }, 'send failed');
      return { sent: false, reason: 'error' };
    }
  } finally { running = false; }
}

/** Returns true when an email was actually sent. */
export async function sendOne(outreachId: number): Promise<boolean> {
  const o = one<OutreachRow>('SELECT * FROM outreach WHERE id = ?', outreachId);
  if (!o || o.status !== 'scheduled') return false; // moved/cancelled meanwhile
  const person = one<PersonRow>('SELECT * FROM people WHERE id = ?', o.person_id)!;
  const draft = one<DraftRow>('SELECT * FROM drafts WHERE id = ?', o.active_draft_id ?? o.draft_id ?? 0);
  if (!draft || draft.status !== 'approved') { transition(o.id, 'approved', { reason: 'no approved draft' }); return false; }
  const block = (reason: string): false => { transition(o.id, 'closed', { reason }); return false; };
  if (person.do_not_contact) return block('do_not_contact');
  if (!person.email || person.email_status === 'invalid') return block('invalid_email');
  if (one('SELECT 1 FROM suppression_list WHERE user_id = ? AND email = ?', o.user_id, person.email.toLowerCase())) return block('suppressed');
  // never send identical bodies to different people
  if (one(`SELECT 1 FROM outreach x JOIN drafts d ON d.id = x.active_draft_id WHERE x.user_id = ? AND x.person_id != ? AND x.status IN ('sent','replied','call_booked','call_done','thanked') AND d.body = ?`, o.user_id, o.person_id, draft.body)) return block('identical_body_to_another_recipient');
  const creds = getCredentials(o.user_id);
  if (!creds) throw new Error('Mailbox is not connected (Settings → Mailbox)');
  const profile = getProfile(o.user_id);
  const { messageId } = await sendMail({ creds, fromName: profile?.name ?? '', to: person.email, subject: draft.subject, body: draft.body, resumeFile: draft.attach_resume ? profile?.resume_filename : null });
  const now = new Date();
  run('UPDATE outreach SET message_id = ?, attempt_no = attempt_no + 1, scheduled_for = NULL, followup_due_at = ?, updated_at = ? WHERE id = ?', messageId, new Date(now.getTime() + env.FOLLOWUP_DAYS * 86400_000).toISOString(), nowIso(), o.id);
  transition(o.id, 'sent', { draft_id: draft.id, attempt: o.attempt_no + 1 });
  run("UPDATE drafts SET status = 'approved', updated_at = ? WHERE id = ?", nowIso(), draft.id); // kept for history
  return true;
}
