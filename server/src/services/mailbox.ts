/**
 * Reads mailbox read-only to detect replies and bounces.
 * Never sends replies automatically; the user answers manually.
 * (Saving drafts into the Drafts folder lives in mailDrafts.ts and is the only write: an IMAP APPEND.)
 * (IMAP is opened with readOnly: true and messages are fetched with BODY.PEEK, so nothing is marked read, moved or deleted.)
 */
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { USER_ID, all, nowIso, one, run } from '../db/index.js';
import type { OutreachRow, PersonRow } from '../db/types.js';
import { env } from '../env.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { makeTransport } from './mailer.js';
import { addEvent, transition } from './tracker.js';

export interface MailCreds { email: string; password: string; smtp_host: string; smtp_port: number; imap_host: string; imap_port: number }

export function saveCredentials(c: MailCreds, userId = USER_ID): void {
  run(
    `INSERT INTO mail_credentials(user_id, email, secret_enc, smtp_host, smtp_port, imap_host, imap_port, updated_at) VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET email=excluded.email, secret_enc=excluded.secret_enc, smtp_host=excluded.smtp_host, smtp_port=excluded.smtp_port, imap_host=excluded.imap_host, imap_port=excluded.imap_port, updated_at=excluded.updated_at`,
    userId, c.email, encrypt(c.password.replace(/\s+/g, '')), c.smtp_host, c.smtp_port, c.imap_host, c.imap_port, nowIso(),
  );
}

export function getCredentials(userId = USER_ID): MailCreds | null {
  const r = one<{ email: string; secret_enc: string; smtp_host: string; smtp_port: number; imap_host: string; imap_port: number }>('SELECT * FROM mail_credentials WHERE user_id = ?', userId);
  if (!r) return null;
  return { email: r.email, password: decrypt(r.secret_enc), smtp_host: r.smtp_host, smtp_port: r.smtp_port, imap_host: r.imap_host, imap_port: r.imap_port };
}

export function publicMailboxInfo(userId = USER_ID) {
  const r = one<{ email: string; smtp_host: string; smtp_port: number; imap_host: string; imap_port: number; updated_at: string }>('SELECT email, smtp_host, smtp_port, imap_host, imap_port, updated_at FROM mail_credentials WHERE user_id = ?', userId);
  return r ? { configured: true, ...r } : { configured: false, email: '', smtp_host: env.SMTP_HOST, smtp_port: env.SMTP_PORT, imap_host: env.IMAP_HOST, imap_port: env.IMAP_PORT };
}

function imapClient(c: MailCreds): ImapFlow {
  return new ImapFlow({ host: c.imap_host, port: c.imap_port, secure: c.imap_port === 993, auth: { user: c.email, pass: c.password }, logger: false });
}

export async function testConnection(c: MailCreds): Promise<{ smtp: { ok: boolean; error?: string }; imap: { ok: boolean; error?: string } }> {
  const out = { smtp: { ok: false } as { ok: boolean; error?: string }, imap: { ok: false } as { ok: boolean; error?: string } };
  try { await makeTransport(c).verify(); out.smtp.ok = true; } catch (e) { out.smtp.error = (e as Error).message; }
  const client = imapClient(c);
  try { await client.connect(); out.imap.ok = true; await client.logout(); } catch (e) { out.imap.error = (e as Error).message; }
  return out;
}

const norm = (id: string): string => id.replace(/[<>\s]/g, '').toLowerCase();
const BOUNCE_FROM = /mailer-daemon|postmaster/i;
const BOUNCE_SUBJECT = /undeliverable|delivery status notification|delivery has failed|failure notice|returned mail|mail delivery (failed|subsystem)|couldn.?t be delivered/i;

export interface PollResult { checked: number; replies: number; bounces: number }

