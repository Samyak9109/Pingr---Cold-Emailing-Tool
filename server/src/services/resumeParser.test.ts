import { describe, expect, it } from 'vitest';
import { detectFileKind, groundExtraction, parseResumeText, sanitizeFilename } from './resumeParser.js';

describe('magic-byte check', () => {
  it('accepts a real pdf', () => expect(detectFileKind(Buffer.from('%PDF-1.7 ...'), 'cv.pdf')).toBe('pdf'));
  it('accepts a docx zip header', () => expect(detectFileKind(Buffer.from([0x50, 0x4b, 3, 4, 0]), 'cv.docx')).toBe('docx'));
  it('rejects pdf bytes with docx extension', () => expect(detectFileKind(Buffer.from('%PDF-1.7'), 'cv.docx')).toBeNull());
  it('rejects exe renamed to pdf', () => expect(detectFileKind(Buffer.from('MZ\x90\x00'), 'cv.pdf')).toBeNull());
  it('rejects binary txt', () => expect(detectFileKind(Buffer.from([65, 0, 66]), 'a.txt')).toBeNull());
  it('accepts plain text', () => expect(detectFileKind(Buffer.from('hello world'), 'a.txt')).toBe('txt'));
  it('sanitizes filenames', () => expect(sanitizeFilename('../../etc/pass wd.pdf')).toBe('pass_wd.pdf'));
});
describe('parseResumeText', () => {
  it('rejects tiny text', async () => { await expect(parseResumeText('hi')).rejects.toThrow(/enough text/); });
  it('falls back without LLM and finds skills', async () => {
    const r = await parseResumeText('Jane Doe\nSoftware engineer with Python, React and Docker experience across several startups in India.');
    expect(r.llm_used).toBe(false);
    expect(r.extracted.skills).toEqual(expect.arrayContaining(['python', 'react', 'docker']));
  });
});

describe('anti-hallucination grounding', () => {
  const text = 'Asha Rao. Worked at Razorpay on Python and React. B.Tech, IIT Bombay. Built Pingr, a job tool.';
  const base = { name: 'Asha Rao', summary: 'Engineer at Razorpay', skills: ['python', 'React', 'Kubernetes'], experience: [{ company: 'Razorpay', role: 'SDE', duration: '' }, { company: 'Google', role: 'SWE', duration: '' }], education: [{ school: 'IIT Bombay', degree: '', year: '' }, { school: 'MIT', degree: '', year: '' }], projects: [{ name: 'Pingr', stack: ['python', 'rust'], summary: '' }, { name: 'Fake App', stack: [], summary: '' }], links: { github: 'github.com/made-up', linkedin: '', portfolio: '' } };
  it('drops anything not in the resume text', () => {
    const { extracted, removed } = groundExtraction(base, text);
    expect(extracted.skills).toEqual(['python', 'React']);
    expect(extracted.experience.map((e) => e.company)).toEqual(['Razorpay']);
    expect(extracted.education.map((e) => e.school)).toEqual(['IIT Bombay']);
    expect(extracted.projects.map((p) => p.name)).toEqual(['Pingr']);
    expect(extracted.projects[0]!.stack).toEqual(['python']);
    expect(extracted.links.github).toBe('');
    expect(removed).toBeGreaterThanOrEqual(4);
  });
});
