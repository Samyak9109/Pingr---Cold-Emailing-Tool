import { DndContext, useDraggable, useDroppable, type DragEndEvent } from '@dnd-kit/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, qs } from '../api/client';
import { Drawer, Empty, ErrorBox, PageHeader, Spinner, fmtDate } from '../components/ui';
import { useToast } from '../hooks/useToast';
import { STATUS_LABEL, type Outreach, type OutreachEvent, type OutreachStatus } from '../types';

const COLUMNS: { key: string; label: string; target: OutreachStatus; statuses: OutreachStatus[] }[] = [
  { key: 'drafted', label: 'Drafted', target: 'drafted', statuses: ['drafted', 'approved'] },
  { key: 'scheduled', label: 'Scheduled', target: 'scheduled', statuses: ['scheduled'] },
  { key: 'sent', label: 'Sent', target: 'sent', statuses: ['sent'] },
  { key: 'replied', label: 'Replied', target: 'replied', statuses: ['replied'] },
  { key: 'call_booked', label: 'Call booked', target: 'call_booked', statuses: ['call_booked'] },
  { key: 'call_done', label: 'Call done', target: 'call_done', statuses: ['call_done'] },
  { key: 'thanked', label: 'Thanked', target: 'thanked', statuses: ['thanked'] },
  { key: 'closed', label: 'Closed', target: 'closed', statuses: ['closed', 'bounced', 'no_response', 'declined'] },
];

function Card({ o, onOpen }: { o: Outreach; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: String(o.id) });
  const due = o.status === 'sent' && (o.pending_followup_drafts > 0 || (o.followup_due_at && new Date(o.followup_due_at) <= new Date()));
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} onDoubleClick={onOpen}
      style={{ transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined, opacity: isDragging ? 0.6 : 1 }}
      className="cursor-grab rounded-lg border border-surface-line bg-white p-2.5 text-sm shadow-sm">
      <div className="flex items-start justify-between gap-1"><span className="font-medium">{o.full_name}</span><button className="text-xs text-brand-600 underline" onPointerDown={(e) => e.stopPropagation()} onClick={onOpen}>open</button></div>
      <div className="text-xs text-ink-soft">{o.company_name}</div>
      {o.top_reason && <div className="chip mt-1.5 max-w-full truncate">{o.top_reason}</div>}
      <div className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-ink-mute">
        <span>{fmtDate(o.last_activity)}</span>{o.attempt_no > 0 && <span className="badge bg-slate-100">#{o.attempt_no}</span>}
        {['bounced', 'no_response', 'declined'].includes(o.status) && <span className="badge bg-red-100 text-bad">{STATUS_LABEL[o.status]}</span>}
        {due && <span className="badge bg-amber-100 text-warn">follow-up due</span>}
      </div>
    </div>
  );
}
function Column({ col, items, onOpen }: { col: (typeof COLUMNS)[number]; items: Outreach[]; onOpen: (o: Outreach) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: col.key });
  return (
    <div ref={setNodeRef} className={`flex w-56 shrink-0 flex-col rounded-xl p-2 ${isOver ? 'bg-brand-50' : 'bg-slate-100'}`}>
      <div className="mb-2 flex justify-between px-1 text-xs font-semibold uppercase tracking-wide text-ink-soft"><span>{col.label}</span><span>{items.length}</span></div>
      <div className="flex min-h-[8rem] flex-col gap-2">{items.map((o) => <Card key={o.id} o={o} onOpen={() => onOpen(o)} />)}</div>
    </div>
  );
}

