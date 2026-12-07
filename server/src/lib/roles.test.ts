import { describe, expect, it } from 'vitest';
import { classifyJobTitle, classifyPersonRole } from './roles.js';

describe('classifyJobTitle', () => {
  it('categorises tech titles', () => {
    expect(classifyJobTitle('Senior Machine Learning Engineer')).toBe('ai_ml');
    expect(classifyJobTitle('GenAI Engineer')).toBe('ai_ml');
    expect(classifyJobTitle('Backend Engineer (Go)')).toBe('backend');
    expect(classifyJobTitle('Full Stack Developer')).toBe('fullstack');
    expect(classifyJobTitle('Data Engineer II')).toBe('data');
    expect(classifyJobTitle('SRE')).toBe('devops');
    expect(classifyJobTitle('Android Engineer')).toBe('mobile');
    expect(classifyJobTitle('Software Development Engineer')).toBe('other');
  });
  it('drops non-tech', () => {
    for (const t of ['Account Executive', 'Sales Engineer', 'Talent Acquisition Partner', 'Content Writer', 'Product Designer', 'Careers', 'Jobs']) expect(classifyJobTitle(t)).toBeNull();
  });
});
describe('classifyPersonRole', () => {
  it('classifies', () => {
    expect(classifyPersonRole('Co-founder & CTO')).toBe('founder_cto');
    expect(classifyPersonRole('Engineering Manager, Payments')).toBe('eng_manager');
    expect(classifyPersonRole('Senior Software Engineer')).toBe('engineer');
    expect(classifyPersonRole('Technical Recruiter')).toBe('recruiter');
    expect(classifyPersonRole('Office Manager')).toBe('other');
  });
});
