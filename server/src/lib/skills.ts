import fs from 'node:fs';
import { seedPath } from './paths.js';

let aliases: Record<string, string> | null = null;
let canon: string[] | null = null;

function load(): Record<string, string> {
  if (aliases) return aliases;
  try {
    aliases = JSON.parse(fs.readFileSync(seedPath('skills-aliases.json'), 'utf8')) as Record<string, string>;
  } catch {
    aliases = {};
  }
  return aliases;
}

export function normalizeSkill(raw: string): string {
  let s = raw.toLowerCase().trim().replace(/\s+/g, ' ').replace(/^[\-•*·\s]+|[,;:.\s]+$/g, '');
  // keep dots inside names like node.js / next.js
  s = s.replace(/[()]/g, '').trim();
  const a = load();
  return a[s] ?? s;
}

export function normalizeSkills(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const x of list) {
    if (typeof x !== 'string') continue;
    const n = normalizeSkill(x);
    if (n && n.length <= 40) out.add(n);
  }
  return [...out];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Find known skills mentioned in free text (used when no LLM is available). */
export function extractSkillsFromText(text: string): string[] {
  const a = load();
  if (!canon) canon = [...new Set([...Object.keys(a), ...Object.values(a)])].filter((k) => k.length >= 2);
  const lower = ` ${text.toLowerCase()} `;
  const found = new Set<string>();
  for (const k of canon) {
    if (k.length <= 2 && !['go', 'ml', 'ts', 'js', 'cv', 'dl', 'tf'].includes(k)) continue;
    const re = new RegExp(`(?<![a-z0-9+#])${escapeRe(k)}(?![a-z0-9+#])`, 'i');
    if (re.test(lower)) found.add(a[k] ?? k);
  }
  return [...found];
}
