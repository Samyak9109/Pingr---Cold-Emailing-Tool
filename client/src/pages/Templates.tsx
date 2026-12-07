import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { Empty, ErrorBox, PageHeader, Spinner } from '../components/ui';
import { useToast } from '../hooks/useToast';
import type { Template } from '../types';

const VARS = ['{{first_name}}', '{{company}}', '{{connection}}', '{{hiring_signal}}', '{{user_name}}'];
const BLANK = { id: 0, kind: 'first' as Template['kind'], name: '', subject_tpl: '', body_tpl: '', is_default: 0 };

export default function Templates() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const list = useQuery({ queryKey: ['templates'], queryFn: () => api<{ items: Template[] }>('/templates') });
  const [edit, setEdit] = useState<Template | null>(null);
  const done = () => { qc.invalidateQueries({ queryKey: ['templates'] }); setEdit(null); };
  const save = useMutation({
    mutationFn: (t: Template) => { const body = { kind: t.kind, name: t.name, subject_tpl: t.subject_tpl, body_tpl: t.body_tpl, is_default: !!t.is_default }; return t.id ? api(`/templates/${t.id}`, { method: 'PUT', body }) : api('/templates', { body }); },
    onSuccess: () => { toast('Template saved'); done(); }, onError: (e: Error) => toast(e.message, 'error'),
  });
  const del = useMutation({ mutationFn: (id: number) => api(`/templates/${id}`, { method: 'DELETE' }), onSuccess: () => { toast('Deleted'); done(); }, onError: (e: Error) => toast(e.message, 'error') });
  if (list.isLoading) return <Spinner />;
  if (list.error) return <ErrorBox error={list.error} />;
  return (
    <div>
      <PageHeader title="Templates" sub="Used in template mode, and as the fallback when the AI is off or fails." actions={<button className="btn btn-primary" onClick={() => setEdit({ ...BLANK })}>New template</button>} />
      <div className="grid gap-4 md:grid-cols-[20rem_1fr]">
        <div className="space-y-2">
          {!list.data?.items.length && <Empty title="No templates" />}
          {list.data?.items.map((t) => (
            <button key={t.id} onClick={() => setEdit(t)} className={`card block w-full text-left hover:border-brand-500 ${edit?.id === t.id ? 'border-brand-500' : ''}`}>
              <div className="flex justify-between"><span className="font-medium">{t.name}</span>{t.is_default ? <span className="badge bg-green-100 text-ok">default</span> : null}</div>
              <div className="text-xs capitalize text-ink-soft">{t.kind}</div>
            </button>
          ))}
        </div>
        {edit && (
          <div className="card space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor="tn">Name</label><input id="tn" className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
              <div><label className="label" htmlFor="tk">Kind</label><select id="tk" className="input" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Template['kind'] })}><option value="first">Outreach</option><option value="followup">Follow-up</option><option value="thankyou">Thank-you</option></select></div>
            </div>
            <div><label className="label" htmlFor="ts">Subject</label><input id="ts" className="input" value={edit.subject_tpl} onChange={(e) => setEdit({ ...edit, subject_tpl: e.target.value })} /></div>
            <div><label className="label" htmlFor="tb">Body</label><textarea id="tb" className="input h-56 font-mono" value={edit.body_tpl} onChange={(e) => setEdit({ ...edit, body_tpl: e.target.value })} /><p className="mt-1 text-xs text-ink-mute">Variables: {VARS.join('  ')}</p></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!edit.is_default} onChange={(e) => setEdit({ ...edit, is_default: e.target.checked ? 1 : 0 })} />Default for this kind</label>
            <div className="flex gap-2"><button className="btn btn-primary" disabled={!edit.name || !edit.subject_tpl || !edit.body_tpl || save.isPending} onClick={() => save.mutate(edit)}>Save</button>{edit.id ? <button className="btn btn-danger" onClick={() => del.mutate(edit.id)}>Delete</button> : null}<button className="btn" onClick={() => setEdit(null)}>Cancel</button></div>
          </div>
        )}
      </div>
    </div>
  );
}
