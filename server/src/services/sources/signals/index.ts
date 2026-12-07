import * as cheerio from 'cheerio';
import { all, nowIso, one, run } from '../../../db/index.js';
import type { CompanyRow } from '../../../db/types.js';
import { fetchJson, safeFetch } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';
import { classifyJobTitle } from '../../../lib/roles.js';
import { findCompanyByName, findOrCreateCompany } from '../../directory.js';

export interface RawSignal { title: string; location: string; url: string; snippet: string; contacts?: { email: string; context: string }[] }
export type Progress = (done: number, total: number, message: string) => void;

/** Emails that appear LITERALLY in a posting. Nothing is guessed; the surrounding text is kept as evidence. */
export function extractEmails(text: string): { email: string; context: string }[] {
  const out = new Map<string, string>();
  for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g)) {
    const email = m[0].replace(/[.,;:)]+$/, '').toLowerCase();
    if (/\.(png|jpe?g|gif|svg|webp)$/.test(email) || /^(no-?reply|do-?not-?reply)@/.test(email) || out.has(email)) continue;
    const i = m.index ?? 0;
    out.set(email, text.slice(Math.max(0, i - 80), i + m[0].length + 40).replace(/\s+/g, ' ').trim());
  }
  return [...out].slice(0, 3).map(([email, context]) => ({ email, context }));
}
export interface FeedSignal extends RawSignal { company: string }

const INDIA_OR_REMOTE = /india|bengaluru|bangalore|mumbai|delhi|ncr|gurgaon|gurugram|noida|hyderabad|chennai|pune|kolkata|ahmedabad|remote|anywhere|worldwide|apac|asia/i;
const INDIA_ONLY = /india|bengaluru|bangalore|mumbai|delhi|gurgaon|gurugram|noida|hyderabad|chennai|pune|kolkata|ahmedabad/i;
const EXPIRY_DAYS = 30;

// ---- ATS detection ---------------------------------------------------------
export function detectAts(careersUrl: string | null | undefined): { ats_type: string | null; ats_token: string | null } {
  if (!careersUrl) return { ats_type: null, ats_token: null };
  const m =
    careersUrl.match(/(?:boards|job-boards)\.greenhouse\.io\/(?:embed\/job_board\?for=)?([A-Za-z0-9_-]+)/) ??
    null;
  if (m) return { ats_type: 'greenhouse', ats_token: m[1]! };
  const l = careersUrl.match(/jobs\.lever\.co\/([A-Za-z0-9_-]+)/);
  if (l) return { ats_type: 'lever', ats_token: l[1]! };
  const a = careersUrl.match(/jobs\.ashbyhq\.com\/([A-Za-z0-9_.%-]+)/);
  if (a) return { ats_type: 'ashby', ats_token: decodeURIComponent(a[1]!) };
  return { ats_type: null, ats_token: null };
}

// ---- per-company ATS adapters ----------------------------------------------
export async function fetchGreenhouse(token: string): Promise<RawSignal[]> {
  // https://developers.greenhouse.io/job-board.html#list-jobs
  const j = await fetchJson<{ jobs?: { title: string; absolute_url: string; location?: { name?: string } }[] }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`, { cache: true });
  return (j.jobs ?? []).map((x) => ({ title: x.title, location: x.location?.name ?? '', url: x.absolute_url, snippet: '' }));
}
export async function fetchLever(token: string): Promise<RawSignal[]> {
  // https://github.com/lever/postings-api
  const j = await fetchJson<{ text: string; hostedUrl: string; categories?: { location?: string; team?: string }; descriptionPlain?: string }[]>(`https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`, { cache: true });
  return (Array.isArray(j) ? j : []).map((x) => ({ title: x.text, location: x.categories?.location ?? '', url: x.hostedUrl, snippet: (x.descriptionPlain ?? '').slice(0, 200), contacts: extractEmails(x.descriptionPlain ?? '') }));
}
export async function fetchAshby(token: string): Promise<RawSignal[]> {
  // https://developers.ashbyhq.com/docs/public-job-posting-api
  const j = await fetchJson<{ jobs?: { title: string; location?: string; jobUrl: string; isListed?: boolean; descriptionPlain?: string }[] }>(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}`, { cache: true });
  return (j.jobs ?? []).filter((x) => x.isListed !== false).map((x) => ({ title: x.title, location: x.location ?? '', url: x.jobUrl, snippet: (x.descriptionPlain ?? '').slice(0, 200), contacts: extractEmails(x.descriptionPlain ?? '') }));
}

