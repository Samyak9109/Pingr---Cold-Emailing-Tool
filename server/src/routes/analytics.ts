import { Router } from 'express';
import { z } from 'zod';
import { USER_ID, all, one } from '../db/index.js';
import { ah } from '../lib/errors.js';
import { tzOffsetMinutes } from '../services/scheduler.js';
import { getSendSettings } from '../services/settings.js';

export const analyticsRouter = Router();

function range(q: unknown) {
  const p = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(q);
  const to = p.to ?? new Date().toISOString().slice(0, 10);
  const from = p.from ?? new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);
  const off = tzOffsetMinutes(getSendSettings().timezone);
  return { from: `${from}T00:00:00.000Z`, to: `${to}T23:59:59.999Z`, mod: `${off >= 0 ? '+' : ''}${off} minutes`, fromDay: from, toDay: to };
}
const BOOKED = "EXISTS (SELECT 1 FROM outreach_events x WHERE x.outreach_id = o.id AND x.type = 'call_booked')";
const DONE = "EXISTS (SELECT 1 FROM outreach_events x WHERE x.outreach_id = o.id AND x.type = 'call_done')";
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

analyticsRouter.get('/summary', ah(async (req, res) => {
  const r = range(req.query);
  const sends = one<{ n: number }>(`SELECT COUNT(*) AS n FROM outreach_events e JOIN outreach o ON o.id = e.outreach_id WHERE o.user_id = ? AND e.type = 'sent' AND e.created_at BETWEEN ? AND ?`, USER_ID, r.from, r.to)?.n ?? 0;
  const c = one<{ prospects: number; replied: number; booked: number; done: number; bounced: number; avg_hours: number | null }>(
    `SELECT COUNT(*) AS prospects, COALESCE(SUM(CASE WHEN o.replied_at IS NOT NULL THEN 1 ELSE 0 END),0) AS replied,
     COALESCE(SUM(CASE WHEN ${BOOKED} THEN 1 ELSE 0 END),0) AS booked, COALESCE(SUM(CASE WHEN ${DONE} THEN 1 ELSE 0 END),0) AS done,
     COALESCE(SUM(CASE WHEN o.status = 'bounced' THEN 1 ELSE 0 END),0) AS bounced,
     AVG(CASE WHEN o.replied_at IS NOT NULL THEN (julianday(o.replied_at) - julianday(o.sent_at)) * 24 END) AS avg_hours
     FROM outreach o WHERE o.user_id = ? AND o.sent_at BETWEEN ? AND ?`, USER_ID, r.from, r.to)!;
  res.json({ sent: sends, prospects: c.prospects, replies: c.replied, reply_rate: pct(c.replied, c.prospects), call_booked_rate: pct(c.booked, c.prospects), calls_done: c.done, bounce_rate: pct(c.bounced, c.prospects), avg_hours_to_reply: c.avg_hours === null ? null : Math.round(c.avg_hours * 10) / 10 });
}));

analyticsRouter.get('/timeseries', ah(async (req, res) => {
  const r = range(req.query);
  const rows = all<{ day: string; type: string; n: number }>(
    `SELECT strftime('%Y-%m-%d', e.created_at, ?) AS day, e.type, COUNT(*) AS n FROM outreach_events e JOIN outreach o ON o.id = e.outreach_id
     WHERE o.user_id = ? AND e.type IN ('sent','replied') AND e.created_at BETWEEN ? AND ? GROUP BY day, e.type`, r.mod, USER_ID, r.from, r.to);
  const map = new Map<string, { date: string; sends: number; replies: number }>();
  for (let t = new Date(`${r.fromDay}T00:00:00Z`).getTime(); t <= new Date(`${r.toDay}T00:00:00Z`).getTime(); t += 86400_000) { const d = new Date(t).toISOString().slice(0, 10); map.set(d, { date: d, sends: 0, replies: 0 }); }
  for (const x of rows) { const e = map.get(x.day); if (e) { if (x.type === 'sent') e.sends = x.n; else e.replies = x.n; } }
  res.json({ items: [...map.values()] });
}));

analyticsRouter.get('/funnel', ah(async (req, res) => {
  const r = range(req.query);
  const c = one<{ sent: number; replied: number; booked: number; done: number }>(
    `SELECT COUNT(*) AS sent, COALESCE(SUM(CASE WHEN o.replied_at IS NOT NULL THEN 1 ELSE 0 END),0) AS replied, COALESCE(SUM(CASE WHEN ${BOOKED} THEN 1 ELSE 0 END),0) AS booked, COALESCE(SUM(CASE WHEN ${DONE} THEN 1 ELSE 0 END),0) AS done
     FROM outreach o WHERE o.user_id = ? AND o.sent_at BETWEEN ? AND ?`, USER_ID, r.from, r.to)!;
  res.json({ steps: [{ name: 'Sent', value: c.sent }, { name: 'Replied', value: c.replied }, { name: 'Call booked', value: c.booked }, { name: 'Call done', value: c.done }] });
}));

analyticsRouter.get('/breakdowns', ah(async (req, res) => {
  const r = range(req.query);
  const group = (expr: string) => all<{ k: string | null; sent: number; replied: number; calls: number }>(
    `SELECT ${expr} AS k, COUNT(*) AS sent, SUM(CASE WHEN o.replied_at IS NOT NULL THEN 1 ELSE 0 END) AS replied, SUM(CASE WHEN ${BOOKED} THEN 1 ELSE 0 END) AS calls
     FROM outreach o JOIN people p ON p.id = o.person_id JOIN companies c ON c.id = p.company_id LEFT JOIN templates t ON t.id = o.template_id
     WHERE o.user_id = ? AND o.sent_at BETWEEN ? AND ? GROUP BY k ORDER BY sent DESC`, ...(expr.includes('?') ? [r.mod] : []), USER_ID, r.from, r.to,
  ).map((x) => ({ key: x.k ?? 'unknown', sent: x.sent, replied: x.replied, calls: x.calls, reply_rate: pct(x.replied, x.sent) }));
  const connection = group('o.connection_type');
  const best = connection.filter((x) => x.key !== 'unknown' && x.sent >= 3).sort((a, b) => b.reply_rate - a.reply_rate)[0] ?? connection.filter((x) => x.key !== 'unknown').sort((a, b) => b.reply_rate - a.reply_rate)[0];
  res.json({
    connection_type: connection, company_stage: group('c.stage'), role_category: group('p.role_category'), template: group('t.name'),
    send_hour: group("strftime('%H', o.sent_at, ?)"), send_day: group("strftime('%w', o.sent_at, ?)"),
    insight: best ? { text: `Best-performing connection type: ${best.key.replace('_', ' ')} (${best.reply_rate}% reply rate)`, key: best.key, reply_rate: best.reply_rate } : null,
  });
}));
