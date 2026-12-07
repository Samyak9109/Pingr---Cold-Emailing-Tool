// Mirrors server/src/shared/status.ts (a server test asserts the lists stay identical).
export const OUTREACH_STATUSES = [
  'sourced', 'drafted', 'approved', 'scheduled', 'sent', 'replied', 'call_booked', 'call_done', 'thanked', 'closed',
  'bounced', 'no_response', 'declined',
] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];
export const STATUS_LABEL: Record<OutreachStatus, string> = {
  sourced: 'Sourced', drafted: 'Drafted', approved: 'Approved', scheduled: 'Scheduled', sent: 'Sent', replied: 'Replied',
  call_booked: 'Call booked', call_done: 'Call done', thanked: 'Thanked', closed: 'Closed', bounced: 'Bounced', no_response: 'No response', declined: 'Declined',
};
