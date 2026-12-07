import fs from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import { USER_ID, db, run } from '../db/index.js';
import { env } from '../env.js';
import { AppError, ah } from '../lib/errors.js';
import { llmStatus, parserInfo } from '../services/llm/index.js';
import { getCredentials, publicMailboxInfo, saveCredentials, testConnection } from '../services/mailbox.js';
import { getSendSettings, saveSendSettings, SendSettingsInput } from '../services/settings.js';
import { signalTick, isRefreshing } from '../jobs/signalRefresher.js';

export const settingsRouter = Router();
export const dataRouter = Router();
export const signalActionsRouter = Router();

settingsRouter.get('/send', ah(async (_req, res) => { res.json({ settings: getSendSettings(), max_daily_cap: env.MAX_DAILY_SEND_CAP }); }));
settingsRouter.put('/send', ah(async (req, res) => { res.json({ settings: saveSendSettings(SendSettingsInput.parse(req.body)) }); }));
settingsRouter.get('/mailbox', ah(async (_req, res) => { res.json(publicMailboxInfo()); }));
settingsRouter.put('/mailbox', ah(async (req, res) => {
  const b = z.object({ email: z.string().email(), app_password: z.string().min(8).max(64), smtp_host: z.string().default(env.SMTP_HOST), smtp_port: z.number().int().default(env.SMTP_PORT), imap_host: z.string().default(env.IMAP_HOST), imap_port: z.number().int().default(env.IMAP_PORT) }).parse(req.body);
  saveCredentials({ email: b.email.toLowerCase(), password: b.app_password, smtp_host: b.smtp_host, smtp_port: b.smtp_port, imap_host: b.imap_host, imap_port: b.imap_port });
  res.json(publicMailboxInfo()); // never returns the secret
}));
settingsRouter.post('/mailbox/test', ah(async (_req, res) => {
  const c = getCredentials();
  if (!c) throw new AppError(400, 'NO_MAILBOX', 'Save your mailbox first');
  res.json(await testConnection(c));
}));
settingsRouter.get('/system', ah(async (_req, res) => {
  res.json({ llm: await llmStatus(), parser: parserInfo(), github_token: !!env.GITHUB_TOKEN, hunter: !!env.HUNTER_API_KEY, email_verify_provider: env.EMAIL_VERIFY_PROVIDER, embeddings: env.ENABLE_EMBEDDINGS, jobs_enabled: env.ENABLE_JOBS, enc_key_set: !!env.TOKEN_ENC_KEY, followup_days: env.FOLLOWUP_DAYS, max_attempts: env.MAX_ATTEMPTS });
}));

signalActionsRouter.post('/refresh', ah(async (_req, res) => { res.status(202).json({ task_id: signalTick() }); }));
signalActionsRouter.get('/status', ah(async (_req, res) => { res.json({ running: isRefreshing() }); }));

/** "Delete all my data": removes everything personal (profile, people, drafts, outreach, credentials, uploads). Public company/job data stays. */
dataRouter.delete('/', ah(async (req, res) => {
  const { confirm } = z.object({ confirm: z.literal('DELETE') }).parse(req.body ?? {});
  void confirm;
  db.transaction(() => {
    for (const t of ['outreach_events', 'outreach', 'drafts', 'matches', 'templates', 'draft_usage', 'usage_counters', 'suppression_list', 'mail_credentials', 'send_settings', 'job_queue', 'people', 'profiles']) run(`DELETE FROM ${t}`);
  })();
  try { fs.rmSync(env.UPLOAD_DIR, { recursive: true, force: true }); fs.mkdirSync(env.UPLOAD_DIR, { recursive: true }); } catch { /* ignore */ }
  void USER_ID;
  res.json({ ok: true });
}));
