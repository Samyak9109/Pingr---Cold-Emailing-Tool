import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs, uploadFile } from '../api/client';
import { Drawer, Empty, EmailBadge, ErrorBox, Initials, PageHeader, Spinner } from '../components/ui';
import HiringTab from '../components/HiringTab';
import { useTasks } from '../hooks/useTasks';
import { useToast } from '../hooks/useToast';
import type { MatchRow } from '../types';

const CONN = ['college', 'past_company', 'skills', 'city', 'hometown', 'github', 'hobby'];
const CATS = ['engineer', 'eng_manager', 'founder_cto', 'recruiter'];

export default function People() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [f, setF] = useState({ query: '', company_id: '', city: '', role_category: '', verified: false, connection_type: '', hiring: false });
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<MatchRow | null>(null);
  const [tab, setTab] = useState<'ranked' | 'hiring'>('ranked');
  const csv = useRef<HTMLInputElement>(null);

  const params = { ...f, verified: f.verified ? 1 : undefined, hiring: f.hiring ? 1 : undefined, page, pageSize: 50 };
  const list = useQuery({ queryKey: ['match', params], queryFn: () => api<{ total: number; items: MatchRow[] }>(`/match${qs(params)}`) });
  const facets = useQuery({ queryKey: ['facets'], queryFn: () => api<{ companies: { id: number; name: string }[]; cities: string[] }>('/match/facets') });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['match'] }); qc.invalidateQueries({ queryKey: ['facets'] }); };

  const { watch, running } = useTasks();
  const act = useMutation({
    mutationFn: async (kind: 'recompute' | 'signals' | 'github' | 'teams') => {
      if (kind === 'recompute') { await api('/match/recompute', { method: 'POST' }); return null; }
      const url = { signals: '/signals/refresh', github: '/sources/github/sync', teams: '/sources/teams/sync' }[kind];
      return (await api<{ task_id: string }>(url, { method: 'POST', body: {} })).task_id;
    },
    onSuccess: (id) => { if (id) watch(id); else { toast('Re-ranked'); refresh(); } },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const imp = useMutation({
    mutationFn: (file: File) => uploadFile<{ created: number; updated: number; skipped: number; errors: { row: number; message: string }[] }>('/people/import', file),
    onSuccess: (r) => { toast(`Imported ${r.created} new, ${r.updated} updated, ${r.skipped} skipped`); refresh(); },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const gen = useMutation({
    mutationFn: () => api<{ task_id: string }>('/drafts/generate', { body: { person_ids: [...sel] } }),
    onSuccess: (r) => { watch(r.task_id); toast('Writing drafts in the background. You can keep browsing'); nav('/app/drafts'); },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const items = list.data?.items ?? [];
  const toggle = (id: number) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const set = (k: string, v: string | boolean) => { setF((x) => ({ ...x, [k]: v })); setPage(1); };

  return (
    <div>
      <PageHeader title={list.data ? `${list.data.total} people ranked for you` : 'People'} sub="Ranked by relevance and what you share."
        actions={<>
          <button className="btn" onClick={() => act.mutate('recompute')} disabled={act.isPending}>Re-rank</button>
          <button className="btn" onClick={() => act.mutate('signals')} disabled={running('signals_refresh')}>Refresh hiring signals</button>
          <button className="btn" onClick={() => act.mutate('github')} disabled={running('github_sync')}>Sync GitHub</button>
          <button className="btn" onClick={() => act.mutate('teams')} disabled={running('team_sync')}>Sync team pages</button>
          <button className="btn" onClick={() => csv.current?.click()}>Import CSV</button>
          <input ref={csv} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const x = e.target.files?.[0]; if (x) imp.mutate(x); e.target.value = ''; }} />
          <button className="btn btn-primary" disabled={!sel.size || gen.isPending || running('drafts')} onClick={() => gen.mutate()}>{running('drafts') ? 'Drafting…' : `Generate drafts (${sel.size})`}</button>
        </>} />
      <div className="mb-3 flex gap-1" role="tablist">{([['ranked', 'Ranked people'], ['hiring', 'Hiring now']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 text-sm font-medium ${tab === k ? 'bg-brand-600 text-white' : 'bg-white text-ink-soft hover:bg-surface-alt'}`}>{l}</button>)}</div>
      {tab === 'hiring' ? <HiringTab /> : <>
      <div className="card mb-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <input className="input" placeholder="Search…" aria-label="Search" value={f.query} onChange={(e) => set('query', e.target.value)} />
        <select className="input" aria-label="Company" value={f.company_id} onChange={(e) => set('company_id', e.target.value)}><option value="">All companies</option>{facets.data?.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select className="input" aria-label="City" value={f.city} onChange={(e) => set('city', e.target.value)}><option value="">All cities</option>{facets.data?.cities.map((c) => <option key={c}>{c}</option>)}</select>
        <select className="input" aria-label="Role category" value={f.role_category} onChange={(e) => set('role_category', e.target.value)}><option value="">All roles</option>{CATS.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}</select>
        <select className="input" aria-label="Connection type" value={f.connection_type} onChange={(e) => set('connection_type', e.target.value)}><option value="">Any connection</option>{CONN.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}</select>
        <div className="flex items-center gap-3 text-sm"><label className="flex items-center gap-1"><input type="checkbox" checked={f.verified} onChange={(e) => set('verified', e.target.checked)} />Verified email</label><label className="flex items-center gap-1"><input type="checkbox" checked={f.hiring} onChange={(e) => set('hiring', e.target.checked)} />Hiring</label></div>
      </div>
      {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !items.length ? (
        <Empty title="No people yet">Complete onboarding, then use <b>Sync GitHub</b>, <b>Sync team pages</b> or <b>Import CSV</b> to add people. Click <b>Re-rank</b> afterwards.</Empty>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="min-w-full divide-y divide-surface-line">
            <thead><tr><th className="th w-8"><input type="checkbox" aria-label="Select all on page" checked={items.every((i) => sel.has(i.person_id))} onChange={(e) => setSel((s) => { const n = new Set(s); items.forEach((i) => (e.target.checked ? n.add(i.person_id) : n.delete(i.person_id))); return n; })} /></th><th className="th">#</th><th className="th">Person</th><th className="th">Role</th><th className="th">Company</th><th className="th">Location</th><th className="th">Connection</th><th className="th">Email</th><th className="th">Hiring</th></tr></thead>
            <tbody className="divide-y divide-surface-line">
              {items.map((r) => (
                <tr key={r.person_id} className="cursor-pointer hover:bg-surface-alt" onClick={() => setOpen(r)}>
                  <td className="td" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${r.full_name}`} checked={sel.has(r.person_id)} onChange={() => toggle(r.person_id)} /></td>
                  <td className="td text-ink-soft">{r.rank}</td>
                  <td className="td"><div className="flex items-center gap-2"><Initials name={r.full_name} /><span className="font-medium">{r.full_name}</span></div></td>
                  <td className="td">{r.role_title ?? <span className="text-ink-mute">{r.role_category.replace('_', ' ')}</span>}</td>
                  <td className="td">{r.company_name}</td>
                  <td className="td">{r.location ?? '–'}</td>
                  <td className="td">{r.top_reason ? <span className="chip">{r.top_reason}</span> : <span className="text-ink-mute">none yet</span>}</td>
                  <td className="td"><EmailBadge status={r.email_status} /></td>
                  <td className="td">{r.hiring_count > 0 ? <span className="badge bg-green-100 text-ok" title={r.hiring_title ?? ''}>Hiring · {r.hiring_count}</span> : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && list.data.total > 50 && <div className="mt-3 flex items-center justify-center gap-3 text-sm"><button className="btn" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>Page {page} of {Math.ceil(list.data.total / 50)}<button className="btn" disabled={page * 50 >= list.data.total} onClick={() => setPage(page + 1)}>Next</button></div>}
      </>}
      <PersonPanel row={open} onClose={() => setOpen(null)} onChanged={refresh} />
    </div>
  );
}

function PersonPanel({ row, onClose, onChanged }: { row: MatchRow | null; onClose: () => void; onChanged: () => void }) {
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const find = useMutation({ mutationFn: () => api<any>('/emails/find', { body: { person_id: row!.person_id } }), onSuccess: (r) => { toast(r.kept_existing ? 'Kept the existing address' : r.selected ? `Guessed ${r.selected} (unconfirmed). Candidates: ${r.candidates.slice(0, 3).join(', ')}` : 'No candidates (company has no domain)'); onChanged(); }, onError: (e: Error) => toast(e.message, 'error') });
  const verify = useMutation({ mutationFn: () => api<any>('/emails/verify', { body: { person_id: row!.person_id } }), onSuccess: (r) => { toast(`${r.status}: ${r.reasons.join('; ')}`); onChanged(); }, onError: (e: Error) => toast(e.message, 'error') });
  const patch = useMutation({ mutationFn: (b: Record<string, unknown>) => api(`/people/${row!.person_id}`, { method: 'PATCH', body: b }), onSuccess: () => { toast('Saved'); onChanged(); }, onError: (e: Error) => toast(e.message, 'error') });
  if (!row) return null;
  return (
    <Drawer open onClose={onClose} title={row.full_name}>
      <div className="space-y-4 text-sm">
        <div><div className="font-medium">{row.role_title ?? row.role_category}</div><div className="text-ink-soft">{row.company_name}{row.company_stage ? ` · ${row.company_stage}` : ''} · {row.location ?? 'Location unknown'}</div></div>
        <div><span className="label">Why they ranked #{row.rank}</span><ul className="space-y-1">{row.reasons.map((r, i) => <li key={i} className="flex justify-between"><span>{r.label}</span><span className="text-ink-mute">+{r.weight}</span></li>)}{!row.reasons.length && <li className="text-ink-mute">No shared connections found yet.</li>}</ul></div>
        {row.hiring_title && <div><span className="label">Hiring signal</span><a className="text-brand-600 underline" href={row.hiring_url ?? '#'} target="_blank" rel="noreferrer noopener">{row.hiring_title}</a></div>}
        <div><span className="label">Email</span><div className="flex items-center gap-2"><span>{row.email ?? 'none'}</span><EmailBadge status={row.email_status} /></div>
          <div className="mt-2 flex gap-2"><input className="input" aria-label="Set email" placeholder="Enter an address" value={email} onChange={(e) => setEmail(e.target.value)} /><button className="btn" disabled={!email} onClick={() => patch.mutate({ email })}>Set</button></div>
          <div className="mt-2 flex gap-2"><button className="btn" onClick={() => find.mutate()} disabled={find.isPending}>Find email</button><button className="btn" onClick={() => verify.mutate()} disabled={!row.email || verify.isPending}>Verify</button></div></div>
        <div><span className="label">Source</span>{row.source_url ? <a className="text-brand-600 underline" href={row.source_url} target="_blank" rel="noreferrer noopener">{row.source}</a> : row.source}{row.github_url && <> · <a className="text-brand-600 underline" href={row.github_url} target="_blank" rel="noreferrer noopener">GitHub</a></>}</div>
        {row.bio && <p className="text-ink-soft">{row.bio}</p>}
        <button className="btn btn-danger" onClick={() => { patch.mutate({ do_not_contact: true }); onClose(); }}>Mark do-not-contact</button>
      </div>
    </Drawer>
  );
}
