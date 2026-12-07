import { describe, expect, it } from 'vitest';
import { detectAts, extractEmails, extractHtmlJobs, parseHnComment } from './signals/index.js';
import { extractTeamHeuristic } from './people/teampages.js';
import { normalizeCsvRows } from './people/csv.js';

describe('ATS detection', () => {
  it('detects greenhouse / lever / ashby', () => {
    expect(detectAts('https://boards.greenhouse.io/postman')).toEqual({ ats_type: 'greenhouse', ats_token: 'postman' });
    expect(detectAts('https://jobs.lever.co/cred/abc')).toEqual({ ats_type: 'lever', ats_token: 'cred' });
    expect(detectAts('https://jobs.ashbyhq.com/sarvam')).toEqual({ ats_type: 'ashby', ats_token: 'sarvam' });
    expect(detectAts('https://example.com/careers').ats_type).toBeNull();
  });
});
describe('HTML fallback', () => {
  const html = `<html><body><nav><a href="/careers">Careers</a></nav><h1>Careers at Acme</h1><p>We are hiring!</p>
    <ul><li><a href="/jobs/1">Senior Backend Engineer</a></li><li><a href="/jobs/2">Account Executive</a></li><li><a href="/jobs/3">GenAI Engineer</a></li></ul></body></html>`;
  it('extracts only real tech job titles', () => {
    const jobs = extractHtmlJobs(html, 'https://acme.com/careers');
    expect(jobs.map((j) => j.title).sort()).toEqual(['GenAI Engineer', 'Senior Backend Engineer']);
    expect(jobs[0]!.url).toMatch(/^https:\/\/acme\.com\/jobs\//);
  });
  it('never infers hiring from the word "careers" alone', () => expect(extractHtmlJobs('<html><body><h1>Careers</h1><p>Jobs! We are hiring</p><a href="/c">Careers</a></body></html>', 'https://a.com')).toEqual([]));
});
describe('HN parser', () => {
  it('parses a Who-is-hiring comment', () => {
    const r = parseHnComment('Acme AI | Senior ML Engineer | Bengaluru, India | Remote OK<p>We build things');
    expect(r).toMatchObject({ company: 'Acme AI', title: 'Senior ML Engineer' });
    expect(r?.location).toMatch(/Bengaluru/);
  });
  it('skips non-tech or non-India/remote', () => {
    expect(parseHnComment('Foo | Account Executive | Bengaluru')).toBeNull();
    expect(parseHnComment('Foo | Backend Engineer | Berlin onsite only')).toBeNull();
  });
});
describe('team page heuristic', () => {
  it('finds name + title pairs', () => {
    const html = `<ul><li class="member"><h3>Asha Rao</h3><span>Co-founder &amp; CTO</span></li><li class="member"><h3>Ravi Kumar</h3><span>Senior Engineer</span></li><li>Contact us</li></ul>`;
    expect(extractTeamHeuristic(html)).toEqual([{ name: 'Asha Rao', title: 'Co-founder & CTO' }, { name: 'Ravi Kumar', title: 'Senior Engineer' }]);
  });
});
describe('CSV normaliser', () => {
  it('handles LinkedIn Connections export with preamble', () => {
    const csv = `Notes:\n"When exporting..."\n\nFirst Name,Last Name,URL,Email Address,Company,Position,Connected On\nAsha,Rao,https://linkedin.com/in/asha,asha@acme.com,Acme,Engineering Manager,01 Jan 2025\n`;
    expect(normalizeCsvRows(csv)[0]).toMatchObject({ full_name: 'Asha Rao', company: 'Acme', role_title: 'Engineering Manager', email: 'asha@acme.com' });
  });
  it('handles our own columns', () => expect(normalizeCsvRows('full_name,company,skills\nAsha Rao,Acme,"python;react"\n')[0]).toMatchObject({ full_name: 'Asha Rao', company: 'Acme' }));
});

describe('hiring contacts', () => {
  it('only returns emails literally present in the posting', () => {
    const c = extractEmails('Apply: send CV to jobs@acme.com or noreply@acme.com. Logo: a@b.png');
    expect(c.map((x) => x.email)).toEqual(['jobs@acme.com']);
    expect(c[0]!.context).toContain('jobs@acme.com');
    expect(extractEmails('No contact here, just apply on our site')).toEqual([]);
  });
  it('HN comments carry their contact emails', () => {
    expect(parseHnComment('Acme | Backend Engineer | Remote India<p>Email hiring@acme.dev')!.contacts[0]!.email).toBe('hiring@acme.dev');
  });
});
