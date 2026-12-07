import path from 'node:path';
import mammoth from 'mammoth';
import pdf from 'pdf-parse/lib/pdf-parse.js';
import { z } from 'zod';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import { extractSkillsFromText, normalizeSkills } from '../lib/skills.js';
import { completeJson, getProvider, llmEnabled } from './llm/index.js';
import { RESUME_SYSTEM, resumeUser } from './llm/prompts.js';

export type FileKind = 'pdf' | 'docx' | 'txt';
export const MAX_LLM_CHARS = 12_000;

/** Validates magic bytes AND that the extension agrees with them. Returns null for anything else. */
export function detectFileKind(buf: Buffer, filename: string): FileKind | null {
  const ext = path.extname(filename).toLowerCase();
  const head = buf.subarray(0, 5);
  if (head.toString('latin1') === '%PDF-') return ext === '.pdf' ? 'pdf' : null;
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) return ext === '.docx' ? 'docx' : null;
  if (ext === '.txt' || ext === '.md') {
    const sample = buf.subarray(0, 4096);
    if (sample.includes(0)) return null; // binary
    return 'txt';
  }
  return null;
}

export function sanitizeFilename(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return base.slice(-80) || 'resume';
}

export async function extractText(buf: Buffer, kind: FileKind): Promise<string> {
  try {
    if (kind === 'pdf') return (await pdf(buf)).text;
    if (kind === 'docx') return (await mammoth.extractRawText({ buffer: buf })).value;
    return buf.toString('utf8');
  } catch (e) {
    throw new AppError(422, 'UNREADABLE_FILE', `Could not read the ${kind.toUpperCase()} file: ${(e as Error).message}`);
  }
}

const S = z.string().default('');
const SA = z.array(z.string()).default([]);
const ExtractSchema = z.object({
  name: S, summary: S, skills: SA,
  experience: z.array(z.object({ company: S, role: S, duration: S })).default([]),
  education: z.array(z.object({ school: S, degree: S, year: z.union([z.string(), z.number()]).transform(String).default('') })).default([]),
  projects: z.array(z.object({ name: S, stack: SA, summary: S })).default([]),
  links: z.object({ github: S, linkedin: S, portfolio: S }).default({ github: '', linkedin: '', portfolio: '' }),
});
export type Extracted = z.infer<typeof ExtractSchema>;

export function heuristicExtract(text: string): Extracted {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const first = lines[0] ?? '';
  const name = /^[A-Za-z .'-]{3,40}$/.test(first) && first.split(' ').length <= 5 ? first : '';
  const gh = text.match(/github\.com\/([A-Za-z0-9-]+)/i)?.[1] ?? '';
  const li = text.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+/i)?.[0] ?? '';
  return {
    name, summary: '', skills: extractSkillsFromText(text), experience: [], education: [], projects: [],
    links: { github: gh, linkedin: li, portfolio: '' },
  };
}

export interface ParserInfo {
  /** what actually produced the extraction */
  method: 'ollama' | 'openai_compatible' | 'heuristic';
  /** what is configured (shown even when we fell back) */
  configured: 'ollama' | 'openai_compatible' | 'off';
  model: string;
  endpoint: string;
  fallback_reason: string | null;
}

/** What will be used before we start (so the UI can show it up front). `method` becomes "heuristic" if the AI fails. */
export function expectedParserInfo(): ParserInfo {
  const configured: ParserInfo['configured'] = !llmEnabled() ? 'off' : env.LLM_PROVIDER;
  return {
    method: configured === 'off' ? 'heuristic' : configured, configured,
    model: configured === 'ollama' ? env.OLLAMA_MODEL : configured === 'openai_compatible' ? env.LLM_MODEL ?? '' : '',
    endpoint: configured === 'off' ? '' : endpointHost(), fallback_reason: null,
  };
}

function endpointHost(): string {
  const raw = env.LLM_PROVIDER === 'ollama' ? env.OLLAMA_URL : env.LLM_BASE_URL ?? '';
  try { return new URL(raw).host; } catch { return raw; } // host only: never expose keys or paths
}

const compact = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const spaced = (s: string): string => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/**
 * Anti-hallucination: keeps only what literally appears in the resume text.
 * Skills, companies, schools, project names and links not found in the text are dropped.
 */
