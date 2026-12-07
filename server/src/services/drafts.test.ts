import { describe, expect, it } from 'vitest';
import { renderTemplate, sanitizeDraft, wordCount } from './drafts.js';
import { candidatePatterns } from './emailFinder.js';
import { isDisposable, isRoleAddress, syntaxOk } from './emailVerifier.js';
import { buildIcs } from './ics.js';

describe('draft helpers', () => {
  it('renders templates and drops unknown vars', () => expect(renderTemplate('Hi {{first_name}}, {{nope}}ok', { first_name: 'Asha' })).toBe('Hi Asha, ok'));
  it('strips html, markdown and unapproved URLs', () => {
    const out = sanitizeDraft('Hi <b>there</b> **bold** see https://evil.test/x and https://jobs.example.com/1', ['https://jobs.example.com/1']);
    expect(out).not.toContain('<b>'); expect(out).not.toContain('**'); expect(out).not.toContain('evil.test'); expect(out).toContain('https://jobs.example.com/1');
  });
  it('counts words', () => expect(wordCount(' a b  c ')).toBe(3));
});
describe('email helpers', () => {
  it('generates patterns', () => expect(candidatePatterns('Asha Rao', 'acme.com').slice(0, 3)).toEqual(['asha.rao@acme.com', 'asha@acme.com', 'asharao@acme.com']));
  it('folds accents', () => expect(candidatePatterns('José Álvarez', 'x.io')[0]).toBe('jose.alvarez@x.io'));
  it('validates syntax / role / disposable', () => {
    expect(syntaxOk('a@b.com')).toBe(true); expect(syntaxOk('a@@b.com')).toBe(false); expect(syntaxOk('nope')).toBe(false);
    expect(isRoleAddress('careers@x.com')).toBe(true); expect(isRoleAddress('asha@x.com')).toBe(false);
    expect(isDisposable('x@mailinator.com')).toBe(true);
  });
});
describe('ics', () => {
  it('builds a valid event', () => {
    const s = buildIcs({ id: 5, start: new Date('2026-12-10T10:00:00Z'), summary: 'Call, with Asha', description: 'a;b' });
    expect(s).toContain('DTSTART:20261210T100000Z'); expect(s).toContain('SUMMARY:Call\\, with Asha'); expect(s.startsWith('BEGIN:VCALENDAR')).toBe(true);
  });
});
