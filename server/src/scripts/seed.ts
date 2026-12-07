import { migrate } from '../db/migrate.js';
import { ensureDefaultTemplates } from '../services/drafts.js';
import { USER_ID, nowIso, run } from '../db/index.js';
import { ingestYc, seedCompanies } from '../services/seedCompanies.js';

migrate();
run('INSERT OR IGNORE INTO users(id, name, created_at) VALUES (?,?,?)', USER_ID, 'Me', nowIso());
console.log(`Seeded ${seedCompanies()} companies from seed/companies.json`);
ensureDefaultTemplates();
if (process.argv.includes('--yc')) {
  ingestYc().then((n) => console.log(`Added ${n} India-based companies from the YC open dataset`)).catch((e) => { console.error(e.message); process.exit(1); });
}
