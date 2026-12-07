import { useTasks, type Task } from '../hooks/useTasks';

function Bar({ t, onClose }: { t: Task; onClose: () => void }) {
  const determinate = t.total !== null && t.total > 0;
  const pct = determinate ? Math.min(100, Math.round((t.done / t.total!) * 100)) : 0;
  const failed = t.status === 'error';
  return (
    <div className={`rounded-lg border px-3 py-2 ${failed ? 'border-bad/40 bg-red-50' : 'border-brand-200 bg-brand-50'}`} role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-3 text-sm">
        <div className="min-w-0"><span className="font-semibold">{t.label}</span><span className="ml-2 truncate text-ink-soft">{failed ? t.error : t.message}</span></div>
        <div className="flex shrink-0 items-center gap-2 text-xs text-ink-soft">{t.status === 'running' && determinate && <span>{pct}%</span>}{t.status !== 'running' && <button className="btn px-2 py-0.5" onClick={onClose} aria-label="Dismiss">✕</button>}</div>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white" aria-hidden>
        {t.status === 'running' && !determinate && <div className="h-full w-1/4 animate-indeterminate rounded-full bg-brand-500" />}
        {t.status === 'running' && determinate && <div className="relative h-full overflow-hidden rounded-full bg-brand-500 transition-all duration-500" style={{ width: `${Math.max(pct, 6)}%` }}><div className="absolute inset-y-0 w-1/3 animate-indeterminate bg-white/40" /></div>}
        {t.status === 'done' && <div className="h-full w-full rounded-full bg-ok" />}
        {failed && <div className="h-full w-full rounded-full bg-bad" />}
      </div>
    </div>
  );
}

/** Global progress bars. Shown under the nav on every page for anything that is thinking or searching. */
export default function TaskBar() {
  const { tasks, dismiss } = useTasks();
  const recent = tasks.filter((t) => t.status === 'running' || (t.status === 'error') || (t.finished_at && Date.now() - new Date(t.finished_at).getTime() < 8000));
  if (!recent.length) return null;
  return <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 pb-3">{recent.slice(0, 4).map((t) => <Bar key={t.id} t={t} onClose={() => dismiss(t.id)} />)}</div>;
}
