// In-memory registry of long-running jobs so the UI can show progress bars on every page.
import { randomUUID } from 'node:crypto';
import { logger } from '../lib/logger.js';

export type TaskStatus = 'running' | 'done' | 'error';
export interface Task {
  id: string; kind: string; label: string; status: TaskStatus; total: number | null; done: number; message: string;
  summary?: string; error?: string; started_at: string; finished_at?: string; result?: unknown;
}
export interface TaskHandle {
  id: string;
  progress(done: number, total?: number | null, message?: string): void;
  message(m: string): void;
  finish(result?: unknown, summary?: string): void;
  fail(err: unknown): void;
}

const tasks = new Map<string, Task>();
const handles = new Map<string, TaskHandle>();

function prune(): void {
  const cutoff = Date.now() - 2 * 3600_000;
  for (const [id, t] of tasks) if (t.finished_at && new Date(t.finished_at).getTime() < cutoff) { tasks.delete(id); handles.delete(id); }
  if (tasks.size > 60) for (const [id, t] of [...tasks].sort((a, b) => a[1].started_at.localeCompare(b[1].started_at))) { if (t.finished_at && tasks.size > 60) { tasks.delete(id); handles.delete(id); } }
}

export function startTask(kind: string, label: string, total: number | null = null): TaskHandle {
  prune();
  const t: Task = { id: randomUUID(), kind, label, status: 'running', total, done: 0, message: 'Starting…', started_at: new Date().toISOString() };
  tasks.set(t.id, t);
  const h: TaskHandle = {
    id: t.id,
    progress(done, tot, message) { t.done = done; if (tot !== undefined) t.total = tot; if (message) t.message = message; },
    message(m) { t.message = m; },
    finish(result, summary) { t.status = 'done'; t.result = result; t.summary = summary ?? 'Done'; t.message = summary ?? 'Done'; if (t.total) t.done = t.total; t.finished_at = new Date().toISOString(); },
    fail(err) { t.status = 'error'; t.error = err instanceof Error ? err.message : String(err); t.message = t.error; t.finished_at = new Date().toISOString(); logger.warn({ kind, err: t.error }, 'task failed'); },
  };
  handles.set(t.id, h);
  return h;
}

export const getHandle = (id: string): TaskHandle | undefined => handles.get(id);
export const getTask = (id: string): Task | undefined => tasks.get(id);
export const findRunning = (kind: string): Task | undefined => [...tasks.values()].find((t) => t.kind === kind && t.status === 'running');
export const dismissTask = (id: string): void => { const t = tasks.get(id); if (t && t.status !== 'running') { tasks.delete(id); handles.delete(id); } };
/** Task list without heavy results, newest first. */
export function listTasks(kind?: string): Omit<Task, 'result'>[] {
  return [...tasks.values()].filter((t) => !kind || t.kind === kind).sort((a, b) => b.started_at.localeCompare(a.started_at)).map(({ result: _r, ...rest }) => rest);
}

/** Runs `fn` in the background and returns the task id immediately. With `singleton`, joins an already-running task of the same kind. */
export function runTask<T>(kind: string, label: string, fn: (h: TaskHandle) => Promise<{ result: T; summary: string }>, opts: { total?: number | null; singleton?: boolean } = {}): string {
  if (opts.singleton) { const r = findRunning(kind); if (r) return r.id; }
  const h = startTask(kind, label, opts.total ?? null);
  void fn(h).then((r) => h.finish(r.result, r.summary)).catch((e) => h.fail(e));
  return h.id;
}
