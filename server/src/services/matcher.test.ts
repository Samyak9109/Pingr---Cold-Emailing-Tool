import { describe, expect, it } from 'vitest';
import { MATCH_CONFIG, normCollege, scorePerson, type MatchPerson, type MatchProfile } from './matcher.js';

const profile: MatchProfile = { college: 'Indian Institute of Technology Bombay', hometown: 'Pune', current_city: 'Bangalore', target_roles: ['AI Engineer', 'Full-Stack'], skills: ['python', 'react', 'llm', 'rag'], past_companies: ['Razorpay'], orgs_clubs: [], hobbies: ['chess'] };
const base: MatchPerson = { id: 1, company_name: 'Acme AI', company_stage: 'Series A', github_org: null, role_title: 'Engineering Manager', role_category: 'eng_manager', location: 'Bengaluru, India', college: 'IIT Bombay', past_companies: [], skills: ['python', 'llm'], github_username: null, bio: 'loves chess', };

describe('matcher', () => {
  it('normalises college names', () => expect(normCollege('Indian Institute of Technology Bombay')).toBe(normCollege('IIT Bombay')));
  it('scores college + city + skills + hobby and picks a connection tag', () => {
    const r = scorePerson(profile, base, []);
    const types = r.reasons.map((x) => x.type);
    expect(types).toEqual(expect.arrayContaining(['college', 'city', 'skills', 'hobby', 'role']));
    expect(r.top_type).toBe('college');
    expect(r.top_reason).toMatch(/studied at/);
  });
  it('applies stage multiplier', () => {
    const a = scorePerson(profile, { ...base, company_stage: 'Seed' }, []);
    const b = scorePerson(profile, { ...base, company_stage: 'Series D' }, []);
    expect(a.score).toBeGreaterThan(b.score);
    expect(MATCH_CONFIG.stageMultiplier('Seed')).toBe(1.3);
  });
  it('adds hiring signal only for target roles', () => {
    expect(scorePerson(profile, base, [{ title: 'ML Engineer', role_category: 'ai_ml' }]).reasons.some((r) => r.type === 'hiring')).toBe(true);
    expect(scorePerson(profile, base, [{ title: 'iOS Engineer', role_category: 'mobile' }]).reasons.some((r) => r.type === 'hiring')).toBe(false);
  });
  it('detects "you worked there" past-company overlap', () => {
    const r = scorePerson(profile, { ...base, company_name: 'Razorpay', college: null }, []);
    expect(r.reasons.find((x) => x.type === 'past_company')?.weight).toBe(MATCH_CONFIG.pastCompany);
  });
  it('re-ranks when the profile changes', () => {
    const noCollege = { ...profile, college: 'NIT Trichy' };
    expect(scorePerson(profile, base, []).score).toBeGreaterThan(scorePerson(noCollege, base, []).score);
  });
});
