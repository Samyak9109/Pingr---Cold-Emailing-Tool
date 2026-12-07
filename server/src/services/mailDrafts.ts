/**
 * Save approved drafts into the user's own mailbox "Drafts" folder (IMAP APPEND) so they can open them in Gmail,
 * glance over and press Send themselves. Pingr sends nothing in this flow.
 *
 * It also (read-only) watches the "Sent" folder: when a message to that person with the same subject shows up,
 * the outreach is marked as sent and its Message-ID is stored so replies can be matched.
 * Only APPEND to Drafts is ever written; nothing is deleted, moved or flagged.
 */
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import path from 'node:path';
import { USER_ID, all, nowIso, one, run } from '../db/index.js';
import type { DraftRow, OutreachRow, PersonRow } from '../db/types.js';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { OPT_OUT_LINE, resumePath } from './mailer.js';
import { getCredentials, type MailCreds } from './mailbox.js';
import { getProfile } from './profile.js';
import type { TaskHandle } from './tasks.js';
import { addEvent, transition } from './tracker.js';

function client(c: MailCreds): ImapFlow {
  return new ImapFlow({ host: c.imap_host, port: c.imap_port, secure: c.imap_port === 993, auth: { user: c.email, pass: c.password }, logger: false });
}

async function findFolder(c: ImapFlow, use: '\\Drafts' | '\\Sent', fallbacks: string[]): Promise<string | null> {
  const list = await c.list();
  const hit = list.find((m) => m.specialUse === use);
  if (hit) return hit.path;
  for (const fb of fallbacks) if (list.some((m) => m.path === fb)) return fb;
  return null;
}

export interface SaveResult { saved: number; skipped: { draft_id: number; reason: string }[]; folder: string | null; mailbox: string }

export async function saveDraftsToMailbox(draftIds: number[], h: TaskHandle, userId = USER_ID): Promise<{ result: SaveResult; summary: string }> {
  const creds = getCredentials(userId);
  if (!creds) throw new AppError(400, 'NO_MAILBOX', 'Connect your mailbox first (Settings → Mailbox)');
  const profile = getProfile(userId);
  const skipped: SaveResult['skipped'] = [];
  let saved = 0;
  const imap = client(creds);
  let folder: string | null = null;
  try {
    h.progress(0, draftIds.length, 'Connecting to your mailbox');
    await imap.connect();
    folder = await findFolder(imap, '\\Drafts', ['[Gmail]/Drafts', 'Drafts', 'INBOX.Drafts']);
    if (!folder) throw new AppError(502, 'NO_DRAFTS_FOLDER', 'Could not find a Drafts folder in your mailbox');
    const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
    let i = 0;
    for (const id of draftIds) {
      const d = one<DraftRow>('SELECT * FROM drafts WHERE id = ? AND user_id = ?', id, userId);
      const p = d ? one<PersonRow>('SELECT * FROM people WHERE id = ?', d.person_id) : undefined;
      h.progress(i++, draftIds.length, `Saving draft for ${p?.full_name ?? 'contact'} (${i}/${draftIds.length})`);
      const skip = (reason: string) => { skipped.push({ draft_id: id, reason }); };
      if (!d || !p) { skip('draft not found'); continue; }
      if (d.status !== 'approved') { skip(`${p.full_name}: approve the draft first`); continue; }
      if (!p.email) { skip(`${p.full_name}: no email address yet`); continue; }
      if (p.email_status === 'invalid') { skip(`${p.full_name}: email is invalid`); continue; }
      if (p.do_not_contact) { skip(`${p.full_name}: marked do-not-contact`); continue; }
      if (one('SELECT 1 FROM suppression_list WHERE user_id = ? AND email = ?', userId, p.email.toLowerCase())) { skip(`${p.full_name}: address is suppressed`); continue; }
      if (d.outreach_id && one("SELECT 1 FROM outreach_events WHERE outreach_id = ? AND type = 'draft_saved' AND meta LIKE ?", d.outreach_id, `%"draft_id":${d.id}%`)) { skip(`${p.full_name}: already in your Drafts folder`); continue; }
      const file = d.attach_resume ? resumePath(profile?.resume_filename ?? null) : null;
      const info = await composer.sendMail({
        from: profile?.name ? { name: profile.name, address: creds.email } : creds.email,
        to: p.email, subject: d.subject, text: `${d.body.trim()}\n\n--\n${OPT_OUT_LINE}\n`,
        attachments: file ? [{ filename: path.basename(file).replace(/^\d+-/, ''), path: file }] : [],
      });
      await imap.append(folder, info.message as Buffer, ['\\Draft']);
      saved++;
      if (d.outreach_id) addEvent(d.outreach_id, 'draft_saved', { draft_id: d.id, folder, to: p.email, email_status: p.email_status });
    }
  } finally {
    try { await imap.logout(); } catch { /* ignore */ }
  }
  const warnings = skipped.length ? ` (${skipped.length} skipped: ${skipped[0]!.reason})` : '';
  return { result: { saved, skipped, folder, mailbox: creds.email }, summary: saved ? `${saved} draft${saved === 1 ? '' : 's'} saved to ${creds.email} Drafts${warnings}. Open Gmail to review and send` : `Nothing saved${warnings}` };
}

