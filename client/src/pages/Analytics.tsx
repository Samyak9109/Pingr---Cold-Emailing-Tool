import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, qs } from '../api/client';
import { Empty, ErrorBox, PageHeader, Spinner } from '../components/ui';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
type Row = { key: string; sent: number; replied: number; calls: number; reply_rate: number };

export default function Analytics() {
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 86400_000)));
  const [to, setTo] = useState(iso(new Date()));
  const [dim, setDim] = useState('connection_type');
  const q = qs({ from, to });
  const sum = useQuery({ queryKey: ['a-sum', q], queryFn: () => api<any>(`/analytics/summary${q}`) });
  const ts = useQuery({ queryKey: ['a-ts', q], queryFn: () => api<{ items: any[] }>(`/analytics/timeseries${q}`) });
  const fn = useQuery({ queryKey: ['a-fn', q], queryFn: () => api<{ steps: { name: string; value: number }[] }>(`/analytics/funnel${q}`) });
  const bd = useQuery({ queryKey: ['a-bd', q], queryFn: () => api<any>(`/analytics/breakdowns${q}`) });
  const err = sum.error ?? ts.error ?? fn.error ?? bd.error;
  const s = sum.data;
  const rows: Row[] = (bd.data?.[dim] ?? []).map((r: Row) => ({ ...r, key: dim === 'send_day' ? DAYS[Number(r.key)] ?? r.key : dim === 'send_hour' ? `${r.key}:00` : r.key.replace('_', ' ') }));
  if (dim === 'send_hour' || dim === 'send_day') rows.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  const Kpi = ({ l, v }: { l: string; v: string | number }) => <div className="card"><div className="text-2xl font-bold text-brand-600">{v}</div><div className="text-xs text-ink-soft">{l}</div></div>;
  return (
    <div>
      <PageHeader title="Analytics" sub="Computed from your outreach history."
        actions={<><label className="text-sm">From <input type="date" className="input inline w-auto" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label><label className="text-sm">To <input type="date" className="input inline w-auto" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label></>} />
      {err ? <ErrorBox error={err} /> : sum.isLoading ? <Spinner /> : !s?.sent && !s?.prospects ? <Empty title="No sends in this range">Send some emails, or run <code>npm run seed:demo</code> to see demo data.</Empty> : (
        <div className="space-y-4">
          {bd.data?.insight && <div className="card border-brand-200 bg-brand-50 font-medium text-brand-700">💡 {bd.data.insight.text}</div>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
            <Kpi l="Emails sent" v={s.sent} /><Kpi l="Reply rate" v={`${s.reply_rate}%`} /><Kpi l="Call-booked rate" v={`${s.call_booked_rate}%`} /><Kpi l="Calls done" v={s.calls_done} /><Kpi l="Bounce rate" v={`${s.bounce_rate}%`} /><Kpi l="Avg time to reply" v={s.avg_hours_to_reply === null ? '–' : `${s.avg_hours_to_reply}h`} /><Kpi l="People contacted" v={s.prospects} />
          </div>
          <div className="card"><h2 className="mb-2 font-semibold">Sends and replies per day</h2>
            <div className="h-64"><ResponsiveContainer><LineChart data={ts.data?.items ?? []}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="date" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Line type="monotone" dataKey="sends" stroke="#4f46e5" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="replies" stroke="#16a34a" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div></div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="card"><h2 className="mb-2 font-semibold">Funnel</h2><div className="h-64"><ResponsiveContainer><BarChart data={fn.data?.steps ?? []} layout="vertical"><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="name" width={90} /><Tooltip /><Bar dataKey="value" fill="#6366f1" /></BarChart></ResponsiveContainer></div></div>
            <div className="card"><div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Breakdown</h2>
              <select className="input w-auto" aria-label="Dimension" value={dim} onChange={(e) => setDim(e.target.value)}>{[['connection_type', 'Connection type'], ['company_stage', 'Company stage'], ['role_category', 'Role category'], ['template', 'Template'], ['send_hour', 'Send hour'], ['send_day', 'Send day']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div className="h-64"><ResponsiveContainer><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="key" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Bar dataKey="sent" fill="#c7d2fe" /><Bar dataKey="replied" fill="#4f46e5" /><Bar dataKey="calls" fill="#16a34a" /></BarChart></ResponsiveContainer></div></div>
          </div>
        </div>
      )}
    </div>
  );
}
