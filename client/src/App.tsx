import { Link, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import Analytics from './pages/Analytics';
import Dashboard from './pages/Dashboard';
import Drafts from './pages/Drafts';
import Landing from './pages/Landing';
import Onboarding from './pages/Onboarding';
import People from './pages/People';
import Settings from './pages/Settings';
import Templates from './pages/Templates';
import Tracker from './pages/Tracker';

function NotFound() {
  return <div className="mx-auto max-w-md p-10 text-center"><h1 className="text-2xl font-bold">Page not found</h1><Link className="btn btn-primary mt-4" to="/app">Go to dashboard</Link></div>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/app" element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="onboarding" element={<Onboarding />} />
        <Route path="people" element={<People />} />
        <Route path="drafts" element={<Drafts />} />
        <Route path="tracker" element={<Tracker />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="templates" element={<Templates />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
