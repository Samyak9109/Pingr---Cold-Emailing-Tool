import { parse } from 'csv-parse/sync';
import { z } from 'zod';

import { AppError } from '../../../lib/errors.js';
import { findOrCreateCompany, upsertPerson } from '../../directory.js';

const Row = z.object({
  full_name: z.string().trim().min(2),
  role_title: z.string().trim().optional(),
  company: z.string().trim().min(1),
  email: z.union([z.string().trim().email(), z.literal('')]).optional(),
  linkedin_url: z.string().trim().optional(),
  college: z.string().trim().optional(),
  location: z.string().trim().optional(),
  skills: z.string().optional(),
});

const lc = (o: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.trim().toLowerCase(), (v ?? '').trim()]));

/** Accepts either our template columns or LinkedIn's "Connections.csv" export (which has a few note lines before the header). */
export function normalizeCsvRows(text: string): Record<string, string>[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const headerIdx = lines.findIndex((l) => /first name/i.test(l) && /last name/i.test(l));
  const body = headerIdx >= 0 ? lines.slice(headerIdx).join('\n') : lines.join('\n');
  let rows: Record<string, string>[];
  try {
    rows = parse(body, { columns: true, skip_empty_lines: true, relax_column_count: true, trim: true }) as Record<string, string>[];
  } catch (e) {
    throw new AppError(400, 'BAD_CSV', `Could not parse CSV: ${(e as Error).message}`);
  }
  return rows.map(lc).map((r) =>
    'first name' in r
      ? { full_name: `${r['first name']} ${r['last name'] ?? ''}`.trim(), company: r['company'] ?? '', role_title: r['position'] ?? '', email: r['email address'] ?? '', linkedin_url: r['url'] ?? '' }
      : r,
  );
}

export interface ImportResult { created: number; updated: number; skipped: number; errors: { row: number; message: string }[] }

export function importPeople(csvText: string): ImportResult {
  const out: ImportResult = { created: 0, updated: 0, skipped: 0, errors: [] };
  const rows = normalizeCsvRows(csvText);
  if (rows.length > 5000) throw new AppError(400, 'CSV_TOO_LARGE', 'Max 5000 rows per import');
  rows.forEach((raw, i) => {
    const p = Row.safeParse(raw);
    if (!p.success) {
      out.skipped++;
      out.errors.push({ row: i + 2, message: p.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ') });
      return;
    }
    const d = p.data;
    const company = findOrCreateCompany(d.company, 'csv');
    const email = d.email || null;
    const r = upsertPerson({
      company_id: company.id, full_name: d.full_name, role_title: d.role_title || null, location: d.location || null, college: d.college || null,
      skills: d.skills ? d.skills.split(/[;,|]/).map((s) => s.trim()).filter(Boolean) : [], linkedin_url: d.linkedin_url || null,
      email, email_status: email ? 'unknown' : undefined, email_source: email ? 'csv' : null, source: 'csv', source_url: null,
    });
    if (r.created) out.created++; else out.updated++;
  });
  return out;
}
