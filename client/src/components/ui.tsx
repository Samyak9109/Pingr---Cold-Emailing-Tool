import type { ReactNode } from 'react';

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return <div className="flex items-center gap-2 p-6 text-sm text-ink-soft" role="status"><span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />{label}</div>;
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="card text-center"><p className="font-semibold">{title}</p><div className="mt-1 text-sm text-ink-soft">{children}</div></div>;
}
export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="card border-bad/40 bg-red-50 text-sm text-bad" role="alert">
      {(error as Error)?.message ?? 'Something went wrong'}
      {retry && <button className="btn ml-3" onClick={retry}>Retry</button>}
    </div>
  );
}
export function PageHeader({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div><h1 className="text-xl font-bold">{title}</h1>{sub && <p className="text-sm text-ink-soft">{sub}</p>}</div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

const EMAIL_STYLE: Record<string, string> = { verified: 'bg-green-100 text-ok', guessed: 'bg-amber-100 text-warn', risky: 'bg-orange-100 text-warn', invalid: 'bg-red-100 text-bad', unknown: 'bg-slate-100 text-ink-soft' };
export const EmailBadge = ({ status }: { status: string }) => <span className={`badge ${EMAIL_STYLE[status] ?? EMAIL_STYLE.unknown}`}>{status}</span>;
export const Initials = ({ name }: { name: string }) => (
  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700" aria-hidden>{name.split(' ').slice(0, 2).map((p) => p[0]).join('').toUpperCase()}</span>
);
export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside className="h-full w-full max-w-md overflow-y-auto bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">{title}</h2><button className="btn" onClick={onClose} aria-label="Close">✕</button></div>
        {children}
      </aside>
    </div>
  );
}
export function Chips({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {value.map((s) => <span key={s} className="chip">{s}<button type="button" aria-label={`Remove ${s}`} onClick={() => onChange(value.filter((x) => x !== s))}>×</button></span>)}
      </div>
      <input className="input" placeholder={placeholder ?? 'Type and press Enter'} onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ',') {
          e.preventDefault();
          const v = (e.currentTarget.value ?? '').trim();
          if (v && !value.includes(v)) onChange([...value, v]);
          e.currentTarget.value = '';
        }
      }} />
    </div>
  );
}
export const fmtDate = (s: string | null | undefined) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '–');