export default function Tracker() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [view, setView] = useState<'board' | 'list'>('board');
  const [f, setF] = useState({ status: '', search: '', connection_type: '', role_category: '', from: '', to: '', sort: 'updated' });
  const [open, setOpen] = useState<Outreach | null>(null);
  const key = ['outreach', f];
  const list = useQuery({ queryKey: key, queryFn: () => api<{ items: Outreach[] }>(`/outreach${qs(f)}`), refetchInterval: 20000 });
  const items = list.data?.items ?? [];

  const move = useMutation({
    mutationFn: (v: { id: number; status: OutreachStatus }) => api(`/outreach/${v.id}`, { method: 'PATCH', body: { status: v.status } }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['outreach'] });
      const prev = qc.getQueryData<{ items: Outreach[] }>(key);
      qc.setQueryData<{ items: Outreach[] }>(key, (d) => d && { items: d.items.map((o) => (o.id === v.id ? { ...o, status: v.status } : o)) });
      return { prev };
    },
    onError: (e: Error, _v, ctx) => { if (ctx?.prev) qc.setQueryData(key, ctx.prev); toast(e.message, 'error'); },
    onSettled: () => { qc.invalidateQueries({ queryKey: ['outreach'] }); qc.invalidateQueries({ queryKey: ['digest'] }); },
  });
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over) return;
    const col = COLUMNS.find((c) => c.key === e.over!.id); const o = items.find((x) => String(x.id) === e.active.id);
    if (!col || !o || col.statuses.includes(o.status)) return;
    move.mutate({ id: o.id, status: col.target });
  };

  const filters = (
    <div className="card mb-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
      <input className="input" placeholder="Search person or company" aria-label="Search" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} />
      <select className="input" aria-label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">All statuses</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select className="input" aria-label="Connection" value={f.connection_type} onChange={(e) => setF({ ...f, connection_type: e.target.value })}><option value="">Any connection</option>{['college', 'past_company', 'skills', 'city', 'hometown', 'github', 'hobby'].map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}</select>
      <select className="input" aria-label="Role" value={f.role_category} onChange={(e) => setF({ ...f, role_category: e.target.value })}><option value="">Any role</option>{['engineer', 'eng_manager', 'founder_cto', 'recruiter'].map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}</select>
      <input type="date" className="input" aria-label="From" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
      <input type="date" className="input" aria-label="To" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
      <select className="input" aria-label="Sort" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })}><option value="updated">Recently updated</option><option value="sent">Sent date</option><option value="company">Company</option><option value="person">Person</option><option value="status">Status</option></select>
    </div>
  );

  return (
    <div>
      <PageHeader title="Tracker" sub="Drag cards between columns. Replies and bounces update automatically."
        actions={<><div className="flex rounded-lg border border-surface-line bg-white p-0.5">{(['board', 'list'] as const).map((v) => <button key={v} className={`rounded-md px-3 py-1 text-sm capitalize ${view === v ? 'bg-brand-600 text-white' : ''}`} onClick={() => setView(v)}>{v}</button>)}</div>
          <a className="btn" href={`/api/outreach/export.csv${qs(f)}`}>Export CSV</a></>} />
      {filters}
      {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={list.error} retry={() => list.refetch()} /> : !items.length ? <Empty title="Nothing in your pipeline yet">Generate and approve drafts to see people here.</Empty> : view === 'board' ? (
        <DndContext onDragEnd={onDragEnd}><div className="flex gap-3 overflow-x-auto pb-3">{COLUMNS.map((c) => <Column key={c.key} col={c} items={items.filter((o) => c.statuses.includes(o.status))} onOpen={setOpen} />)}</div></DndContext>
      ) : (
        <div className="card overflow-x-auto p-0"><table className="min-w-full divide-y divide-surface-line"><thead><tr>{['Person', 'Company', 'Status', 'Connection', 'Sent', 'Replied', 'Attempt'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-surface-line">{items.map((o) => <tr key={o.id} className="cursor-pointer hover:bg-surface-alt" onClick={() => setOpen(o)}><td className="td font-medium">{o.full_name}</td><td className="td">{o.company_name}</td><td className="td"><span className="badge bg-brand-50 text-brand-700">{STATUS_LABEL[o.status]}</span></td><td className="td">{o.top_reason ?? '–'}</td><td className="td">{fmtDate(o.sent_at)}</td><td className="td">{fmtDate(o.replied_at)}</td><td className="td">{o.attempt_no}</td></tr>)}</tbody></table></div>
      )}
      <Detail o={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function Detail({ o, onClose }: { o: Outreach | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [notes, setNotes] = useState('');
  const [call, setCall] = useState('');
  const first = useRef(true);
  const events = useQuery({ queryKey: ['events', o?.id], enabled: !!o, queryFn: () => api<{ items: OutreachEvent[] }>(`/outreach/${o!.id}/events`) });
  useEffect(() => { setNotes(o?.notes ?? ''); setCall(o?.call_at ? new Date(o.call_at).toISOString().slice(0, 16) : ''); first.current = true; }, [o?.id]);
  const patch = useMutation({
    mutationFn: (b: Record<string, unknown>) => api(`/outreach/${o!.id}`, { method: 'PATCH', body: b }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['outreach'] }); qc.invalidateQueries({ queryKey: ['events', o?.id] }); qc.invalidateQueries({ queryKey: ['digest'] }); },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  useEffect(() => { // notes autosave
    if (!o) return; if (first.current) { first.current = false; return; }
    const t = setTimeout(() => patch.mutate({ notes }), 800); return () => clearTimeout(t);
  }, [notes]); // eslint-disable-line react-hooks/exhaustive-deps
  const draft = useMutation({ mutationFn: (kind: 'followup' | 'thankyou') => api(`/outreach/${o!.id}/draft`, { body: { kind } }), onSuccess: () => { toast('Draft created. Review it on the Drafts page'); qc.invalidateQueries({ queryKey: ['drafts'] }); qc.invalidateQueries({ queryKey: ['usage'] }); }, onError: (e: Error) => toast(e.message, 'error') });
  if (!o) return null;
  return (
    <Drawer open onClose={onClose} title={o.full_name}>
      <div className="space-y-4 text-sm">
        <div className="text-ink-soft">{o.role_title ?? o.role_category} · {o.company_name} · <span className="badge bg-brand-50 text-brand-700">{STATUS_LABEL[o.status]}</span></div>
        {o.top_reason && <span className="chip">{o.top_reason}</span>}
        <div><label className="label" htmlFor="notes">Notes (autosaved)</label><textarea id="notes" className="input h-24" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <div><label className="label" htmlFor="call">Call date and time</label>
          <div className="flex gap-2"><input id="call" type="datetime-local" className="input" value={call} onChange={(e) => setCall(e.target.value)} /><button className="btn" disabled={!call} onClick={() => patch.mutate({ call_at: new Date(call).toISOString() })}>Set</button></div>
          {o.call_at && <a className="mt-1 inline-block text-brand-600 underline" href={`/api/outreach/${o.id}/ics`}>Download .ics</a>}</div>
        <div className="flex flex-wrap gap-2">
          {o.status === 'call_booked' && <button className="btn btn-primary" onClick={() => patch.mutate({ status: 'call_done' })}>Mark call done</button>}
          {o.status === 'call_done' && <button className="btn" onClick={() => patch.mutate({ status: 'thanked' })}>Mark thanked</button>}
          {['call_booked', 'call_done', 'thanked'].includes(o.status) && <button className="btn" onClick={() => draft.mutate('thankyou')}>Draft thank-you</button>}
          {o.status === 'sent' && <button className="btn" onClick={() => draft.mutate('followup')}>Draft follow-up now</button>}
          {['sent', 'replied'].includes(o.status) && <button className="btn" onClick={() => patch.mutate({ status: 'declined' })}>They declined</button>}
        </div>
        <div><span className="label">Timeline</span>
          {events.isLoading ? <Spinner /> : <ol className="space-y-2 border-l-2 border-surface-line pl-3">{events.data?.items.map((e) => <li key={e.id}><span className="font-medium capitalize">{e.type.replace('_', ' ')}</span> <span className="text-ink-mute">{fmtDate(e.created_at)}</span>{typeof e.meta.text === 'string' && <div className="text-ink-soft">{e.meta.text}</div>}{typeof e.meta.error === 'string' && <div className="text-bad">{e.meta.error}</div>}</li>)}</ol>}</div>
      </div>
    </Drawer>
  );
}
