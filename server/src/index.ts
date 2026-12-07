import fs from 'node:fs';
import { USER_ID, nowIso, run } from './db/index.js';
import { migrate } from './db/migrate.js';
import { env } from './env.js';
import { startJobs } from './jobs/index.js';
import { createApp } from './app.js';
import { logger } from './lib/logger.js';
import { ensureDefaultTemplates } from './services/drafts.js';
import { seedIfEmpty } from './services/seedCompanies.js';

migrate();
run('INSERT OR IGNORE INTO users(id, name, created_at) VALUES (?,?,?)', USER_ID, 'Me', nowIso());
seedIfEmpty();
ensureDefaultTemplates();
fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });

const app = createApp();
app.listen(env.PORT, () => { logger.info(`Pingr server listening on http://localhost:${env.PORT}`); console.log(`Pingr server listening on http://localhost:${env.PORT}`); });
if (env.ENABLE_JOBS) startJobs();
