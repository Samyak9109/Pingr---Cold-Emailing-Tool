import { USER_ID, db, nowIso, one, run } from '../db/index.js';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';

export interface QuotaInput { monthUsed: number; weekUsed: number; requested: number; monthLimit: number; weekLimit: number }
export interface QuotaDecision { ok: boolean; reason?: 'month' | 'week'; allowed: number; monthRemaining: number; weekRemaining: number }

export function evaluateQuota(q: QuotaInput): QuotaDecision {
  const monthRemaining = Math.max(0, q.monthLimit - q.monthUsed);
  const weekRemaining = Math.max(0, q.weekLimit - q.weekUsed);
  const allowed = Math.min(monthRemaining, weekRemaining, q.requested);
  if (q.requested > monthRemaining) return { ok: false, reason: 'month', allowed, monthRemaining, weekRemaining };
  if (q.requested > weekRemaining) return { ok: false, reason: 'week', allowed, monthRemaining, weekRemaining };
  return { ok: true, allowed, monthRemaining, weekRemaining };
}

export const periodStart = (d = new Date()): string => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;

export function getUsage(userId = USER_ID) {
  const month = one<{ drafts_used: number }>('SELECT drafts_used FROM usage_counters WHERE user_id = ? AND period_start = ?', userId, periodStart())?.drafts_used ?? 0;
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const week = one<{ n: number }>('SELECT COUNT(*) AS n FROM draft_usage WHERE user_id = ? AND created_at >= ?', userId, since)?.n ?? 0;
  return {
    month: { used: month, limit: env.DRAFTS_PER_MONTH, remaining: Math.max(0, env.DRAFTS_PER_MONTH - month) },
    week: { used: week, limit: env.DRAFTS_PER_7_DAYS, remaining: Math.max(0, env.DRAFTS_PER_7_DAYS - week) },
  };
}

export function checkQuota(n: number, userId = USER_ID): QuotaDecision {
  const u = getUsage(userId);
  return evaluateQuota({ monthUsed: u.month.used, weekUsed: u.week.used, requested: n, monthLimit: u.month.limit, weekLimit: u.week.limit });
}

/** Enforced server-side. Regenerations call this too. */
export function consumeQuota(n = 1, userId = USER_ID): void {
  const d = checkQuota(n, userId);
  if (!d.ok) {
    throw new AppError(429, 'QUOTA_EXCEEDED', d.reason === 'month' ? 'Monthly draft limit reached' : 'Weekly draft limit reached (rolling 7 days)', d);
  }
  db.transaction(() => {
    run('INSERT INTO usage_counters(user_id, period_start, drafts_used) VALUES (?,?,?) ON CONFLICT(user_id, period_start) DO UPDATE SET drafts_used = drafts_used + excluded.drafts_used', userId, periodStart(), n);
    for (let i = 0; i < n; i++) run('INSERT INTO draft_usage(user_id, created_at) VALUES (?,?)', userId, nowIso());
  })();
}

