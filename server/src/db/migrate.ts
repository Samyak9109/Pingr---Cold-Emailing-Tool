import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logger } from '../lib/logger.js';
import { all, db, nowIso, run } from './index.js';

export function migrate(): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied = new Set(all<{ version: string }>('SELECT version FROM schema_migrations').map((r) => r.version));
  for (const f of files) {
    if (applied.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      run('INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)', f, nowIso());
    })();
    logger.info({ migration: f }, 'applied migration');
  }
}
