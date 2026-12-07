import { describe, expect, it } from 'vitest';
import { canSendNow, inSendWindow, nextWindowStart, randomDelayMs, sentTodayCount, type SendSettings } from './scheduler.js';

const s: SendSettings = { timezone: 'Asia/Kolkata', send_days: [1, 2, 3, 4, 5], send_start_hour: 9, send_end_hour: 18, daily_cap: 3, min_delay_sec: 60, max_delay_sec: 120 };
// 2026-12-07 is a Monday. 10:00 IST = 04:30 UTC
const monday10 = new Date('2026-12-07T04:30:00Z');

describe('send window', () => {
  it('is open Monday 10:00 IST', () => expect(inSendWindow(monday10, s)).toBe(true));
  it('is closed before 9:00 IST', () => expect(inSendWindow(new Date('2026-12-07T03:00:00Z'), s)).toBe(false));
  it('is closed at 18:00 IST sharp', () => expect(inSendWindow(new Date('2026-12-07T12:30:00Z'), s)).toBe(false));
  it('is closed on Sunday', () => expect(inSendWindow(new Date('2026-12-06T05:00:00Z'), s)).toBe(false));
  it('finds the next window start', () => {
    const n = nextWindowStart(new Date('2026-12-05T05:00:00Z'), s); // Saturday
    expect(inSendWindow(n, s)).toBe(true);
    expect(n.getTime()).toBeGreaterThan(new Date('2026-12-07T00:00:00Z').getTime());
  });
});
describe('daily cap', () => {
  const sent = ['2026-12-07T04:00:00Z', '2026-12-07T04:10:00Z', '2026-12-06T10:00:00Z'];
  it('counts only today in the user timezone', () => expect(sentTodayCount(sent, monday10, s.timezone)).toBe(2));
  it('blocks when the cap is reached', () => {
    expect(canSendNow({ now: monday10, settings: s, sentTimestamps: [...sent, '2026-12-07T04:20:00Z'], hardMaxCap: 40 })).toEqual({ ok: false, reason: 'daily_cap_reached' });
    expect(canSendNow({ now: monday10, settings: s, sentTimestamps: sent, hardMaxCap: 40 }).ok).toBe(true);
  });
  it('enforces the hard max over a larger daily_cap', () => {
    const many = Array.from({ length: 40 }, () => '2026-12-07T04:00:00Z');
    expect(canSendNow({ now: monday10, settings: { ...s, daily_cap: 100 }, sentTimestamps: many, hardMaxCap: 40 }).ok).toBe(false);
  });
  it('respects the cooldown', () => expect(canSendNow({ now: monday10, settings: s, sentTimestamps: [], hardMaxCap: 40, nextAllowedAt: monday10.getTime() + 5000 }).reason).toBe('cooldown'));
  it('random delay stays within bounds', () => { for (const r of [0, 0.5, 1]) { const d = randomDelayMs(s, () => r); expect(d).toBeGreaterThanOrEqual(60_000); expect(d).toBeLessThanOrEqual(120_000); } });
});
