import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { ErrorBox, PageHeader, Spinner } from '../components/ui';
import type { Profile, Usage } from '../types';

function Stat({ label, value, to }: { label: string; value: number; to: string }) {
  return <Link to={to} className="card block hover:border-brand-500"><div className="text-3xl font-bold text-brand-600">{value}</div><div className="text-sm text-ink-soft">{label}</div></Link>;
}
function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = Math.min(100, (used / limit) * 100);
  return <div><div className="mb-1 flex justify-between text-xs text-ink-soft"><span>{label}</span><span>{used} / {limit}</span></div><div className="h-2 rounded-full bg-surface-line"><div className={`h-2 rounded-full ${pct > 90 ? 'bg-bad' : 'bg-brand-500'}`} style={{ width: `${pct}%` }} /></div></div>;
}

export default function Dashboard() {
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api<{ profile: Profile | null }>('/profile') });
  const digest = useQuery({ queryKey: ['digest'], queryFn: () => api<{ replies_waiting: number; followups_due: number; calls_this_week: number; drafts_to_review: number }>('/outreach/digest'), refetchInterval: 30000 });
  const usage = useQuery({ queryKey: ['usage'], queryFn: () => api<Usage>('/usage') });
  const sys = useQuery({ queryKey: ['system'], queryFn: () => api<any>('/settings/system') });
  const mailbox = useQuery({ queryKey: ['mailbox'], queryFn: () => api<{ configured: boolean }>('/settings/mailbox') });
  if (profile.isLoading || digest.isLoading) return <Spinner />;
  if (profile.error) return <ErrorBox error={profile.error} retry={() => profile.refetch()} />;
  const d = digest.data;
  return (
    <div>
      <PageHeader title="Dashboard" sub={profile.data?.profile?.name ? `Welcome back, ${profile.data.profile.name.split(' ')[0]}` : 'Let\u2019s get you set up'} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="replies waiting" value={d?.replies_waiting ?? 0} to="/app/tracker" />
        <Stat label="follow-ups due" value={d?.followups_due ?? 0} to="/app/drafts" />
        <Stat label="calls this week" value={d?.calls_this_week ?? 0} to="/app/tracker" />
        <Stat label="drafts to review" value={d?.drafts_to_review ?? 0} to="/app/drafts" />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="card">
          <h2 className="mb-3 font-semibold">Setup checklist</h2>
          <ul className="space-y-2 text-sm">
            <Item done={!!profile.data?.profile?.name} to="/app/onboarding">Upload your resume and review your profile</Item>
            <Item done={!!mailbox.data?.configured} to="/app/settings">Connect your mailbox (Gmail app password)</Item>
            <Item done={!!sys.data?.llm?.reachable || sys.data?.llm?.provider === 'openai_compatible'} to="/app/settings" optional>Start Ollama for AI drafts (template mode works without it)</Item>
            <Item done={!!sys.data?.github_token} to="/app/settings" optional>Add a free GitHub token to sync people</Item>
          </ul>
        </div>
        <div className="card space-y-3">
          <h2 className="font-semibold">Draft quota</h2>
          {usage.data && <><Meter label="This month" used={usage.data.month.used} limit={usage.data.month.limit} /><Meter label="Rolling 7 days" used={usage.data.week.used} limit={usage.data.week.limit} /></>}
        </div>
      </div>
    </div>
  );
}
function Item({ done, to, children, optional }: { done: boolean; to: string; children: React.ReactNode; optional?: boolean }) {
  return <li className="flex items-start gap-2"><span className={done ? 'text-ok' : 'text-ink-mute'}>{done ? '✔' : '○'}</span><Link className="hover:underline" to={to}>{children}{optional ? <span className="text-ink-mute"> (optional)</span> : null}</Link></li>;
}