// ---- HTML fallback (real job titles only; "careers" wording alone never counts) ----
export function extractHtmlJobs(html: string, baseUrl: string): RawSignal[] {
  const $ = cheerio.load(html);
  $('script, style, nav, footer, noscript').remove();
  const out = new Map<string, RawSignal>();
  $('a, h2, h3, h4, li').each((_, el) => {
    const $el = $(el);
    const text = $el.clone().children().remove().end().text().replace(/\s+/g, ' ').trim() || $el.text().replace(/\s+/g, ' ').trim();
    if (text.length < 6 || text.length > 90 || text.split(' ').length > 9) return;
    if (/^(careers?|jobs?|open positions?|we.re hiring|join us|view all|apply)/i.test(text)) return;
    if (!classifyJobTitle(text)) return;
    const href = el.tagName === 'a' ? $el.attr('href') : $el.find('a').first().attr('href');
    let url = baseUrl;
    if (href) { try { url = new URL(href, baseUrl).toString(); } catch { /* keep base */ } }
    out.set(text.toLowerCase() + '|' + url, { title: text, location: '', url, snippet: '' });
  });
  return [...out.values()].slice(0, 40);
}
export async function fetchHtmlJobs(careersUrl: string): Promise<RawSignal[]> {
  const r = await safeFetch(careersUrl, { robots: true, maxBytes: 2_000_000, headers: { accept: 'text/html' } });
  if (r.status !== 200) return [];
  return extractHtmlJobs(r.text(), r.url);
}

// ---- global feeds ------------------------------------------------------------
export function parseHnComment(html: string): { company: string; title: string; location: string; snippet: string; contacts: { email: string; context: string }[] } | null {
  const $ = cheerio.load(`<div>${html.replace(/<p>/g, '\n')}</div>`);
  const text = $('div').text().replace(/\u00a0/g, ' ');
  const first = text.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  const parts = first.split('|').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const company = parts[0]!.replace(/\(.*?\)/g, '').trim();
  const title = parts.slice(1).find((p) => classifyJobTitle(p)) ?? '';
  const location = parts.slice(1).find((p) => INDIA_OR_REMOTE.test(p)) ?? '';
  if (!company || !title || !location) return null;
  return { company, title, location, snippet: text.slice(0, 200), contacts: extractEmails(text) };
}

export async function fetchHn(): Promise<FeedSignal[]> {
  // https://hn.algolia.com/api
  const s = await fetchJson<{ hits: { objectID: string; title: string }[] }>('https://hn.algolia.com/api/v1/search?query=Ask%20HN%3A%20Who%20is%20hiring&tags=story,author_whoishiring&hitsPerPage=5');
  const thread = s.hits.find((h) => /^Ask HN: Who is hiring\?/i.test(h.title));
  if (!thread) return [];
  const item = await fetchJson<{ children?: { id: number; text?: string }[] }>(`https://hn.algolia.com/api/v1/items/${thread.objectID}`, { maxBytes: 15_000_000 });
  const out: FeedSignal[] = [];
  for (const c of item.children ?? []) {
    if (!c.text) continue;
    const p = parseHnComment(c.text);
    if (p && INDIA_OR_REMOTE.test(p.location)) out.push({ company: p.company, title: p.title, location: p.location, url: `https://news.ycombinator.com/item?id=${c.id}`, snippet: p.snippet, contacts: p.contacts });
  }
  return out;
}
export async function fetchRemotive(): Promise<FeedSignal[]> {
  // https://github.com/remotive-com/remote-jobs-api
  const j = await fetchJson<{ jobs?: { title: string; company_name: string; url: string; candidate_required_location?: string }[] }>('https://remotive.com/api/remote-jobs?category=software-dev&limit=300', { maxBytes: 10_000_000 });
  return (j.jobs ?? []).map((x) => ({ company: x.company_name, title: x.title, location: x.candidate_required_location ?? 'Remote', url: x.url, snippet: '' }));
}
export async function fetchArbeitnow(): Promise<FeedSignal[]> {
  // https://www.arbeitnow.com/blog/job-board-api
  const j = await fetchJson<{ data?: { title: string; company_name: string; url: string; location?: string; remote?: boolean }[] }>('https://www.arbeitnow.com/api/job-board-api', { maxBytes: 10_000_000 });
  return (j.data ?? []).map((x) => ({ company: x.company_name, title: x.title, location: x.remote ? `Remote ${x.location ?? ''}` : x.location ?? '', url: x.url, snippet: '' }));
}
export async function fetchRemoteOk(): Promise<FeedSignal[]> {
  // https://remoteok.com/api  (first array element is a legal notice)
  const j = await fetchJson<{ company?: string; position?: string; url?: string; location?: string }[]>('https://remoteok.com/api', { maxBytes: 15_000_000 });
  return (Array.isArray(j) ? j : []).filter((x) => x.company && x.position && x.url).map((x) => ({ company: x.company!, title: x.position!, location: x.location || 'Remote', url: x.url!, snippet: '' }));
}

