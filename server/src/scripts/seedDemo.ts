// Generates fake demo data (source = "demo") so charts and the tracker have something to show.
import { migrate } from '../db/migrate.js';
import { USER_ID, all, db, nowIso, run } from '../db/index.js';
import { ensureDefaultTemplates } from '../services/drafts.js';
import { saveProfile, ProfileInput } from '../services/profile.js';
import { recomputeMatches } from '../services/matcher.js';
import { upsertPerson } from '../services/directory.js';
import { seedCompanies } from '../services/seedCompanies.js';
import { addEvent } from '../services/tracker.js';
import type { CompanyRow } from '../db/types.js';

migrate();
run('INSERT OR IGNORE INTO users(id, name, created_at) VALUES (?,?,?)', USER_ID, 'Demo User', nowIso());
seedCompanies();
ensureDefaultTemplates();
saveProfile(ProfileInput.parse({ name: 'Demo User', college: 'IIT Bombay', current_city: 'Bengaluru', target_roles: ['AI Engineer', 'Full-Stack'], skills: ['python', 'react', 'node', 'llm', 'rag'], past_companies: ['Razorpay'], summary: 'Demo profile', hobbies: ['chess'] }));
const companies = all<CompanyRow>('SELECT * FROM companies LIMIT 40');
const first = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Isha', 'Vikram', 'Ananya', 'Arjun', 'Neha'];
const last = ['Sharma', 'Iyer', 'Gupta', 'Reddy', 'Nair', 'Mehta', 'Rao', 'Singh', 'Das', 'Khan'];
const roles = ['Engineering Manager', 'Senior Software Engineer', 'CTO & Co-founder', 'Technical Recruiter', 'ML Engineer'];
const types = ['college', 'past_company', 'skills', 'city', 'github'];
const statuses = ['sent', 'replied', 'call_booked', 'call_done', 'thanked', 'no_response'];
const rnd = (n: number) => Math.floor(Math.random() * n);
db.transaction(() => {
  for (let i = 0; i < 60; i++) {
    const c = companies[i % companies.length]!;
    const name = `${first[rnd(10)]} ${last[rnd(10)]} ${i}`.replace(/ \d+$/, '') + (i % 7 === 0 ? ` ${last[rnd(10)]}` : '');
    const { id: pid } = upsertPerson({ company_id: c.id, full_name: `${name}`, role_title: roles[rnd(5)], location: 'Bengaluru', email: `demo${i}@example.com`, email_status: 'verified', source: 'demo' });
    const sentAt = new Date(Date.now() - rnd(28) * 86400_000 - rnd(10) * 3600_000);
    const status = statuses[rnd(statuses.length)]!;
    const o = run('INSERT INTO outreach(user_id, person_id, status, attempt_no, connection_type, sent_at, replied_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', USER_ID, pid, status, 1, types[rnd(5)], sentAt.toISOString(), ['replied', 'call_booked', 'call_done', 'thanked'].includes(status) ? new Date(sentAt.getTime() + (1 + rnd(48)) * 3600_000).toISOString() : null, sentAt.toISOString(), sentAt.toISOString());
    const oid = Number(o.lastInsertRowid);
    run('INSERT INTO outreach_events(outreach_id, type, meta, created_at) VALUES (?,?,?,?)', oid, 'sent', '{}', sentAt.toISOString());
    const step = (t: string, h: number) => run('INSERT INTO outreach_events(outreach_id, type, meta, created_at) VALUES (?,?,?,?)', oid, t, '{}', new Date(sentAt.getTime() + h * 3600_000).toISOString());
    if (['replied', 'call_booked', 'call_done', 'thanked'].includes(status)) step('replied', 6);
    if (['call_booked', 'call_done', 'thanked'].includes(status)) step('call_booked', 24);
    if (['call_done', 'thanked'].includes(status)) step('call_done', 72);
    if (status === 'thanked') step('thanked', 80);
    addEvent(oid, 'note', { text: 'demo data' });
  }
})();
await recomputeMatches();
console.log('Demo data created (people have source="demo"). Use Settings → Delete all my data to remove it.');
