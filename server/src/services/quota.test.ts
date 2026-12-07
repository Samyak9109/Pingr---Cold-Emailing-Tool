import { describe, expect, it } from 'vitest';
import { evaluateQuota } from './quota.js';

describe('quota', () => {
  const lim = { monthLimit: 1000, weekLimit: 250 };
  it('allows within limits', () => expect(evaluateQuota({ ...lim, monthUsed: 10, weekUsed: 10, requested: 10 }).ok).toBe(true));
  it('blocks at the weekly limit', () => { const d = evaluateQuota({ ...lim, monthUsed: 300, weekUsed: 250, requested: 1 }); expect(d.ok).toBe(false); expect(d.reason).toBe('week'); });
  it('blocks at the monthly limit', () => { const d = evaluateQuota({ ...lim, monthUsed: 1000, weekUsed: 0, requested: 1 }); expect(d.ok).toBe(false); expect(d.reason).toBe('month'); });
  it('reports how many are still allowed', () => expect(evaluateQuota({ ...lim, monthUsed: 0, weekUsed: 245, requested: 10 }).allowed).toBe(5));
});
