// Single place that reads process.env. dotenv is loaded first, then validated with zod.
import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const emptyToUndef = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optStr = z.preprocess(emptyToUndef, z.string().trim().optional());
const str = (d: string) => z.preprocess(emptyToUndef, z.string().trim().default(d));
const int = (d: number) => z.preprocess(emptyToUndef, z.coerce.number().int().positive().default(d));
const bool = (d: boolean) =>
  z
    .preprocess(emptyToUndef, z.enum(['true', 'false', '1', '0']).optional())
    .transform((v) => (v === undefined ? d : v === 'true' || v === '1'));

const schema = z.object({
  NODE_ENV: str('development'),
  PORT: int(4001),
  DATABASE_PATH: str('../data/outreach.db'),
  UPLOAD_DIR: str('../data/uploads'),
  ALLOWED_ORIGINS: str('http://localhost:5178'),
  STATIC_DIR: optStr,
  SCRAPER_CONTACT: str('you@example.com'),
  SCRAPER_MIN_DELAY_MS: int(400),
  LLM_ENABLED: bool(true),
  LLM_PROVIDER: z.preprocess(emptyToUndef, z.enum(['ollama', 'openai_compatible']).default('ollama')),
  OLLAMA_URL: str('http://localhost:11434'),
  OLLAMA_MODEL: str('qwen2.5:7b'),
  LLM_BASE_URL: optStr,
  LLM_API_KEY: optStr,
  LLM_MODEL: optStr,
  ENABLE_EMBEDDINGS: bool(false),
  GITHUB_TOKEN: optStr,
  HUNTER_API_KEY: optStr,
  SERPAPI_KEY: optStr,
  EMAIL_VERIFY_PROVIDER: z.preprocess(emptyToUndef, z.enum(['none', 'zerobounce', 'abstract']).default('none')),
  EMAIL_VERIFY_API_KEY: optStr,
  TOKEN_ENC_KEY: optStr,
  SMTP_HOST: str('smtp.gmail.com'),
  SMTP_PORT: int(587),
  IMAP_HOST: str('imap.gmail.com'),
  IMAP_PORT: int(993),
  DRAFTS_PER_MONTH: int(1000),
  DRAFTS_PER_7_DAYS: int(250),
  DEFAULT_DAILY_SEND_CAP: int(20),
  MAX_DAILY_SEND_CAP: int(40),
  FOLLOWUP_DAYS: int(6),
  MAX_ATTEMPTS: int(3),
  ENABLE_JOBS: bool(true),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const msg = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`Invalid environment configuration:\n${msg}\nCheck server/.env against env.example.`);
  process.exit(1);
}
const p = parsed.data;
if (p.DEFAULT_DAILY_SEND_CAP > p.MAX_DAILY_SEND_CAP) {
  console.error('DEFAULT_DAILY_SEND_CAP cannot exceed MAX_DAILY_SEND_CAP');
  process.exit(1);
}

export const env = {
  ...p,
  ALLOWED_ORIGINS: p.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  DATABASE_PATH: p.DATABASE_PATH === ':memory:' ? ':memory:' : path.resolve(p.DATABASE_PATH),
  UPLOAD_DIR: path.resolve(p.UPLOAD_DIR),
  STATIC_DIR: p.STATIC_DIR ? path.resolve(p.STATIC_DIR) : undefined,
};
export type Env = typeof env;
