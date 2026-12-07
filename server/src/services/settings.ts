import { z } from 'zod';
import { USER_ID, one, run } from '../db/index.js';
import type { SendSettingsRow } from '../db/types.js';
import { env } from '../env.js';
import { safeJson } from '../lib/json.js';
import { isValidTimezone, type SendSettings } from './scheduler.js';

export function getSendSettings(userId = USER_ID): SendSettings {
  let r = one<SendSettingsRow>('SELECT * FROM send_settings WHERE user_id = ?', userId);
  if (!r) {
    run('INSERT INTO send_settings(user_id, timezone, send_days, send_start_hour, send_end_hour, daily_cap, min_delay_sec, max_delay_sec) VALUES (?,?,?,?,?,?,?,?)', userId, 'Asia/Kolkata', '[1,2,3,4,5]', 9, 18, env.DEFAULT_DAILY_SEND_CAP, 90, 240);
    r = one<SendSettingsRow>('SELECT * FROM send_settings WHERE user_id = ?', userId)!;
  }
  return { timezone: r.timezone, send_days: safeJson<number[]>(r.send_days, [1, 2, 3, 4, 5]), send_start_hour: r.send_start_hour, send_end_hour: r.send_end_hour, daily_cap: r.daily_cap, min_delay_sec: r.min_delay_sec, max_delay_sec: r.max_delay_sec };
}

export const SendSettingsInput = z.object({
  timezone: z.string().refine(isValidTimezone, 'Unknown timezone'),
  send_days: z.array(z.number().int().min(0).max(6)).min(1),
  send_start_hour: z.number().int().min(0).max(23),
  send_end_hour: z.number().int().min(1).max(24),
  daily_cap: z.number().int().min(1).max(env.MAX_DAILY_SEND_CAP),
  min_delay_sec: z.number().int().min(30).max(3600),
  max_delay_sec: z.number().int().min(30).max(7200),
}).refine((s) => s.send_start_hour < s.send_end_hour, { message: 'Start hour must be before end hour', path: ['send_end_hour'] })
  .refine((s) => s.min_delay_sec <= s.max_delay_sec, { message: 'Min delay must be <= max delay', path: ['max_delay_sec'] });

export function saveSendSettings(input: z.infer<typeof SendSettingsInput>, userId = USER_ID): SendSettings {
  getSendSettings(userId);
  run('UPDATE send_settings SET timezone=?, send_days=?, send_start_hour=?, send_end_hour=?, daily_cap=?, min_delay_sec=?, max_delay_sec=? WHERE user_id=?', input.timezone, JSON.stringify([...new Set(input.send_days)].sort()), input.send_start_hour, input.send_end_hour, input.daily_cap, input.min_delay_sec, input.max_delay_sec, userId);
  return getSendSettings(userId);
}
