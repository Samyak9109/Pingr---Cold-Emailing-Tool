const fmt = (d: Date): string => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

export function buildIcs(a: { id: number; start: Date; minutes?: number; summary: string; description?: string }): string {
  const end = new Date(a.start.getTime() + (a.minutes ?? 30) * 60_000);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pingr//Outreach//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:pingr-outreach-${a.id}@pingr.local`, `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(a.start)}`, `DTEND:${fmt(end)}`,
    `SUMMARY:${esc(a.summary)}`, `DESCRIPTION:${esc(a.description ?? '')}`, 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n') + '\r\n';
}