// ---- storage -----------------------------------------------------------------
export function upsertSignals(companyId: number, source: string, items: RawSignal[], opts: { indiaOrRemoteOnly?: boolean } = {}): number {
  const now = new Date();
  const expires = new Date(now.getTime() + EXPIRY_DAYS * 86400_000).toISOString();
  let n = 0;
  for (const it of items) {
    const cat = classifyJobTitle(it.title);
    if (!cat) continue; // drop non-tech
    if (opts.indiaOrRemoteOnly && it.location && !INDIA_OR_REMOTE.test(it.location)) continue;
    if (!it.url) continue;
    run(
      `INSERT INTO hiring_signals(company_id, title, role_category, location, url, snippet, source, detected_at, expires_at)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(company_id, url) DO UPDATE SET title=excluded.title, role_category=excluded.role_category, location=excluded.location, snippet=excluded.snippet, expires_at=excluded.expires_at`,
      companyId, it.title.slice(0, 200), cat, it.location.slice(0, 120), it.url, it.snippet.slice(0, 300), source, now.toISOString(), expires,
    );
    for (const ct of it.contacts ?? []) {
      run(
        `INSERT INTO hiring_contacts(company_id, email, context, source, source_url, signal_title, detected_at, expires_at) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(company_id, email) DO UPDATE SET context=excluded.context, source_url=excluded.source_url, signal_title=excluded.signal_title, expires_at=excluded.expires_at`,
        companyId, ct.email, ct.context.slice(0, 300), source, it.url, it.title.slice(0, 200), now.toISOString(), expires,
      );
    }
    n++;
  }
  return n;
}

export interface AdapterResult { adapter: string; target: string; found: number; error?: string }

export async function refreshSignals(onProgress?: Progress): Promise<{ results: AdapterResult[]; total: number }> {
  const results: AdapterResult[] = [];
  run('DELETE FROM hiring_signals WHERE expires_at < ?', nowIso());
  run('DELETE FROM hiring_contacts WHERE expires_at < ?', nowIso());
  const plan = all<CompanyRow>('SELECT * FROM companies ORDER BY id').filter((c) => c.ats_type || c.careers_url);
  const feeds: [string, () => Promise<FeedSignal[]>, boolean][] = [['hn', fetchHn, true], ['remotive', fetchRemotive, false], ['arbeitnow', fetchArbeitnow, false], ['remoteok', fetchRemoteOk, false]];
  const total = plan.length + feeds.length;
  let done = 0;
  for (const c of plan) {
    onProgress?.(done, total, `Checking jobs at ${c.name} (${done + 1}/${total})`);
    done++;
    if (!c.ats_type && c.careers_url) {
      const d = detectAts(c.careers_url);
      if (d.ats_type) { run('UPDATE companies SET ats_type=?, ats_token=? WHERE id=?', d.ats_type, d.ats_token, c.id); c.ats_type = d.ats_type; c.ats_token = d.ats_token; }
    }
    let adapter = 'html';
    let fn: (() => Promise<RawSignal[]>) | null = null;
    if (c.ats_type === 'greenhouse' && c.ats_token) { adapter = 'greenhouse'; const t = c.ats_token; fn = () => fetchGreenhouse(t); }
    else if (c.ats_type === 'lever' && c.ats_token) { adapter = 'lever'; const t = c.ats_token; fn = () => fetchLever(t); }
    else if (c.ats_type === 'ashby' && c.ats_token) { adapter = 'ashby'; const t = c.ats_token; fn = () => fetchAshby(t); }
    else if (c.careers_url) { const u = c.careers_url; fn = () => fetchHtmlJobs(u); }
    if (!fn) continue;
    try {
      const items = await fn(); // adapters are isolated: one failure never aborts the run
      results.push({ adapter, target: c.name, found: upsertSignals(c.id, adapter, items) });
    } catch (e) {
      results.push({ adapter, target: c.name, found: 0, error: (e as Error).message });
    }
  }
  for (const [name, fn, canCreate] of feeds) {
    onProgress?.(done, total, `Reading the ${name} job feed`);
    done++;
    try {
      const items = await fn();
      let n = 0;
      for (const it of items) {
        let company = findCompanyByName(it.company);
        if (!company && canCreate && INDIA_ONLY.test(it.location)) company = findOrCreateCompany(it.company, name);
        if (!company) continue; // global feeds only attach to companies we track (matched by company, never by URL string)
        n += upsertSignals(company.id, name, [it], { indiaOrRemoteOnly: true });
      }
      results.push({ adapter: name, target: 'feed', found: n });
    } catch (e) {
      results.push({ adapter: name, target: 'feed', found: 0, error: (e as Error).message });
    }
  }
  onProgress?.(total, total, 'Finished');
  const totalSignals = one<{ n: number }>('SELECT COUNT(*) AS n FROM hiring_signals WHERE expires_at > ?', nowIso())?.n ?? 0;
  logger.info({ adapters: results.length, failed: results.filter((r) => r.error).length, total: totalSignals }, 'signals refreshed');
  return { results, total: totalSignals };
}
