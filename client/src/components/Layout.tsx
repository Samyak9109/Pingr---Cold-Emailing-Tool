import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useOnboarding } from '../hooks/useOnboarding';
import TaskBar from './TaskBar';

const NAV = [['/app', 'Dashboard'], ['/app/onboarding', 'Onboarding'], ['/app/people', 'People'], ['/app/drafts', 'Drafts'], ['/app/tracker', 'Tracker'], ['/app/analytics', 'Analytics'], ['/app/templates', 'Templates'], ['/app/settings', 'Settings']] as const;

export default function Layout() {
  const { readyToReview } = useOnboarding();
  const onOnboarding = useLocation().pathname.endsWith('/onboarding');
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-surface-line bg-white">
        <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-3">
          <NavLink to="/" className="text-lg font-extrabold text-brand-600">Pingr</NavLink>
          <nav className="flex flex-wrap gap-1" aria-label="Main">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === '/app'} className={({ isActive }) => `rounded-lg px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-soft hover:bg-surface-alt'}`}>{label}</NavLink>
            ))}
          </nav>
        </div>
      </header>
      <TaskBar />
      {!onOnboarding && readyToReview && (
        <div className="border-b border-green-200 bg-green-50 px-4 py-2 text-center text-sm text-ok" role="status">
          Your resume has been read. <Link className="font-semibold underline" to="/app/onboarding">Review it now</Link>
        </div>
      )}
      <main className="mx-auto max-w-7xl px-4 py-6"><Outlet /></main>
    </div>
  );
}
