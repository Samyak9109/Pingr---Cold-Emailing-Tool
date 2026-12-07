import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, qs } from '../api/client';
import { Empty, EmailBadge, ErrorBox, PageHeader, Spinner } from '../components/ui';
import { useToast } from '../hooks/useToast';
import type { Draft, Usage } from '../types';

export default function Drafts() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [kind, setKind] = useState('');
  const [selId, setSelId] = useState<number | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [attach, setAttach] = useState(true);
  const [confirm, setConfirm] = useState<Set<number>>(new Set());
  const [startAt, setStartAt] = useState('');

  const list = useQuery({ queryKey: ['drafts', kind], queryFn: () => api<{ items: Draft[] }>(`/drafts${qs({ kind })}`) });
  const usage = useQuery({ queryKey: ['usage'], queryFn: () => api<Usage>('/usage') });
  const items = list.data?.items ?? [];
  const cur = useMemo(() => items.find((d) => d.id === selId) ?? null, [items, selId]);
  useEffect(() => { if (!selId && items.length) setSelId(items[0]!.id); }, [items, selId]);
  useEffect(() => { if (cur) { setSubject(cur.subject); setBody(cur.body); setAttach(!!cur.attach_resume); } }, [cur?.id]);
  const dirty = !!cur && (subject !== cur.subject || body !== cur.body || attach !== !!cur.attach_resume);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['drafts'] }); qc.invalidateQueries({ queryKey: ['usage'] }); qc.invalidateQueries({ queryKey: ['digest'] }); qc.invalidateQueries({ queryKey: ['outreach'] }); };
  const onErr = (e: Error) => toast(e.message, 'error');

  const save = useMutation({ mutationFn: () => api(`/drafts/${cur!.id}`, { method: 'PUT', body: { subject, body, attach_resume: attach } }), onSuccess: () => { toast('Saved'); refresh(); }, onError: onErr });
  const approve = useMutation({
    mutationFn: async () => { if (dirty) await api(`/drafts/${cur!.id}`, { method: 'PUT', body: { subject, body, attach_resume: attach } }); return api(`/drafts/${cur!.id}/approve`, { method: 'POST' }); },
    onSuccess: () => { toast('Approved'); refresh(); const i = items.findIndex((d) => d.id === cur!.id); const next = items.slice(i + 1).find((d) => d.status !== 'approved'); if (next) setSelId(next.id); }, onError: onErr,
  });
  const regen = useMutation({ mutationFn: () => api(`/drafts/${cur!.id}/regenerate`, { method: 'POST' }), onSuccess: () => { toast('Regenerated (counts toward your quota)'); refresh(); }, onError: onErr });
  const discard = useMutation({ mutationFn: () => api(`/drafts/${cur!.id}/discard`, { method: 'POST' }), onSuccess: () => { toast('Discarded'); setSelId(null); refresh(); }, onError: onErr });

  const ready = items.filter((d) => d.status === 'approved' && d.kind !== 'thankyou' && ['approved', 'sent', 'no_response'].includes(d.outreach_status ?? ''));
  const needsConfirm = (d: Draft) => ['guessed', 'risky', 'unknown'].includes(d.email_status) && !d.email_confirmed;
  const schedule = useMutation({
    mutationFn: () => api<{ results: { outreach_id: number; ok: boolean; error?: string }[] }>('/outreach/schedule', { body: { outreach_ids: ready.map((d) => d.outreach_id), confirmed_person_ids: ready.filter((d) => confirm.has(d.person_id)).map((d) => d.person_id), start_at: startAt ? new Date(startAt).toISOString() : undefined } }),
    onSuccess: (r) => { const ok = r.results.filter((x) => x.ok).length; const bad = r.results.filter((x) => !x.ok); toast(`${ok} scheduled${bad.length ? `. ${bad[0]!.error}` : ''}`, bad.length && !ok ? 'error' : 'ok'); refresh(); }, onError: onErr,
  });
  const setEmail = useMutation({ mutationFn: (v: { person_id: number; email: string }) => api(`/people/${v.person_id}`, { method: 'PATCH', body: { email: v.email } }), onSuccess: () => { toast('Email updated'); refresh(); }, onError: onErr });

  const move = useCallback((dir: 1 | -1) => { const i = items.findIndex((d) => d.id === selId); const n = items[Math.min(items.length - 1, Math.max(0, i + dir))]; if (n) setSelId(n.id); }, [items, selId]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || e.metaKey || e.ctrlKey) return;
      if (e.key === 'j') move(1); else if (e.key === 'k') move(-1); else if (e.key === 'a' && cur && cur.status !== 'approved') approve.mutate();
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [move, cur, approve]);

  if (list.isLoading) return <Spinner />;
  if (list.error) return <ErrorBox error={list.error} retry={() => list.refetch()} />;
  const u = usage.data;
  const wc = body.trim().split(/\s+/).filter(Boolean).length;
  return (
    <div>
      <PageHeader title="Drafts" sub="Review and edit every email. Nothing sends until you approve it. Keys: J/K move, A approve."
        actions={<>
          <select className="input w-auto" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All drafts</option><option value="first">First emails</option><option value="followup">Follow-ups</option><option value="thankyou">Thank-yous</option></select>
          {u && <div className="card px-3 py-1.5 text-xs" title="Regenerations count too">Quota: {u.week.used}/{u.week.limit} this week · {u.month.used}/{u.month.limit} this month</div>}
        </>} />
      {!items.length ? <Empty title="No drafts yet">Select people on the <b>People</b> page and click “Generate drafts”.</Empty> : (
        <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
          <div className="card max-h-[70vh] overflow-y-auto p-0" role="listbox" aria-label="Drafts">
            {items.map((d) => (
              <button key={d.id} role="option" aria-selected={d.id === selId} onClick={() => setSelId(d.id)} className={`block w-full border-b border-surface-line px-3 py-2 text-left hover:bg-surface-alt ${d.id === selId ? 'bg-brand-50' : ''}`}>
                <div className="flex items-center justify-between"><span className="font-medium">{d.full_name}</span><span className={`badge ${d.status === 'approved' ? 'bg-green-100 text-ok' : 'bg-slate-100 text-ink-soft'}`}>{d.status}</span></div>
                <div className="text-xs text-ink-soft">{d.company_name} · {d.kind}</div>
              </button>
            ))}
          </div>
          {cur && (
            <div className="space-y-3">
              <div className="card text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><span className="font-semibold">{cur.full_name}</span> · {cur.role_title ?? ''} · {cur.company_name}</div><div className="flex items-center gap-2">{cur.email ?? 'no email'} <EmailBadge status={cur.email_status} /></div></div>
                {cur.top_reason && <div className="mt-1 text-ink-soft">Connection: <span className="chip">{cur.top_reason}</span></div>}
                {cur.hiring_title && <div className="mt-1 text-ink-soft">Hiring: {cur.hiring_title}</div>}
              </div>
              <div className="card space-y-3">
                <div><label className="label" htmlFor="subj">Subject</label><input id="subj" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
                <div><label className="label" htmlFor="body">Body <span className="font-normal normal-case text-ink-mute">({wc} words · an opt-out line is added when sending)</span></label><textarea id="body" className="input h-64 font-mono" value={body} onChange={(e) => setBody(e.target.value)} /></div>
                {cur.kind === 'first' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />Attach my resume</label>}
                <div className="flex flex-wrap gap-2">
                  <button className="btn" onClick={() => save.mutate()} disabled={!dirty || save.isPending}>Save</button>
                  <button className="btn" onClick={() => regen.mutate()} disabled={regen.isPending}>{regen.isPending ? 'Regenerating…' : 'Regenerate'}</button>
                  <button className="btn btn-primary" onClick={() => approve.mutate()} disabled={approve.isPending || (cur.status === 'approved' && !dirty)}>{cur.status === 'approved' && !dirty ? 'Approved ✔' : 'Approve'}</button>
                  {cur.kind === 'thankyou' && <button className="btn" onClick={() => { navigator.clipboard.writeText(`${subject}\n\n${body}`); toast('Copied. Send it from your mail app, then mark “Thanked” in the Tracker'); }}>Copy</button>}
                  <button className="btn btn-danger ml-auto" onClick={() => discard.mutate()}>Discard</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      {ready.length > 0 && (
        <div className="card mt-4">
          <h2 className="mb-1 font-semibold">Ready to send ({ready.length})</h2>
          <p className="mb-3 text-sm text-ink-soft">Emails go out from your own mailbox, one at a time, only inside your send window and daily cap (Settings). Guessed or risky addresses need your explicit confirmation.</p>
          <ul className="divide-y divide-surface-line">
            {ready.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="w-44 font-medium">{d.full_name}{d.kind === 'followup' && <span className="badge ml-1 bg-amber-100 text-warn">follow-up</span>}</span>
                <EmailBadge status={d.email_status} />
                <input className="input max-w-xs" aria-label={`Email for ${d.full_name}`} defaultValue={d.email ?? ''} placeholder="email address" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== d.email) setEmail.mutate({ person_id: d.person_id, email: v }); }} />
                {needsConfirm(d) && <label className="flex items-center gap-1 text-warn"><input type="checkbox" checked={confirm.has(d.person_id)} onChange={(e) => setConfirm((s) => { const n = new Set(s); e.target.checked ? n.add(d.person_id) : n.delete(d.person_id); return n; })} />I confirm this address</label>}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="text-sm" htmlFor="start">Start no earlier than</label>
            <input id="start" type="datetime-local" className="input w-auto" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
            <button className="btn btn-primary" onClick={() => schedule.mutate()} disabled={schedule.isPending}>{startAt ? 'Schedule send' : 'Send in next window'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