export function groundExtraction(x: Extracted, text: string): { extracted: Extracted; removed: number } {
  const hayC = compact(text), hayS = spaced(text);
  const has = (v: string): boolean => {
    const c = compact(v);
    if (!c) return false;
    if (c.length >= 3) return hayC.includes(c);
    return hayS.includes(spaced(v)); // very short tokens (go, c, r) need word boundaries
  };
  let removed = 0;
  const keep = <T,>(items: T[], f: (i: T) => boolean): T[] => items.filter((i) => { const ok = f(i); if (!ok) removed++; return ok; });
  const summaryWords = x.summary.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  const summaryOk = summaryWords.length === 0 || summaryWords.filter((w) => hayS.includes(` ${w} `)).length / summaryWords.length >= 0.6;
  if (!summaryOk) removed++;
  const out: Extracted = {
    name: x.name && has(x.name) ? x.name : '',
    summary: summaryOk ? x.summary : '',
    skills: keep(x.skills, has),
    experience: keep(x.experience, (e) => !!e.company && has(e.company)),
    education: keep(x.education, (e) => !!e.school && has(e.school)),
    projects: keep(x.projects, (p) => !!p.name && has(p.name)).map((p) => ({ ...p, stack: p.stack.filter(has) })),
    links: { github: x.links.github && has(x.links.github) ? x.links.github : '', linkedin: x.links.linkedin && has(x.links.linkedin) ? x.links.linkedin : '', portfolio: x.links.portfolio && has(x.links.portfolio) ? x.links.portfolio : '' },
  };
  if (x.name && !out.name) removed++;
  return { extracted: out, removed };
}

export interface ParseResult {
  extracted: Extracted & { skills: string[] };
  truncated: boolean;
  llm_used: boolean;
  parser: ParserInfo;
  removed_ungrounded: number;
  text_chars: number;
  resume_text: string;
  warning?: string;
}

export async function parseResumeText(textRaw: string, onStep?: (message: string) => void): Promise<ParseResult> {
  const text = textRaw.replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').trim();
  if (text.length < 50) throw new AppError(422, 'RESUME_TOO_SHORT', 'We could not find enough text in this file (under 50 characters). Is it a scanned image?');
  const expected = expectedParserInfo();
  let method = expected.method;
  let fallbackReason: string | null = expected.configured === 'off' ? 'AI is turned off (LLM_ENABLED=false)' : null;
  const truncated = text.length > MAX_LLM_CHARS;
  const forLlm = truncated ? text.slice(0, MAX_LLM_CHARS) : text;
  let extracted: Extracted;
  let llmUsed = false;
  let warning: string | undefined;
  if (llmEnabled()) {
    try {
      onStep?.(`Reading your resume with ${expected.configured === 'ollama' ? `local Ollama (${expected.model})` : `your LLM endpoint (${expected.model})`}. This can take a minute`);
      extracted = await completeJson(ExtractSchema, { system: RESUME_SYSTEM, user: resumeUser(forLlm), temperature: 0.1, timeoutMs: 180_000 });
      llmUsed = true;
    } catch (e) {
      warning = `AI extraction failed (${(e as Error).message}). Showing a basic extraction; please review and edit.`;
      method = 'heuristic'; fallbackReason = (e as Error).message;
      extracted = heuristicExtract(text);
    }
  } else {
    warning = 'AI is turned off, so only skills and links were detected automatically. Please fill in the rest.';
    extracted = heuristicExtract(text);
  }
  onStep?.('Checking every fact against your resume');
  const grounded = groundExtraction(extracted, text);
  const skills = normalizeSkills([...grounded.extracted.skills, ...extractSkillsFromText(text)]);
  if (grounded.removed) warning = `${warning ? warning + ' ' : ''}${grounded.removed} item(s) the AI suggested were not found in your resume text and were removed.`;
  if (truncated) warning = `${warning ? warning + ' ' : ''}Your resume is long, so only the first ${MAX_LLM_CHARS.toLocaleString()} characters were read by the AI.`;
  return { extracted: { ...grounded.extracted, skills }, truncated, llm_used: llmUsed, parser: { ...expected, method, fallback_reason: fallbackReason }, removed_ungrounded: grounded.removed, text_chars: text.length, resume_text: text.slice(0, 60_000), warning };
}
