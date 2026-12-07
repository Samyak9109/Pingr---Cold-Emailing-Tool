// Single source of truth for pipeline statuses on the server.
// client/src/types/status.ts mirrors this file (a test asserts they stay identical).
export const OUTREACH_STATUSES = [
  'sourced', 'drafted', 'approved', 'scheduled', 'sent', 'replied', 'call_booked', 'call_done', 'thanked', 'closed',
  'bounced', 'no_response', 'declined',
] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];
export const TERMINAL_STATUSES: readonly OutreachStatus[] = ['closed', 'bounced', 'no_response', 'declined'];
export const EVENT_TYPES = [
  'drafted', 'approved', 'scheduled', 'sent', 'bounced', 'replied', 'followup_drafted', 'call_booked', 'call_done',
  'thanked', 'closed', 'note', 'no_response', 'declined', 'send_failed', 'draft_saved',
] as const;
