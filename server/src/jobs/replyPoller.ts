import { logger } from '../lib/logger.js';
import { pollReplies } from '../services/mailbox.js';
import { detectManualSends } from '../services/mailDrafts.js';

let running = false;
export async function replyTick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const sent = await detectManualSends(); // emails you sent yourself from drafts Pingr saved
    if (sent) logger.info({ sent }, 'manual sends detected');
    const r = await pollReplies();
    if (r.replies || r.bounces) logger.info(r, 'mailbox poll');
  } catch (e) {
    logger.warn({ err: (e as Error).message }, 'reply poll failed');
  } finally { running = false; }
}
