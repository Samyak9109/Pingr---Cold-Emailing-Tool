import dns from 'node:dns';
import fs from 'node:fs';
import { env } from '../env.js';
import { fetchJson } from '../lib/http.js';
import { seedPath } from '../lib/paths.js';

export type EmailStatus = 'unknown' | 'guessed' | 'verified' | 'risky' | 'invalid';
export interface VerifyResult { status: EmailStatus; reasons: string[] }

const ROLE_LOCALS = new Set(['info', 'hr', 'careers', 'jobs', 'hello', 'contact', 'support', 'admin', 'sales', 'team', 'press', 'office', 'recruitment', 'talent', 'noreply', 'no-reply', 'help']);
let disposable: Set<string> | null = null;
const mxCache = new Map<string, { at: number; ok: boolean }>();

function disposableSet(): Set<string> {
  if (disposable) return disposable;
  try {
    disposable = new Set(fs.readFileSync(seedPath('disposable-domains.txt'), 'utf8').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean));
  } catch { disposable = new Set(); }
  return disposable;
}

export const syntaxOk = (e: string): boolean => /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e) && e.length <= 254 && !e.includes('..');
export const isRoleAddress = (e: string): boolean => ROLE_LOCALS.has(e.split('@')[0]!.toLowerCase());
export const isDisposable = (e: string): boolean => disposableSet().has(e.split('@')[1]?.toLowerCase() ?? '');

async function hasMx(domain: string): Promise<boolean> {
  const c = mxCache.get(domain);
  if (c && Date.now() - c.at < 3600_000) return c.ok;
  let ok = false;
  try {
    const mx = await Promise.race([
      dns.promises.resolveMx(domain),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('dns timeout')), 5000)),
    ]);
    ok = mx.length > 0;
  } catch { ok = false; }
  mxCache.set(domain, { at: Date.now(), ok });
  return ok;
}

/** Free local verification. `trusted` = the address came from a first-party source (CSV, GitHub profile, team page). */
export async function verifyEmail(email: string, opts: { trusted?: boolean } = {}): Promise<VerifyResult> {
  const e = email.trim().toLowerCase();
  const reasons: string[] = [];
  if (!syntaxOk(e)) return { status: 'invalid', reasons: ['bad syntax'] };
  if (isDisposable(e)) return { status: 'invalid', reasons: ['disposable domain'] };
  if (!(await hasMx(e.split('@')[1]!))) return { status: 'invalid', reasons: ['domain has no MX records'] };
  let status: EmailStatus = opts.trusted ? 'verified' : 'guessed';
  if (opts.trusted) reasons.push('published by the person or supplied by you');
  else reasons.push('syntax and MX look fine, but the mailbox itself is unconfirmed');
  if (isRoleAddress(e)) { status = 'risky'; reasons.push('role address (shared inbox)'); }

  // optional free-tier provider upgrade
  if (env.EMAIL_VERIFY_PROVIDER !== 'none' && env.EMAIL_VERIFY_API_KEY) {
    try {
      if (env.EMAIL_VERIFY_PROVIDER === 'zerobounce') {
        // https://www.zerobounce.net/docs/email-validation-api-quickstart/
        const j = await fetchJson<{ status?: string }>(`https://api.zerobounce.net/v2/validate?api_key=${encodeURIComponent(env.EMAIL_VERIFY_API_KEY)}&email=${encodeURIComponent(e)}`);
        if (j.status === 'valid') { status = isRoleAddress(e) ? 'risky' : 'verified'; reasons.push('ZeroBounce: valid'); }
        else if (j.status === 'invalid') return { status: 'invalid', reasons: [...reasons, 'ZeroBounce: invalid'] };
        else { status = 'risky'; reasons.push(`ZeroBounce: ${j.status ?? 'unknown'}`); }
      } else {
        // https://docs.abstractapi.com/email-validation
        const j = await fetchJson<{ deliverability?: string }>(`https://emailvalidation.abstractapi.com/v1/?api_key=${encodeURIComponent(env.EMAIL_VERIFY_API_KEY)}&email=${encodeURIComponent(e)}`);
        if (j.deliverability === 'DELIVERABLE') { status = isRoleAddress(e) ? 'risky' : 'verified'; reasons.push('Abstract: deliverable'); }
        else if (j.deliverability === 'UNDELIVERABLE') return { status: 'invalid', reasons: [...reasons, 'Abstract: undeliverable'] };
        else { status = 'risky'; reasons.push(`Abstract: ${j.deliverability ?? 'unknown'}`); }
      }
    } catch (err) { reasons.push(`provider check failed: ${(err as Error).message}`); }
  }
  return { status, reasons };
}
