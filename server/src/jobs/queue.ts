import { db, nowIso, one, run } from '../db/index.js';
import type { JobRow } from '../db/types.js';
import { logger } from '../lib/logger.js';
import { runGenerateJob } from '../services/drafts.js';

export function enqueue(kind: string, payload: Record<string, unknown>, runAt: Date = new Date()): number {
  const now = nowIso();
  return Number(run('INSERT INTO job_queue(kind, payload, run_at, status, created_at, updated_at) VALUES (?,?,?,?,?,?)', kind, JSON.stringify(payload), runAt.toISOString(), 'pending', now, now).lastInsertRowid);
}

/** Atomically claims the oldest due pending job of a kind. */
export function claim(kind: string): JobRow | undefined {
  return db.transaction(() => {
    const j = one<JobRow>("SELECT * FROM job_queue WHERE kind = ? AND status = 'pending' AND run_at <= ? ORDER BY run_at, id LIMIT 1", kind, nowIso());
    if (!j) return undefined;
    run("UPDATE job_queue SET status = 'running', attempts = attempts + 1, updated_at = ? WHERE id = ?", nowIso(), j.id);
    return { ...j, status: 'running', attempts: j.attempts + 1 };
  })();
}
export const complete = (id: number): void => { run("UPDATE job_queue SET status = 'done', updated_at = ? WHERE id = ?", nowIso(), id); };

export const MAX_JOB_ATTEMPTS = 5;
/** Exponential backoff: 5, 10, 20, 40 minutes. Returns true when retries are exhausted. */
export function fail(job: JobRow, error: string): boolean {
  const exhausted = job.attempts >= MAX_JOB_ATTEMPTS;
  const next = new Date(Date.now() + 5 * 60_000 * 2 ** (job.attempts - 1)).toISOString();
  run('UPDATE job_queue SET status = ?, run_at = ?, last_error = ?, updated_at = ? WHERE id = ?', exhausted ? 'failed' : 'pending', next, error.slice(0, 500), nowIso(), job.id);
  return exhausted;
}

/** Recover jobs left "running" by a crash. */
export function recoverStuck(): void {
  run("UPDATE job_queue SET status = 'pending' WHERE status = 'running' AND updated_at < ?", new Date(Date.now() - 10 * 60_000).toISOString());
}

let busy = false;
export async function processGenerateJobs(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    for (let j = claim('generate_drafts'); j; j = claim('generate_drafts')) {
      try { await runGenerateJob(j); complete(j.id); } catch (e) { logger.error({ err: (e as Error).message }, 'generate job failed'); fail(j, (e as Error).message); }
    }
  } finally { busy = false; }
}
