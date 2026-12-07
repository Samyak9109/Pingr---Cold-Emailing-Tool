import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, qs } from '../api/client';
import { useTasks } from '../hooks/useTasks';
import { useToast } from '../hooks/useToast';
import { Empty, ErrorBox, Spinner } from './ui';

interface HiringCompany {
  id: number; name: string; city: string | null; stage: string | null; careers_url: string | null; people_count: number; signal_count: number; matches_target: boolean;
  signals: { title: string; url: string; location: string | null; source: string }[];
  contacts: { email: string; context: string | null; source: string; source_url: string }[];
}

/** Companies that are hiring right now, even when Pingr knows nobody there yet. Everything shown comes from a real posting. */
export default function HiringTab() {
  const { toast } = useToast();
  const { watch, running } = useTasks();
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [query, setQuery] = useState('');
  const list = useQuery({ queryKey: ['hiring', onlyEmpty, query], queryFn: () => api<{ items: HiringCompany[] }>(`/hiring${qs({ only_without_people: onlyEmpty ? 1 : undefined, query })}`) });
  const refresh = useMutation({ mutationFn: () => api<{ task_id: string }>('/signals/refresh', { method: 'POST' }), onSuccess: (r) => watch(r.task_id), onError: (e: Error) => toast(e.message, 'error') });
  const discoverAll = useMutation({ mutationFn: () => api<{ task_id: string; companies: string[] }>('/hiring/discover', { body: { limit: 10 } }), onSuccess: (r) => { toast(`Searching ${r.companies.length} hiring companies for real contacts…`); watch(r.task_id); }, onError: (e: Error) => toast(e.message, 'error') });
  const discoverOne = useMutation({ mutationFn: (id: number) => api<{ task_id: string }>('/hiring/company', { body: { company_id: id } }), onSuccess: (r) => watch(r.task_id), onError: (e: Error) => toast(e.message, 'error') });
  const items = list.data?.items ?? [];
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center gap-2">
        <input className="input max-w-xs" aria-label="Search companies" placeholder="Search companies" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} />Only where I know nobody yet</label>
        <div className="ml-auto flex gap-2">
          <button className="btn" onClick={() => refresh.mutate()} disabled={running('signals_refresh')}>Refresh hiring signals</button>
          <button className="btn btn-primary" onClick={() => discoverAll.mutate()} disabled={running('discovery')}>Find people at hiring companies</button>
        </div>
      </div>
      <p className="text-xs text-ink-soft">Every job below links to its real posting. People are only added from public GitHub profiles and company team pages, with the source saved. Contact emails appear only if they are written in the posting itself.</p>
      {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !items.length ? <Empty title="No hiring signals yet">Click <b>Refresh hiring signals</b>. It reads public job boards and takes a few minutes; progress shows at the top.</Empty> : items.map((c) => (
        <div key={c.id} className="card">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><div className="flex items-center gap-2"><span className="font-semibold">{c.name}</span>{c.matches_target && <span className="badge bg-green-100 text-ok">matches your target roles</span>}</div>
              <div className="text-xs text-ink-soft">{[c.city, c.stage].filter(Boolean).join(' · ')} · {c.signal_count} open tech role{c.signal_count === 1 ? '' : 's'} · {c.people_count ? `${c.people_count} people known` : 'no people known yet'}</div></div>
            <div className="flex gap-2">{c.careers_url && <a className="btn" href={c.careers_url} target="_blank" rel="noreferrer noopener">Careers page</a>}<button className="btn" onClick={() => discoverOne.mutate(c.id)} disabled={running('discovery')}>Find people here</button></div>
          </div>
          <ul className="mt-2 space-y-1 text-sm">{c.signals.slice(0, 5).map((s) => <li key={s.url}><a className="text-brand-600 underline" href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a><span className="text-ink-mute"> {s.location ? `· ${s.location} ` : ''}· via {s.source}</span></li>)}</ul>
          {c.contacts.length > 0 && <div className="mt-2 rounded-lg bg-amber-50 p-2 text-sm"><span className="label">Contact written in the posting</span>{c.contacts.map((ct) => <div key={ct.email}><b>{ct.email}</b> <a className="text-brand-600 underline" href={ct.source_url} target="_blank" rel="noreferrer noopener">see posting</a>{ct.context && <div className="text-xs text-ink-soft">“…{ct.context}…”</div>}</div>)}<div className="mt-1 text-xs text-ink-soft">Shared inboxes are not people. Use for applying, or add it to a person via Import CSV.</div></div>}
        </div>
      ))}
    </div>
  );
}
