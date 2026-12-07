import { z } from 'zod';
import { env } from '../../env.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';

export interface CompleteOpts {
  system: string;
  user: string;
  json?: boolean;
  timeoutMs?: number;
  temperature?: number;
}
export interface LlmProvider {
  name: string;
  model: string;
  complete(o: CompleteOpts): Promise<string>;
}

class OllamaProvider implements LlmProvider {
  name = 'ollama';
  model = env.OLLAMA_MODEL;
  async complete(o: CompleteOpts): Promise<string> {
    // https://github.com/ollama/ollama/blob/main/docs/api.md#generate-a-chat-completion
    let res: Response;
    try {
      res = await fetch(`${env.OLLAMA_URL}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          stream: false,
          format: o.json ? 'json' : undefined,
          options: { temperature: o.temperature ?? 0.4 },
          messages: [{ role: 'system', content: o.system }, { role: 'user', content: o.user }],
        }),
        signal: AbortSignal.timeout(o.timeoutMs ?? 120_000),
      });
    } catch (e) {
      throw new AppError(502, 'LLM_UNREACHABLE', `Cannot reach Ollama at ${env.OLLAMA_URL} (${(e as Error).message}). Is it running?`);
    }
    if (!res.ok) throw new AppError(502, 'LLM_ERROR', `Ollama responded ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { message?: { content?: string } };
    if (!j.message?.content) throw new AppError(502, 'LLM_EMPTY', 'Ollama returned an empty response');
    return j.message.content;
  }
}

class OpenAiCompatProvider implements LlmProvider {
  name = 'openai_compatible';
  model = env.LLM_MODEL ?? '';
  async complete(o: CompleteOpts): Promise<string> {
    if (!env.LLM_BASE_URL || !env.LLM_MODEL) throw new AppError(500, 'LLM_CONFIG', 'LLM_BASE_URL and LLM_MODEL are required for openai_compatible');
    let res: Response;
    try {
      res = await fetch(`${env.LLM_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(env.LLM_API_KEY ? { authorization: `Bearer ${env.LLM_API_KEY}` } : {}) },
        body: JSON.stringify({
          model: env.LLM_MODEL,
          temperature: o.temperature ?? 0.4,
          response_format: o.json ? { type: 'json_object' } : undefined,
          messages: [{ role: 'system', content: o.system }, { role: 'user', content: o.user }],
        }),
        signal: AbortSignal.timeout(o.timeoutMs ?? 120_000),
      });
    } catch (e) {
      throw new AppError(502, 'LLM_UNREACHABLE', `Cannot reach LLM endpoint (${(e as Error).message})`);
    }
    if (!res.ok) throw new AppError(502, 'LLM_ERROR', `LLM endpoint responded ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const c = j.choices?.[0]?.message?.content;
    if (!c) throw new AppError(502, 'LLM_EMPTY', 'LLM returned an empty response');
    return c;
  }
}

let provider: LlmProvider | null = null;
export function getProvider(): LlmProvider {
  provider ??= env.LLM_PROVIDER === 'openai_compatible' ? new OpenAiCompatProvider() : new OllamaProvider();
  return provider;
}

export function llmEnabled(): boolean {
  if (!env.LLM_ENABLED) return false;
  return env.LLM_PROVIDER === 'ollama' || !!(env.LLM_BASE_URL && env.LLM_MODEL);
}

export function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const s = t.indexOf('{');
    const e = t.lastIndexOf('}');
    if (s >= 0 && e > s) return JSON.parse(t.slice(s, e + 1));
    throw new Error('No JSON object found in model output');
  }
}

/** LLM output is never trusted: parse + zod-validate, retry once with the error fed back. */
export async function completeJson<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, o: Omit<CompleteOpts, 'json'>): Promise<T> {
  const p = getProvider();
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const user = attempt === 0 ? o.user : `${o.user}\n\nYour previous reply was invalid (${lastErr}). Reply again with ONLY valid JSON in the required shape.`;
    const raw = await p.complete({ ...o, user, json: true });
    try {
      return schema.parse(extractJson(raw));
    } catch (e) {
      lastErr = e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : (e as Error).message;
      logger.warn({ attempt, err: lastErr.slice(0, 200) }, 'LLM JSON validation failed');
    }
  }
  throw new AppError(502, 'LLM_BAD_OUTPUT', `The model did not return valid JSON (${lastErr.slice(0, 160)})`);
}

export async function llmStatus(): Promise<{ enabled: boolean; provider: string; model: string; reachable: boolean | null; modelPulled: boolean | null }> {
  const enabled = llmEnabled();
  if (!enabled) return { enabled, provider: env.LLM_PROVIDER, model: getProvider().model, reachable: null, modelPulled: null };
  if (env.LLM_PROVIDER !== 'ollama') return { enabled, provider: env.LLM_PROVIDER, model: env.LLM_MODEL ?? '', reachable: null, modelPulled: null };
  try {
    const r = await fetch(`${env.OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const j = (await r.json()) as { models?: { name: string }[] };
    const names = (j.models ?? []).map((m) => m.name);
    const want = env.OLLAMA_MODEL;
    return { enabled, provider: 'ollama', model: want, reachable: true, modelPulled: names.some((n) => n === want || n.startsWith(`${want}:`) || n.split(':')[0] === want) };
  } catch {
    return { enabled, provider: 'ollama', model: env.OLLAMA_MODEL, reachable: false, modelPulled: null };
  }
}

/** Optional embeddings via Ollama (nomic-embed-text). Returns null when unavailable. */
export async function embed(text: string): Promise<number[] | null> {
  try {
    const r = await fetch(`${env.OLLAMA_URL}/api/embeddings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'nomic-embed-text', prompt: text.slice(0, 4000) }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { embedding?: number[] };
    return j.embedding ?? null;
  } catch {
    return null;
  }
}
export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i]! * b[i]!; na += a[i]! ** 2; nb += b[i]! ** 2;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export interface ParserInfo { mode: 'ollama' | 'openai_compatible' | 'none'; model: string | null; endpoint: string | null; local: boolean; label: string }
/** Which engine will read resumes / write drafts. Never includes API keys. */
export function parserInfo(): ParserInfo {
  if (!llmEnabled()) return { mode: 'none', model: null, endpoint: null, local: false, label: 'No AI (basic keyword extraction only)' };
  if (env.LLM_PROVIDER === 'ollama') return { mode: 'ollama', model: env.OLLAMA_MODEL, endpoint: env.OLLAMA_URL, local: true, label: `Ollama (local) \u00b7 ${env.OLLAMA_MODEL}` };
  let host = env.LLM_BASE_URL ?? '';
  try { host = new URL(env.LLM_BASE_URL!).host; } catch { /* keep raw */ }
  return { mode: 'openai_compatible', model: env.LLM_MODEL ?? null, endpoint: host, local: false, label: `Your LLM endpoint \u00b7 ${env.LLM_MODEL} @ ${host}` };
}
