import { Link } from 'react-router-dom';

const STEPS = [
  ['1', 'Add your background', 'Upload your resume and answer a few questions. Pingr shows exactly what it read so you can correct it.'],
  ['2', 'Find the right people', 'Engineers, managers, founders and tech recruiters at Indian startups, ranked by what you share: college, past company, stack, city.'],
  ['3', 'Review and send', 'Every email is drafted around a real connection. You edit and approve each one; it sends from your own mailbox, slowly, inside your limits.'],
];
const FAQ = [
  ['Will they know I used AI?', 'Drafts are short, plain text and built only from facts about you and them. You read and edit every email, and it goes out from your own address, so it sounds like you because you made it yours.'],
  ['Do you send without my review?', 'No. Nothing is sent until you approve that exact email and confirm the address. Follow-ups are drafted for you; they never send on their own.'],
  ['Where does the people data come from?', 'Public GitHub profiles, public company team pages (respecting robots.txt), open datasets, and CSVs you import. We never scrape LinkedIn.'],
  ['What does it cost?', 'Nothing. It runs on your machine with local, open-source tools and free tiers.'],
];

export default function Landing() {
  return (
    <div className="bg-white">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
        <span className="text-xl font-extrabold text-brand-600">Pingr</span>
        <Link to="/app" className="btn btn-primary">Open app</Link>
      </header>
      <section className="mx-auto max-w-3xl px-4 py-20 text-center">
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Skip the job portals. Email the people who can actually hire you.</h1>
        <p className="mt-4 text-lg text-ink-soft">Pingr finds engineers, hiring managers and founders at Indian tech companies, and helps you write short, personal emails based on what you genuinely have in common.</p>
        <Link to="/app/onboarding" className="btn btn-primary mt-8 px-6 py-3 text-base">Get started, it's free</Link>
      </section>
      <section className="bg-surface-alt py-16">
        <div className="mx-auto max-w-5xl px-4">
          <h2 className="mb-8 text-center text-2xl font-bold">How it works</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {STEPS.map(([n, t, d]) => (
              <div key={n} className="card"><div className="mb-2 flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 font-bold text-white">{n}</div><h3 className="font-semibold">{t}</h3><p className="mt-1 text-sm text-ink-soft">{d}</p></div>
            ))}
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-3xl px-4 py-16">
        <h2 className="mb-6 text-center text-2xl font-bold">FAQ</h2>
        <div className="space-y-3">
          {FAQ.map(([q, a]) => <details key={q} className="card"><summary className="cursor-pointer font-semibold">{q}</summary><p className="mt-2 text-sm text-ink-soft">{a}</p></details>)}
        </div>
      </section>
      <footer className="border-t border-surface-line py-8 text-center text-sm text-ink-mute">Pingr · runs locally · your data stays on your machine</footer>
    </div>
  );
}
