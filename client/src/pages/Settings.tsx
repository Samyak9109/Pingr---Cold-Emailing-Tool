import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { ErrorBox, PageHeader, Spinner } from '../components/ui';
import { useToast } from '../hooks/useToast';
import type { SendSettings } from '../types';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function Settings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const send = useQuery({ queryKey: ['send'], queryFn: () => api<{ settings: SendSettings; max_daily_cap: number }>('/settings/send') });
  const mb = useQuery({ queryKey: ['mailbox'], queryFn: () => api<{ configured: boolean; email: string; smtp_host: string; smtp_port: number; imap_host: string; imap_port: number }>('/settings/mailbox') });
  const sys = useQuery({ queryKey: ['system'], queryFn: () => api<any>('/settings/system') });
  const [s, setS] = useState<SendSettings | null>(null);
  const [m, setM] = useState({ email: '', app_password: '', smtp_host: 'smtp.gmail.com', smtp_port: 587, imap_host: 'imap.gmail.com', imap_port: 993 });
  const [test, setTest] = useState<any>(null);
  const [wipe, setWipe] = useState('');
  useEffect(() => { if (send.data) setS(send.data.settings); }, [send.data]);
  useEffect(() => { if (mb.data) setM((x) => ({ ...x, email: mb.data!.email, smtp_host: mb.data!.smtp_host, smtp_port: mb.data!.smtp_port, imap_host: mb.data!.imap_host, imap_port: mb.data!.imap_port })); }, [mb.data]);
  const onErr = (e: Error) => toast(e.message, 'error');
  const saveSend = useMutation({ mutationFn: () => api('/settings/send', { method: 'PUT', body: s }), onSuccess: () => { toast('Send settings saved'); qc.invalidateQueries({ queryKey: ['send'] }); }, onError: onErr });
  const saveMb = useMutation({ mutationFn: () => api('/settings/mailbox', { method: 'PUT', body: m }), onSuccess: () => { toast('Mailbox saved (encrypted)'); setM((x) => ({ ...x, app_password: '' })); qc.invalidateQueries({ queryKey: ['mailbox'] }); }, onError: onErr });
  const testMb = useMutation({ mutationFn: () => api<any>('/settings/mailbox/test', { method: 'POST' }), onSuccess: setTest, onError: onErr });
  const del = useMutation({ mutationFn: () => api('/data', { method: 'DELETE', body: { confirm: 'DELETE' } }), onSuccess: () => { toast('All your data was deleted'); qc.clear(); setWipe(''); }, onError: onErr });
  if (send.isLoading || mb.isLoading || !s) return <Spinner />;
  if (send.error) return <ErrorBox error={send.error} />;
  const num = (k: keyof SendSettings) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) });
  const y = sys.data;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Settings" />
      <section className="card"><h2 className="mb-2 font-semibold">System</h2>
        {y ? <ul className="space-y-1 text-sm">
          <li>AI: {y.llm.enabled ? `${y.llm.provider} (${y.llm.model})` : 'off, template mode'} {y.llm.reachable === false && <b className="text-bad">· not reachable. Start Ollama</b>} {y.llm.reachable && y.llm.modelPulled === false && <b className="text-warn">· model not pulled</b>} {y.llm.reachable && y.llm.modelPulled && <span className="text-ok">· ready</span>}</li>
          <li>GitHub token: {y.github_token ? <span className="text-ok">set</span> : <span className="text-warn">missing (sync is limited to 60 requests/hour)</span>}</li>
          <li>Encryption key: {y.enc_key_set ? <span className="text-ok">set</span> : <span className="text-bad">TOKEN_ENC_KEY missing, so the mailbox cannot be saved</span>}</li>
          <li>Background jobs: {y.jobs_enabled ? 'on' : 'off (sending and reply detection disabled)'}</li>
        </ul> : <Spinner />}</section>
      <section className="card space-y-3"><h2 className="font-semibold">Sending schedule</h2>
        <div><span className="label">Send days</span><div className="flex flex-wrap gap-1">{DAY.map((d, i) => { const on = s.send_days.includes(i); return <button key={d} aria-pressed={on} className={`btn ${on ? 'border-brand-600 bg-brand-50 text-brand-700' : ''}`} onClick={() => setS({ ...s, send_days: on ? s.send_days.filter((x) => x !== i) : [...s.send_days, i] })}>{d}</button>; })}</div></div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label className="label" htmlFor="tz">Timezone</label><input id="tz" className="input" value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })} /></div>
          <div><label className="label" htmlFor="sh">Start hour (0-23)</label><input id="sh" type="number" className="input" value={s.send_start_hour} onChange={num('send_start_hour')} /></div>
          <div><label className="label" htmlFor="eh">End hour (1-24)</label><input id="eh" type="number" className="input" value={s.send_end_hour} onChange={num('send_end_hour')} /></div>
          <div><label className="label" htmlFor="dc">Daily cap (max {send.data!.max_daily_cap})</label><input id="dc" type="number" className="input" value={s.daily_cap} onChange={num('daily_cap')} /></div>
          <div><label className="label" htmlFor="mn">Min delay (sec)</label><input id="mn" type="number" className="input" value={s.min_delay_sec} onChange={num('min_delay_sec')} /></div>
          <div><label className="label" htmlFor="mx">Max delay (sec)</label><input id="mx" type="number" className="input" value={s.max_delay_sec} onChange={num('max_delay_sec')} /></div>
        </div>
        <p className="text-xs text-ink-soft">Cold email from a personal mailbox can get flagged. Keep volumes low.</p>
        <button className="btn btn-primary" onClick={() => saveSend.mutate()} disabled={saveSend.isPending}>Save schedule</button></section>
      <section className="card space-y-3"><h2 className="font-semibold">Mailbox (Gmail app password)</h2>
        <p className="text-sm text-ink-soft">Turn on 2-step verification on your Google account, then create an app password at myaccount.google.com/apppasswords. It is stored encrypted (AES-256-GCM) and never shown again. Pingr reads your inbox read-only to detect replies and bounces; it never replies for you.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="me">Gmail address</label><input id="me" className="input" value={m.email} onChange={(e) => setM({ ...m, email: e.target.value })} /></div>
          <div><label className="label" htmlFor="mp">App password {mb.data?.configured && <span className="normal-case text-ok">(saved)</span>}</label><input id="mp" type="password" autoComplete="off" className="input" value={m.app_password} onChange={(e) => setM({ ...m, app_password: e.target.value })} placeholder="16-character app password" /></div>
        </div>
        <div className="flex gap-2"><button className="btn btn-primary" disabled={!m.email || m.app_password.length < 8 || saveMb.isPending} onClick={() => saveMb.mutate()}>Save mailbox</button><button className="btn" disabled={!mb.data?.configured || testMb.isPending} onClick={() => testMb.mutate()}>{testMb.isPending ? 'Testing…' : 'Test SMTP + IMAP'}</button></div>
        {test && <ul className="text-sm"><li>SMTP: {test.smtp.ok ? <span className="text-ok">OK</span> : <span className="text-bad">{test.smtp.error}</span>}</li><li>IMAP: {test.imap.ok ? <span className="text-ok">OK</span> : <span className="text-bad">{test.imap.error}</span>}</li></ul>}</section>
      <section className="card space-y-2 border-bad/40"><h2 className="font-semibold text-bad">Delete all my data</h2>
        <p className="text-sm text-ink-soft">Removes your profile, people, drafts, outreach history, mailbox credentials and uploaded resumes. This cannot be undone.</p>
        <div className="flex gap-2"><input className="input max-w-xs" aria-label="Type DELETE to confirm" placeholder="Type DELETE" value={wipe} onChange={(e) => setWipe(e.target.value)} /><button className="btn btn-danger" disabled={wipe !== 'DELETE' || del.isPending} onClick={() => del.mutate()}>Delete everything</button></div></section>
    </div>
  );
}
