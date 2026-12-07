import { recomputeMatches } from '../services/matcher.js';
import { refreshSignals } from '../services/sources/signals/index.js';
import { findRunning, runTask } from '../services/tasks.js';

export const isRefreshing = (): boolean => !!findRunning('signals_refresh');

/** Starts (or joins) a hiring-signal refresh and returns its task id. Used by the daily cron and the UI. */
export function signalTick(): string {
  return runTask('signals_refresh', 'Refreshing hiring signals', async (h) => {
    const r = await refreshSignals((d, t, m) => h.progress(d, t, m));
    h.message('Re-ranking people');
    await recomputeMatches();
    const errors = r.results.filter((x) => x.error);
    return { result: { total: r.total, failed: errors.length, errors: errors.slice(0, 10) }, summary: `${r.total} active tech job postings${errors.length ? ` (${errors.length} sources unavailable)` : ''}` };
  }, { singleton: true });
}
