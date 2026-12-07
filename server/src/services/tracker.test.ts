import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { OUTREACH_STATUSES } from '../shared/status.js';
import { TRANSITIONS, canTransition } from './tracker.js';

describe('status transitions', () => {
  it('allows the happy path', () => {
    const path = ['drafted', 'approved', 'scheduled', 'sent', 'replied', 'call_booked', 'call_done', 'thanked', 'closed'] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i]!, path[i + 1]!)).toBe(true);
  });
  it('rejects skipping stages', () => {
    expect(canTransition('drafted', 'sent')).toBe(false);
    expect(canTransition('sent', 'thanked')).toBe(false);
    expect(canTransition('approved', 'replied')).toBe(false);
  });
  it('treats closed as terminal and rejects no-op moves', () => {
    expect(TRANSITIONS.closed).toEqual([]);
    expect(canTransition('sent', 'sent')).toBe(false);
  });
  it('allows follow-ups (sent -> scheduled) and bounces', () => {
    expect(canTransition('sent', 'scheduled')).toBe(true);
    expect(canTransition('sent', 'bounced')).toBe(true);
  });
  it('has a rule for every status', () => { for (const s of OUTREACH_STATUSES) expect(TRANSITIONS[s]).toBeDefined(); });
  it('client and server status enums stay identical', () => {
    const client = fs.readFileSync(path.resolve(__dirname, '../../../client/src/types/status.ts'), 'utf8');
    for (const s of OUTREACH_STATUSES) expect(client).toContain(`'${s}'`);
  });
});
