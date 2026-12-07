import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { Chips, ErrorBox, PageHeader, Spinner } from '../components/ui';
import { describeParser, useOnboarding } from '../hooks/useOnboarding';
import { useToast } from '../hooks/useToast';
import type { Profile } from '../types';

const ROLES = ['AI Engineer', 'GenAI Engineer', 'ML Engineer', 'Full-Stack', 'Backend', 'Frontend', 'Data Engineer', 'DevOps'];

export default function Onboarding() {
  const nav = useNavigate();
  const { toast } = useToast();
  const { step, setStep, p, set, warning, parser, fileName, upload, ack } = useOnboarding();
  const [tab, setTab] = useState<'skills' | 'experience' | 'education' | 'summary'>('skills');
  const [drag, setDrag] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const existing = useQuery({ queryKey: ['profile'], queryFn: () => api<{ profile: Profile | null }>('/profile') });
  const sys = useQuery({ queryKey: ['system'], queryFn: () => api<any>('/settings/system') });
  useEffect(() => { ack(); }, [ack]);

  const save = useMutation({
    mutationFn: () => api('/profile', { method: 'PUT', body: p }),
    onSuccess: () => { toast('Profile saved. Ranking people for you…'); nav('/app/people'); },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const onDrop = (e: React.DragEvent) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) upload.mutate(f); };

  if (existing.isLoading) return <Spinner />;
  if (existing.error) return <ErrorBox error={existing.error} />;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Onboarding" sub={`Step ${step} of 3`} />
      {step === 1 && (
        <div className="card">
          <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
            className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-10 text-center ${drag ? 'border-brand-500 bg-brand-50' : 'border-surface-line'}`}>
            {upload.isPending ? <div><Spinner label={`Reading ${fileName ?? 'your resume'}…`} /><p className="text-sm text-ink-soft">This can take a minute with a local model. You can use other tabs meanwhile; it keeps running and you'll get a notification.</p></div> : (
              <>
                <p className="font-semibold">Drop your resume here</p>
                <p className="text-sm text-ink-soft">PDF, DOCX or TXT, up to 10 MB</p>
                <button className="btn btn-primary" onClick={() => file.current?.click()}>Choose file</button>
                <input ref={file} type="file" className="hidden" accept=".pdf,.docx,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ''; }} />
              </>
            )}
          </div>
          <ExpectedParser sys={sys.data} />
          <div className="mt-4 flex justify-between text-sm"><span className="text-ink-soft">No resume handy? You can fill things in manually.</span><button className="btn" onClick={() => setStep(2)}>Skip</button></div>
        </div>
      )}
      {step === 2 && (
        <div className="card space-y-4">
          {parser && <div className="rounded-lg bg-brand-50 p-3 text-sm text-brand-700" data-testid="parser-used"><b>Resume parsed with:</b> {describeParser(parser)}{parser.method === 'heuristic' && parser.fallback_reason ? <span className="text-warn"> ({parser.fallback_reason})</span> : null}</div>}
          {warning && <div className="rounded-lg bg-amber-50 p-3 text-sm text-warn" role="alert">{warning}</div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="n">Full name</label><input id="n" className="input" value={p.name} onChange={(e) => set('name', e.target.value)} /></div>
            <div><label className="label" htmlFor="c">College</label><input id="c" className="input" value={p.college} onChange={(e) => set('college', e.target.value)} placeholder="e.g. IIT Bombay" /></div>
            <div><label className="label" htmlFor="h">Hometown</label><input id="h" className="input" value={p.hometown} onChange={(e) => set('hometown', e.target.value)} /></div>
            <div><label className="label" htmlFor="cc">Current city</label><input id="cc" className="input" value={p.current_city} onChange={(e) => set('current_city', e.target.value)} placeholder="e.g. Bengaluru" /></div>
            <div><label className="label" htmlFor="g">GitHub username</label><input id="g" className="input" value={p.github_username} onChange={(e) => set('github_username', e.target.value)} /></div>
            <div><label className="label" htmlFor="l">LinkedIn URL (for your own reference)</label><input id="l" className="input" value={p.linkedin_url} onChange={(e) => set('linkedin_url', e.target.value)} /></div>
          </div>
          <fieldset><legend className="label">Target roles</legend>
            <div className="flex flex-wrap gap-2">{ROLES.map((r) => { const on = p.target_roles.includes(r); return <button type="button" key={r} aria-pressed={on} className={`btn ${on ? 'border-brand-600 bg-brand-50 text-brand-700' : ''}`} onClick={() => set('target_roles', on ? p.target_roles.filter((x) => x !== r) : [...p.target_roles, r])}>{r}</button>; })}</div>
          </fieldset>
          <div><span className="label">Hobbies and clubs</span><Chips value={[...p.hobbies]} onChange={(v) => set('hobbies', v)} placeholder="chess, robotics club… (Enter)" /></div>
          <div className="flex justify-between"><button className="btn" onClick={() => setStep(1)}>Back</button><button className="btn btn-primary" onClick={() => setStep(3)}>Next: review</button></div>
        </div>
      )}
      {step === 3 && (
        <div className="card space-y-4">
          <h2 className="font-semibold">What Pingr read</h2>
          {parser && <p className="text-xs text-ink-mute">Parsed with {describeParser(parser)}</p>}
          <p className="text-sm text-ink-soft">Everything below is editable. Drafts use only these facts.</p>
          <div role="tablist" className="flex gap-1 border-b border-surface-line">
            {(['skills', 'experience', 'education', 'summary'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`px-3 py-2 text-sm font-medium capitalize ${tab === t ? 'border-b-2 border-brand-600 text-brand-700' : 'text-ink-soft'}`}>{t}</button>)}
          </div>
          {tab === 'skills' && <Chips value={p.skills} onChange={(v) => set('skills', v)} placeholder="Add a skill (Enter)" />}
          {tab === 'experience' && (
            <div className="space-y-2">
              {p.experience.map((x, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_8rem_auto] gap-2">
                  <input className="input" aria-label="Company" placeholder="Company" value={x.company} onChange={(e) => set('experience', p.experience.map((y, j) => (j === i ? { ...y, company: e.target.value } : y)))} />
                  <input className="input" aria-label="Role" placeholder="Role" value={x.role} onChange={(e) => set('experience', p.experience.map((y, j) => (j === i ? { ...y, role: e.target.value } : y)))} />
                  <input className="input" aria-label="Duration" placeholder="Duration" value={x.duration} onChange={(e) => set('experience', p.experience.map((y, j) => (j === i ? { ...y, duration: e.target.value } : y)))} />
                  <button className="btn" aria-label="Remove" onClick={() => set('experience', p.experience.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              <button className="btn" onClick={() => set('experience', [...p.experience, { company: '', role: '', duration: '' }])}>+ Add experience</button>
            </div>
          )}
          {tab === 'education' && (
            <div className="space-y-2">
              {p.education.map((x, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_6rem_auto] gap-2">
                  <input className="input" aria-label="School" placeholder="School" value={x.school} onChange={(e) => set('education', p.education.map((y, j) => (j === i ? { ...y, school: e.target.value } : y)))} />
                  <input className="input" aria-label="Degree" placeholder="Degree" value={x.degree} onChange={(e) => set('education', p.education.map((y, j) => (j === i ? { ...y, degree: e.target.value } : y)))} />
                  <input className="input" aria-label="Year" placeholder="Year" value={x.year} onChange={(e) => set('education', p.education.map((y, j) => (j === i ? { ...y, year: e.target.value } : y)))} />
                  <button className="btn" aria-label="Remove" onClick={() => set('education', p.education.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              <button className="btn" onClick={() => set('education', [...p.education, { school: '', degree: '', year: '' }])}>+ Add education</button>
            </div>
          )}
          {tab === 'summary' && <textarea className="input h-32" aria-label="Summary" value={p.summary} onChange={(e) => set('summary', e.target.value)} />}
          <div className="flex justify-between"><button className="btn" onClick={() => setStep(2)}>Back</button><button className="btn btn-primary" disabled={save.isPending || !p.name.trim()} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save and find people'}</button></div>
        </div>
      )}
    </div>
  );
}

function ExpectedParser({ sys }: { sys: any }) {
  if (!sys) return null;
  const l = sys.llm;
  let text: string; let tone = 'text-ink-soft';
  if (!l.enabled) text = 'AI is off, so only skills and links will be detected automatically (set LLM_ENABLED=true to change).';
  else if (l.provider === 'ollama') {
    text = `Will use local Ollama (${l.model}).`;
    if (l.reachable === false) { text += ' Ollama is not reachable right now. Start it or the basic extraction will be used.'; tone = 'text-warn'; }
    else if (l.reachable && l.modelPulled === false) { text += ` Model not pulled yet: run "ollama pull ${l.model}".`; tone = 'text-warn'; }
  } else text = `Will use your LLM endpoint (${l.model}).`;
  return <p className={`mt-3 text-center text-sm ${tone}`}>{text}</p>;
}
