import { env } from '../env.js';
import { fetchJson } from '../lib/http.js';

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');

export function splitName(full: string): { first: string; last: string } {
  const parts = full.replace(/\b(dr|mr|mrs|ms|prof)\.?\s/gi, '').trim().split(/\s+/).filter(Boolean);
  return { first: fold(parts[0] ?? ''), last: fold(parts.length > 1 ? parts[parts.length - 1]! : '') };
}

/** Common corporate patterns, most likely first. */
export function candidatePatterns(fullName: string, domain: string): string[] {
  const { first, last } = splitName(fullName);
  if (!first || !domain) return [];
  const d = domain.toLowerCase().replace(/^www\./, '');
  const locals = last ? [`${first}.${last}`, first, `${first}${last}`, `${first[0]}${last}`, `${first}_${last}`, `${first}${last[0]}`] : [first];
  return [...new Set(locals)].map((l) => `${l}@${d}`);
}

export interface FindResult { candidates: string[]; selected: string | null; source: 'hunter' | 'pattern' | 'none'; status: 'guessed' | 'unknown' }

export async function findEmail(fullName: string, domain: string | null): Promise<FindResult> {
  if (!domain) return { candidates: [], selected: null, source: 'none', status: 'unknown' };
  const { first, last } = splitName(fullName);
  if (env.HUNTER_API_KEY && first) {
    try {
      // https://hunter.io/api-documentation/v2#email-finder
      const j = await fetchJson<{ data?: { email?: string | null } }>(
        `https://api.hunter.io/v2/email-finder?domain=${encodeURIComponent(domain)}&first_name=${encodeURIComponent(first)}&last_name=${encodeURIComponent(last)}&api_key=${encodeURIComponent(env.HUNTER_API_KEY)}`,
      );
      const e = j.data?.email;
      if (e) return { candidates: [e, ...candidatePatterns(fullName, domain).filter((c) => c !== e)], selected: e, source: 'hunter', status: 'guessed' };
    } catch { /* fall through to patterns */ }
  }
  const candidates = candidatePatterns(fullName, domain);
  // Never silently trust a pattern: it is stored as "guessed" and the user must confirm it before sending.
  return { candidates, selected: candidates[0] ?? null, source: candidates.length ? 'pattern' : 'none', status: candidates.length ? 'guessed' : 'unknown' };
}
