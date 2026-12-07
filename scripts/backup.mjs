// npm run backup: consistent online copy of the SQLite database into data/backups/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'server', 'package.json'));
const Database = require('better-sqlite3');
const src = path.resolve(root, 'data', 'outreach.db');
if (!fs.existsSync(src)) { console.error(`No database at ${src}`); process.exit(1); }
const dir = path.join(root, 'data', 'backups');
fs.mkdirSync(dir, { recursive: true });
const dest = path.join(dir, `outreach-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
const db = new Database(src, { readonly: true });
await db.backup(dest);
db.close();
console.log(`Backup written to ${dest}`);