const normSubject = (s: string): string => s.replace(/^\s*((re|fwd?):\s*)+/i, '').trim().toLowerCase();

/** Read-only: finds emails the user sent manually from drafts we saved, and moves them to "sent". */
export async function detectManualSends(userId = USER_ID): Promise<number> {
  const creds = getCredentials(userId);
  if (!creds) return 0;
  const rows = all<OutreachRow & { email: string | null; subject: string; saved_at: string }>(
    `SELECT o.*, p.email, d.subject, (SELECT MAX(e.created_at) FROM outreach_events e WHERE e.outreach_id = o.id AND e.type = 'draft_saved') AS saved_at
     FROM outreach o JOIN people p ON p.id = o.person_id JOIN drafts d ON d.id = COALESCE(o.active_draft_id, o.draft_id)
     WHERE o.user_id = ? AND o.status IN ('approved','scheduled') AND p.email IS NOT NULL
       AND EXISTS (SELECT 1 FROM outreach_events e WHERE e.outreach_id = o.id AND e.type = 'draft_saved')`, userId);
  if (!rows.length) return 0;
  let found = 0;
  const imap = client(creds);
  try {
    await imap.connect();
    const folder = await findFolder(imap, '\\Sent', ['[Gmail]/Sent Mail', 'Sent', 'Sent Items', 'INBOX.Sent']);
    if (!folder) return 0;
    const lock = await imap.getMailboxLock(folder, { readOnly: true });
    try {
      for (const o of rows) {
        const savedAt = new Date(o.saved_at);
        const uids = await imap.search({ since: new Date(savedAt.getTime() - 86400_000), to: o.email! }, { uid: true });
        if (!uids || !uids.length) continue;
        for await (const msg of imap.fetch(uids.slice(-20).join(','), { uid: true, envelope: true, headers: ['message-id', 'subject'] }, { uid: true })) {
          const date = msg.envelope?.date ? new Date(msg.envelope.date).getTime() : 0;
          if (date < savedAt.getTime() - 60_000) continue;
          const parsed = await simpleParser(msg.headers as Buffer);
          const subject = String(parsed.headers.get('subject') ?? msg.envelope?.subject ?? '');
          if (normSubject(subject) !== normSubject(o.subject)) continue;
          const messageId = String(parsed.headers.get('message-id') ?? '');
          run('UPDATE outreach SET message_id = ?, attempt_no = attempt_no + 1, followup_due_at = ?, scheduled_for = NULL, updated_at = ? WHERE id = ?', messageId || null, new Date(date + env.FOLLOWUP_DAYS * 86400_000).toISOString(), nowIso(), o.id);
          transition(o.id, 'sent', { via: 'gmail_draft', sent_folder: folder });
          found++;
          break;
        }
      }
    } finally { lock.release(); }
  } catch (e) {
    logger.warn({ err: (e as Error).message }, 'manual send detection failed');
  } finally {
    try { await imap.logout(); } catch { /* ignore */ }
  }
  return found;
}
