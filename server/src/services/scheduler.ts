// Pure send-window / daily-cap logic (unit tested). The send worker wires these to the DB.
export interface SendSettings {
  timezone: string; send_days: number[]; send_start_hour: number; send_end_hour: number;
  daily_cap: number; min_delay_sec: number; max_delay_sec: number;
}
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function localParts(d: Date, tz: string): { weekday: number; hour: number; dayKey: string } {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' });
  const parts: Record<string, string> = {};
  for (const p of f.formatToParts(d)) parts[p.type] = p.value;
  return { weekday: WD[parts.weekday ?? 'Sun'] ?? 0, hour: Number(parts.hour) % 24, dayKey: `${parts.year}-${parts.month}-${parts.day}` };
}

export function isValidTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

export function inSendWindow(now: Date, s: SendSettings): boolean {
  const p = localParts(now, s.timezone);
  return s.send_days.includes(p.weekday) && p.hour >= s.send_start_hour && p.hour < s.send_end_hour;
}

export function sentTodayCount(sentAt: string[], now: Date, tz: string): number {
  const today = localParts(now, tz).dayKey;
  return sentAt.filter((t) => localParts(new Date(t), tz).dayKey === today).length;
}

export function effectiveCap(s: SendSettings, hardMax: number): number {
  return Math.max(0, Math.min(s.daily_cap, hardMax));
}

export interface SendDecision { ok: boolean; reason?: 'outside_window' | 'daily_cap_reached' | 'cooldown' }
export function canSendNow(a: { now: Date; settings: SendSettings; sentTimestamps: string[]; hardMaxCap: number; nextAllowedAt?: number }): SendDecision {
  if (!inSendWindow(a.now, a.settings)) return { ok: false, reason: 'outside_window' };
  if (sentTodayCount(a.sentTimestamps, a.now, a.settings.timezone) >= effectiveCap(a.settings, a.hardMaxCap)) return { ok: false, reason: 'daily_cap_reached' };
  if (a.nextAllowedAt && a.now.getTime() < a.nextAllowedAt) return { ok: false, reason: 'cooldown' };
  return { ok: true };
}

/** Earliest time (15-min granularity) at or after `now` that falls in the window. */
export function nextWindowStart(now: Date, s: SendSettings): Date {
  if (inSendWindow(now, s)) return now;
  const step = 15 * 60_000;
  const base = Math.ceil(now.getTime() / step) * step;
  for (let i = 0; i < 8 * 24 * 4; i++) {
    const t = new Date(base + i * step);
    if (inSendWindow(t, s)) return t;
  }
  return now;
}

export function randomDelayMs(s: SendSettings, rnd: () => number = Math.random): number {
  const lo = Math.min(s.min_delay_sec, s.max_delay_sec), hi = Math.max(s.min_delay_sec, s.max_delay_sec);
  return Math.round((lo + rnd() * (hi - lo)) * 1000);
}

export function tzOffsetMinutes(tz: string, at = new Date()): number {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(at)) p[x.type] = x.value;
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}
