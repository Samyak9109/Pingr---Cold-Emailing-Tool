// E2E smoke: real Express app + in-memory SQLite. LLM disabled (template mode) and mail never touched.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { USER_ID, nowIso, run } from './db/index.js';
import { migrate } from './db/migrate.js';
import { seedCompanies } from './services/seedCompanies.js';
import { upsertPerson, findCompanyByName } from './services/directory.js';
import { ensureDefaultTemplates } from './services/drafts.js';

let server: Server; let base = '';
const j = async (path: string, init?: RequestInit) => { const r = await fetch(base + path, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } }); return { status: r.status, body: await r.json().catch(() => null) as any }; };

beforeAll(async () => {
  migrate();
  run('INSERT OR IGNORE INTO users(id, name, created_at) VALUES (?,?,?)', USER_ID, 'Me', nowIso());
  seedCompanies(); ensureDefaultTemplates();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });

describe('smoke', () => {
  it('health', async () => { const r = await j('/api/health'); expect(r.status).toBe(200); expect(r.body.ok).toBe(true); });
  it('rejects fake-extension uploads with JSON', async () => {
    const fd = new FormData(); fd.append('file', new Blob(['MZ\x90not a pdf']), 'cv.pdf');
    const r = await fetch(`${base}/api/resume/parse`, { method: 'POST', body: fd });
    expect(r.status).toBe(415); expect((await r.json()).code).toBe('BAD_FILE_TYPE');
  });
  it('profile -> ranking -> drafts -> approve', async () => {
    expect((await j('/api/profile', { method: 'PUT', body: JSON.stringify({ name: 'Test User', college: 'IIT Bombay', current_city: 'Bengaluru', target_roles: ['AI Engineer'], skills: ['python', 'llm'] }) })).status).toBe(200);
    const co = findCompanyByName('Razorpay')!;
    const { id } = upsertPerson({ company_id: co.id, full_name: 'Asha Rao', role_title: 'Engineering Manager', college: 'IIT Bombay', location: 'Bengaluru', email: 'asha@razorpay.com', source: 'csv' });
    expect((await j('/api/match/recompute', { method: 'POST' })).status).toBe(200);
    const m = await j('/api/match');
    expect(m.body.total).toBeGreaterThan(0);
    expect(m.body.items[0].top_reason).toMatch(/IIT Bombay/);
    const g = await j('/api/drafts/generate', { method: 'POST', body: JSON.stringify({ person_ids: [id], mode: 'template' }) });
    expect(g.status).toBe(202);
    let job: any;
    for (let i = 0; i < 40; i++) { job = (await j(`/api/drafts/jobs/${g.body.job_id}`)).body; if (job.status === 'done') break; await new Promise((r) => setTimeout(r, 100)); }
    expect(job.done).toBe(1);
    const d = (await j('/api/drafts')).body.items[0];
    expect(d.body).toContain('Asha');
    expect((await j(`/api/drafts/${d.id}/approve`, { method: 'POST' })).status).toBe(200);
    const o = (await j('/api/outreach?status=approved')).body.items;
    expect(o.length).toBe(1);
    // invalid transition is rejected with 409
    expect((await j(`/api/outreach/${o[0].id}`, { method: 'PATCH', body: JSON.stringify({ status: 'replied' }) })).status).toBe(409);
    // scheduling needs an explicit confirmation of the unverified address
    const s1 = await j('/api/outreach/schedule', { method: 'POST', body: JSON.stringify({ outreach_ids: [o[0].id] }) });
    expect(s1.body.results[0].ok).toBe(false); // unverified address must be confirmed explicitly
    expect(s1.body.results[0].error).toMatch(/confirm/i);
    const s2 = await j('/api/outreach/schedule', { method: 'POST', body: JSON.stringify({ outreach_ids: [o[0].id], confirmed_person_ids: [id] }) });
    expect(s2.body.results[0].ok).toBe(true);
    expect((await j('/api/outreach?status=scheduled')).body.items.length).toBe(1);
  });
  it('usage endpoint reflects consumed quota', async () => { expect((await j('/api/usage')).body.month.used).toBeGreaterThanOrEqual(1); });
});
