import { USER_ID, all, nowIso, one, run } from '../db/index.js';
import type { OutreachRow } from '../db/types.js';
import { env } from '../env.js';
import { logger } from '../lib/logger.js';
import { createLinkedDraft } from '../services/drafts.js';
import { transition } from '../services/tracker.js';

/** Creates follow-up DRAFTS (never sends). After MAX_ATTEMPTS emails with no reply the outreach becomes no_response. */
export async function followUpTick(): Promise<number> {
  const due = all<OutreachRow>(`SELECT * FROM outreach WHERE user_id = ? AND status = 'sent' AND followup_due_at IS NOT NULL AND followup_due_at <= ?`, USER_ID, nowIso());
  let n = 0;
  for (const o of due) {
    try {
      if (o.attempt_no >= env.MAX_ATTEMPTS) { transition(o.id, 'no_response', { attempts: o.attempt_no }); continue; }
      const pending = one(`SELECT 1 FROM drafts WHERE outreach_id = ? AND kind = 'followup' AND status IN ('generated','edited','approved') AND created_at > ?`, o.id, o.sent_at ?? o.created_at);
      if (pending) continue;
      await createLinkedDraft(o.id, 'followup');
      run('UPDATE outreach SET followup_due_at = NULL, updated_at = ? WHERE id = ?', nowIso(), o.id);
      n++;
    } catch (e) {
      logger.warn({ outreach: o.id, err: (e as Error).message }, 'follow-up draft skipped');
    }
  }
  return n;
}
