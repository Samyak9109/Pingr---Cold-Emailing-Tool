import * as cheerio from 'cheerio';
import { z } from 'zod';
import { all, nowIso, run } from '../../../db/index.js';
import type { CompanyRow } from '../../../db/types.js';
import { safeFetch } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';
import { upsertPerson } from '../../directory.js';
import { completeJson, llmEnabled } from '../../llm/index.js';
import { TEAM_SYSTEM, teamUser } from '../../llm/prompts.js';

const NAME_RE = /^[A-Z][a-zA-Z.'’-]+(?: [A-Z][a-zA-Z.'’-]+){1,3}$/;
const TITLE_RE = /\b(founder|co-?founder|cto|ceo|chief|engineer\w*|developer|head of|lead|manager|vp|director|scientist|architect|researcher|recruiter|talent)\b/i;
const PATHS = ['/team', '/about', '/about-us', '/company', '/people', '/engineering'];

export function extractTeamHeuristic(html: string): { name: string; title: string }[] {
  const $ = cheerio.load(html);
  $('script, style, nav, footer, noscript').remove();
  const found = new Map<string, string>();
  $('li, article, .team-member, .member, .person, .card, [class*="team"] > div, [class*="member"]').each((_, el) => {
    const leaves: string[] = [];
    $(el).find('*').each((__, c) => {
      const $c = $(c);
      if ($c.children().length === 0) { const t = $c.text().replace(/\s+/g, ' ').trim(); if (t) leaves.push(t); }
    });
    if (!leaves.length || leaves.length > 8) return;
    const name = leaves.find((l) => NAME_RE.test(l));
    const title = leaves.find((l) => l !== name && l.length < 80 && TITLE_RE.test(l));
    if (name && title && !found.has(name)) found.set(name, title);
  });
  return [...found.entries()].map(([name, title]) => ({ name, title }));
}

export interface TeamSyncResult { companies: number; created: number; updated: number; skipped: string[] }

export async function syncTeamPages(opts: { companyIds?: number[]; maxCompanies?: number; onProgress?: (done: number, total: number, message: string) => void } = {}): Promise<TeamSyncResult> {
  const res: TeamSyncResult = { companies: 0, created: 0, updated: 0, skipped: [] };
  let companies = all<CompanyRow>(`SELECT * FROM companies WHERE domain IS NOT NULL ORDER BY last_enriched_at IS NOT NULL, last_enriched_at ASC`);
  if (opts.companyIds?.length) companies = companies.filter((c) => opts.companyIds!.includes(c.id));
  companies = companies.slice(0, opts.maxCompanies ?? 5);
  for (const c of companies) {
    opts.onProgress?.(res.companies, companies.length, `Reading team pages at ${c.name} (${res.companies + 1}/${companies.length})`);
    res.companies++;
    let got = 0;
    for (const path of PATHS) {
      const url = `https://${c.domain}${path}`;
      try {
        const r = await safeFetch(url, { robots: true, maxBytes: 1_500_000, headers: { accept: 'text/html' } });
        if (r.status !== 200) continue;
        const html = r.text();
        let people = extractTeamHeuristic(html);
        if (!people.length && llmEnabled()) {
          const text = cheerio.load(html)('body').text().replace(/\s+/g, ' ').slice(0, 6000);
          try {
            const out = await completeJson(z.object({ people: z.array(z.object({ name: z.string(), title: z.string() })).default([]) }), { system: TEAM_SYSTEM, user: teamUser(text), temperature: 0 });
            people = out.people.filter((p) => NAME_RE.test(p.name) && text.includes(p.name)); // must literally appear on the page
          } catch (e) { logger.warn({ company: c.name, err: (e as Error).message }, 'team page LLM fallback failed'); }
        }
        for (const p of people.slice(0, 30)) {
          const r2 = upsertPerson({ company_id: c.id, full_name: p.name, role_title: p.title, source: 'team_page', source_url: r.url });
          if (r2.created) res.created++; else res.updated++;
          got++;
        }
        if (got) break;
      } catch (e) {
        res.skipped.push(`${c.name}${path}: ${(e as Error).message}`);
      }
    }
    run('UPDATE companies SET last_enriched_at = ? WHERE id = ?', nowIso(), c.id);
  }
  return res;
}
