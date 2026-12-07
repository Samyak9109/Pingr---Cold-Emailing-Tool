import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import type { MailCreds } from './mailbox.js';

export const OPT_OUT_LINE = "If you'd rather not hear from me, just reply \"no thanks\" and I won't write again.";

export function resumePath(filename: string | null): string | null {
  if (!filename) return null;
  const p = path.resolve(env.UPLOAD_DIR, path.basename(filename));
  if (!p.startsWith(env.UPLOAD_DIR + path.sep) || !fs.existsSync(p)) return null;
  return p;
}

export function makeTransport(c: MailCreds) {
  return nodemailer.createTransport({ host: c.smtp_host, port: c.smtp_port, secure: c.smtp_port === 465, auth: { user: c.email, pass: c.password }, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });
}

export interface OutgoingMail { creds: MailCreds; fromName: string; to: string; subject: string; body: string; resumeFile?: string | null }

/** Plain text only. Returns the Message-ID we generated so replies can be matched later. */
export async function sendMail(m: OutgoingMail): Promise<{ messageId: string }> {
  const messageId = `<${crypto.randomUUID()}@${m.creds.email.split('@')[1] ?? 'pingr.local'}>`;
  const file = resumePath(m.resumeFile ?? null);
  try {
    await makeTransport(m.creds).sendMail({
      from: m.fromName ? { name: m.fromName, address: m.creds.email } : m.creds.email,
      to: m.to, subject: m.subject, text: `${m.body.trim()}\n\n--\n${OPT_OUT_LINE}\n`, messageId,
      attachments: file ? [{ filename: path.basename(file).replace(/^\d+-/, ''), path: file }] : [],
    });
  } catch (e) {
    throw new AppError(502, 'SMTP_ERROR', `SMTP send failed: ${(e as Error).message}`);
  }
  return { messageId };
}
