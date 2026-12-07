#!/usr/bin/env bash
# Creates one commit per project stage from the finished working tree.
# Usage:  bash scripts/git-commits.sh      (run from the repo root, on a clean tree)
# Note: each commit adds the FINAL version of that stage's files, so intermediate commits are logical checkpoints and
# may not build on their own; the last commit builds and passes tests.
set -euo pipefail
[ -d .git ] || git init -q -b main
c() { local msg="$1"; shift; git add -A -- "$@"; if git diff --cached --quiet; then echo "skip (nothing staged): $msg"; else git commit -q -m "$msg"; echo "committed: $msg"; fi; }

c "chore: scaffold monorepo, server shell, SQLite migrations and health check" \
  package.json .gitignore .editorconfig .nvmrc env.example data/.gitkeep scripts/doctor.mjs \
  server/package.json server/tsconfig.json server/vitest.config.ts \
  server/src/env.ts server/src/index.ts server/src/app.ts server/src/shared server/src/db/index.ts server/src/db/types.ts server/src/db/migrate.ts server/src/db/migrations/001_init.sql \
  server/src/lib/logger.ts server/src/lib/errors.ts server/src/lib/json.ts server/src/lib/paths.ts \
  client/package.json client/tsconfig.json client/vite.config.ts client/postcss.config.js client/tailwind.config.js client/index.html \
  client/src/index.css client/src/main.tsx client/src/App.tsx client/src/api client/src/types client/src/hooks/useToast.tsx \
  client/src/components/Layout.tsx client/src/components/ui.tsx client/src/pages/Dashboard.tsx client/src/pages/Landing.tsx

c "feat(onboarding): provider-agnostic LLM layer, resume parsing with grounding, profile editor" \
  server/src/services/llm server/src/services/resumeParser.ts server/src/services/resumeParser.test.ts server/src/services/profile.ts \
  server/src/lib/skills.ts server/src/lib/skills.test.ts server/src/types-pdf.d.ts server/src/routes/profile.ts seed/skills-aliases.json \
  client/src/pages/Onboarding.tsx client/src/hooks/useOnboarding.tsx

c "feat(sources): SSRF-safe fetcher with robots.txt, 187-company seed, tech hiring-signal adapters" \
  server/src/lib/ssrf.ts server/src/lib/ssrf.test.ts server/src/lib/http.ts server/src/lib/http.test.ts server/src/lib/rateLimit.ts \
  server/src/lib/roles.ts server/src/lib/roles.test.ts seed/companies.json server/src/services/seedCompanies.ts server/src/services/directory.ts \
  server/src/services/sources/signals server/src/scripts/seed.ts

c "feat(people): GitHub, team-page and CSV people sources, each stored with its source URL" \
  server/src/services/sources/people server/src/services/sources/adapters.test.ts server/src/routes/people.ts

c "feat(ranking): connection-based matcher with reasons and the People page" \
  server/src/services/matcher.ts server/src/services/matcher.test.ts server/src/routes/match.ts client/src/pages/People.tsx

c "feat(drafts): templates, server-side quota and AI/template draft generation" \
  server/src/services/drafts.ts server/src/services/drafts.test.ts server/src/services/quota.ts server/src/services/quota.test.ts \
  server/src/routes/drafts.ts client/src/pages/Drafts.tsx client/src/pages/Templates.tsx

c "feat(mail): email finder and verifier, encrypted mailbox, send window, caps and send worker" \
  server/src/services/emailFinder.ts server/src/services/emailVerifier.ts server/src/services/mailer.ts server/src/services/mailbox.ts \
  server/src/services/scheduler.ts server/src/services/scheduler.test.ts server/src/services/settings.ts server/src/services/outreach.ts \
  server/src/lib/crypto.ts server/src/lib/crypto.test.ts server/src/routes/settings.ts server/src/jobs/queue.ts server/src/jobs/sendWorker.ts \
  seed/disposable-domains.txt client/src/pages/Settings.tsx

c "feat(tracker): status state machine, kanban, reply and bounce detection, follow-up drafts" \
  server/src/services/tracker.ts server/src/services/tracker.test.ts server/src/services/ics.ts server/src/routes/outreach.ts \
  server/src/jobs/index.ts server/src/jobs/replyPoller.ts server/src/jobs/followUpGenerator.ts server/src/jobs/signalRefresher.ts client/src/pages/Tracker.tsx

c "feat(analytics): KPIs, funnel, time series and breakdowns with a best-connection insight" \
  server/src/routes/analytics.ts client/src/pages/Analytics.tsx server/src/scripts/seedDemo.ts

c "feat(ux): background tasks with a global progress bar, parser transparency, Hiring-now tab and people discovery" \
  server/src/services/tasks.ts server/src/routes/tasks.ts server/src/services/discovery.ts server/src/routes/hiring.ts \
  server/src/db/migrations/002_hiring_contacts.sql client/src/hooks/useTasks.tsx client/src/components/TaskBar.tsx client/src/components/HiringTab.tsx

c "feat(mail): save approved drafts to your Gmail Drafts folder and auto-detect manual sends" \
  server/src/services/mailDrafts.ts server/src/routes/mailDrafts.ts

c "chore: Docker, backup script, app smoke test, README and METHODOLOGY, git workflow" \
  Dockerfile docker-compose.yml scripts/backup.mjs server/src/app.test.ts README.md METHODOLOGY.md GIT_WORKFLOW.md scripts/git-commits.sh

# anything left over (e.g. files you added later)
git add -A && { git diff --cached --quiet || git commit -q -m "chore: remaining files"; }
git log --oneline
