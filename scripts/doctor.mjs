// npm run doctor: checks the environment before you start.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const ok = (m) => console.log(`  \u2714 ${m}`);
const warn = (m) => console.log(`  \u26A0 ${m}`);
const bad = (m) => { failed++; console.log(`  \u2716 ${m}`); };

function parseEnv(file) {
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#')) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

console.log('Pingr doctor\n');

// Node version
const major = Number(process.versions.node.split('.')[0]);
major >= 20 ? ok(`Node ${process.versions.node}`) : bad(`Node ${process.versions.node}: need 20 or newer`);

// .env
const envPath = path.join(root, 'server', '.env');
let env = {};
if (!fs.existsSync(envPath)) bad('server/.env not found. Run: cp env.example server/.env');
else {
  env = parseEnv(envPath);
  ok('server/.env present');
  const example = parseEnv(path.join(root, 'env.example'));
  const missing = Object.keys(example).filter((k) => !(k in env));
  missing.length ? warn(`server/.env is missing keys (defaults will be used): ${missing.join(', ')}`) : ok('all env keys present');
  if (!env.TOKEN_ENC_KEY) warn('TOKEN_ENC_KEY is empty. You need it to save your mailbox. Generate: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"');
  else if (Buffer.from(env.TOKEN_ENC_KEY, 'base64').length !== 32) bad('TOKEN_ENC_KEY must be 32 random bytes, base64 encoded');
  else ok('TOKEN_ENC_KEY looks valid');
  if (!env.GITHUB_TOKEN) warn('GITHUB_TOKEN is empty. People sync from GitHub will be limited to 60 requests/hour');
  if (!env.SCRAPER_CONTACT || env.SCRAPER_CONTACT === 'you@example.com') warn('Set SCRAPER_CONTACT to your real email (sent in the scraper User-Agent)');
}

// Ollama
const provider = env.LLM_PROVIDER || 'ollama';
if ((env.LLM_ENABLED || 'true') === 'false') warn('LLM disabled: drafts will use templates only');
else if (provider === 'ollama') {
  const url = env.OLLAMA_URL || 'http://localhost:11434';
  const model = env.OLLAMA_MODEL || 'qwen2.5:7b';
  try {
    const r = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const j = await r.json();
    const names = (j.models ?? []).map((m) => m.name);
    ok(`Ollama reachable at ${url}`);
    names.some((n) => n === model || n.split(':')[0] === model.split(':')[0] && n === model)
      ? ok(`model ${model} is pulled`)
      : warn(`model ${model} not found. Run: ollama pull ${model}`);
  } catch {
    warn(`Ollama not reachable at ${url}. Install from https://ollama.com and start it (template mode still works)`);
  }
} else ok(`LLM provider: ${provider}`);

// DB writable
try {
  const rel = env.DATABASE_PATH || '../data/outreach.db';
  const dir = path.dirname(path.resolve(root, 'server', rel));
  fs.mkdirSync(dir, { recursive: true });
  const probe = path.join(dir, `.doctor-${process.pid}`);
  fs.writeFileSync(probe, 'x'); fs.unlinkSync(probe);
  ok(`database directory writable (${dir})`);
} catch (e) { bad(`database directory not writable: ${e.message}`); }

// tsc
if (!fs.existsSync(path.join(root, 'node_modules'))) bad('node_modules missing. Run: npm install');
else {
  for (const pkg of ['server', 'client']) {
    try {
      await run(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsc', '--noEmit', '-p', pkg], { cwd: root, shell: process.platform === 'win32', maxBuffer: 10 * 1024 * 1024 });
      ok(`tsc --noEmit (${pkg})`);
    } catch (e) {
      bad(`type errors in ${pkg}:\n${String(e.stdout || e.message).split('\n').slice(0, 15).join('\n')}`);
    }
  }
}

console.log(failed ? `\n${failed} problem(s) found.` : '\nAll good.');
process.exit(failed ? 1 : 0);
void os;