export async function pollReplies(userId = USER_ID): Promise<PollResult> {
  const result: PollResult = { checked: 0, replies: 0, bounces: 0 };
  const creds = getCredentials(userId);
  if (!creds) return result;
  const waiting = all<OutreachRow & { email: string | null }>(
    `SELECT o.*, p.email FROM outreach o JOIN people p ON p.id = o.person_id WHERE o.user_id = ? AND o.status = 'sent' AND o.message_id IS NOT NULL AND o.sent_at IS NOT NULL`, userId,
  );
  if (!waiting.length) return result;
  const since = new Date(Math.min(...waiting.map((w) => new Date(w.sent_at!).getTime())) - 3600_000);
  const byMsgId = new Map(waiting.map((w) => [norm(w.message_id!), w]));
  const handled = new Set<number>();

  const client = imapClient(creds);
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX', { readOnly: true });
    try {
      const uids = await client.search({ since }, { uid: true });
      if (!uids || !uids.length) return result;
      for await (const msg of client.fetch(uids.slice(-300).join(','), { uid: true, envelope: true, headers: ['in-reply-to', 'references', 'from', 'subject'] }, { uid: true })) {
        result.checked++;
        const parsed = await simpleParser(msg.headers as Buffer);
        const from = (msg.envelope?.from?.[0]?.address ?? '').toLowerCase();
        if (from === creds.email.toLowerCase()) continue;
        const subject = String(parsed.headers.get('subject') ?? msg.envelope?.subject ?? '');
        const refs = [String(parsed.headers.get('in-reply-to') ?? ''), String(parsed.headers.get('references') ?? '')].join(' ').split(/\s+/).map(norm).filter(Boolean);
        const date = msg.envelope?.date ? new Date(msg.envelope.date).getTime() : Date.now();

        // delivery failure notifications
        if (BOUNCE_FROM.test(from) || BOUNCE_SUBJECT.test(subject)) {
          const full = await client.fetchOne(String(msg.uid), { source: true }, { uid: true });
          const text = full && full.source ? (await simpleParser(full.source)).text ?? '' : '';
          const raw = (full && full.source ? full.source.toString('utf8') : '').toLowerCase();
          const hit = waiting.find((w) => !handled.has(w.id) && ((w.message_id && raw.includes(norm(w.message_id))) || (w.email && (text + raw).toLowerCase().includes(w.email.toLowerCase()))));
          if (hit) {
            handled.add(hit.id);
            markBounced(hit, userId);
            result.bounces++;
          }
          continue;
        }
        // replies: header match first, then sender fallback
        let hit = refs.map((r) => byMsgId.get(r)).find((w) => w && !handled.has(w.id));
        if (!hit) hit = waiting.find((w) => !handled.has(w.id) && w.email && w.email.toLowerCase() === from && date > new Date(w.sent_at!).getTime());
        if (hit) {
          handled.add(hit.id);
          try { transition(hit.id, 'replied', { via: refs.length ? 'in_reply_to' : 'sender_match' }); result.replies++; } catch (e) { logger.warn({ id: hit.id, err: (e as Error).message }, 'reply transition skipped'); }
        }
      }
    } finally {
      lock.release();
    }
  } catch (e) {
    throw new AppError(502, 'IMAP_ERROR', `IMAP check failed: ${(e as Error).message}`);
  } finally {
    try { await client.logout(); } catch { /* ignore */ }
  }
  return result;
}

function markBounced(o: OutreachRow, userId: number): void {
  const person = one<PersonRow>('SELECT * FROM people WHERE id = ?', o.person_id);
  try { transition(o.id, 'bounced', { reason: 'delivery failure notification' }); } catch { return; }
  if (person?.email) {
    run("UPDATE people SET email_status = 'invalid', updated_at = ? WHERE id = ?", nowIso(), person.id);
    run('INSERT OR IGNORE INTO suppression_list(user_id, email, reason, created_at) VALUES (?,?,?,?)', userId, person.email.toLowerCase(), 'bounce', nowIso());
  }
  addEvent(o.id, 'note', { text: 'Address marked invalid and suppressed after bounce' });
}
