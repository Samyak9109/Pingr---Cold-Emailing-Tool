import { Router } from 'express';
import { z } from 'zod';
import { AppError, ah } from '../lib/errors.js';
import { detectManualSends, saveDraftsToMailbox } from '../services/mailDrafts.js';
import { getCredentials } from '../services/mailbox.js';
import { runTask } from '../services/tasks.js';

export const mailDraftsRouter = Router();

/** Put approved drafts into the user's own Drafts folder; the user presses Send in their mail app. */
mailDraftsRouter.post('/save', ah(async (req, res) => {
  const { draft_ids } = z.object({ draft_ids: z.array(z.number().int()).min(1).max(50) }).parse(req.body);
  const creds = getCredentials();
  if (!creds) throw new AppError(400, 'NO_MAILBOX', 'Connect your mailbox first (Settings → Mailbox)');
  const id = runTask('mailbox_drafts', `Saving ${draft_ids.length} draft${draft_ids.length === 1 ? '' : 's'} to ${creds.email}`, (h) => saveDraftsToMailbox(draft_ids, h), { total: draft_ids.length });
  res.status(202).json({ task_id: id });
}));

/** Look in the Sent folder now instead of waiting for the 5-minute poll. */
mailDraftsRouter.post('/check-sent', ah(async (_req, res) => { res.json({ marked_sent: await detectManualSends() }); }));
