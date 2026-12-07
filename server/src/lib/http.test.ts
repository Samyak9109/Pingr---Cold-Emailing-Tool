import { describe, expect, it } from 'vitest';
import { parseRobots, robotsAllows } from './http.js';

describe('robots.txt', () => {
  const txt = `User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: pingrbot\nDisallow: /team\n`;
  it('uses the most specific agent group', () => {
    const r = parseRobots(txt);
    expect(robotsAllows(r, '/team')).toBe(false);
    expect(robotsAllows(r, '/private')).toBe(true); // the * group does not apply when a specific group exists
  });
  it('falls back to * and honours longest match', () => {
    const r = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/ok\n');
    expect(robotsAllows(r, '/private/x')).toBe(false);
    expect(robotsAllows(r, '/private/ok/page')).toBe(true);
    expect(robotsAllows(r, '/public')).toBe(true);
  });
  it('supports wildcards and $', () => {
    const r = parseRobots('User-agent: *\nDisallow: /*.pdf$\n');
    expect(robotsAllows(r, '/a/b.pdf')).toBe(false);
    expect(robotsAllows(r, '/a/b.pdf?x=1')).toBe(true);
  });
});
