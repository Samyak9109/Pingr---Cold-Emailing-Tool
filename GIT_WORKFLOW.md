# Git workflow: one commit per project stage

## Option A: automatic
```bash
cd pingr
bash scripts/git-commits.sh
```
Creates the repo (branch `main`) and these commits, in order. Each commit adds the final version of that stage's files, so only the last one is guaranteed to build.

## Option B: run them by hand
```bash
git init -b main

git add package.json .gitignore .editorconfig .nvmrc env.example data/.gitkeep scripts/doctor.mjs server/package.json server/tsconfig.json server/vitest.config.ts server/src/env.ts server/src/index.ts server/src/app.ts server/src/shared server/src/db/index.ts server/src/db/types.ts server/src/db/migrate.ts server/src/db/migrations/001_init.sql server/src/lib/logger.ts server/src/lib/errors.ts server/src/lib/json.ts server/src/lib/paths.ts client/package.json client/tsconfig.json client/vite.config.ts client/postcss.config.js client/tailwind.config.js client/index.html client/src/index.css client/src/main.tsx client/src/App.tsx client/src/api client/src/types client/src/hooks/useToast.tsx client/src/components/Layout.tsx client/src/components/ui.tsx client/src/pages/Dashboard.tsx client/src/pages/Landing.tsx
git commit -m "chore: scaffold monorepo, server shell, SQLite migrations and health check"
```
The remaining stages use the same pattern; see `scripts/git-commits.sh` for each file list. Commit messages, in order:

| # | Stage | Commit message |
|---|---|---|
| 0 | Phase 0 | `chore: scaffold monorepo, server shell, SQLite migrations and health check` |
| 1 | Phase 1 | `feat(onboarding): provider-agnostic LLM layer, resume parsing with grounding, profile editor` |
| 2 | Phase 2 | `feat(sources): SSRF-safe fetcher with robots.txt, 187-company seed, tech hiring-signal adapters` |
| 3 | Phase 3 | `feat(people): GitHub, team-page and CSV people sources, each stored with its source URL` |
| 4 | Phase 4 | `feat(ranking): connection-based matcher with reasons and the People page` |
| 5 | Phase 5 | `feat(drafts): templates, server-side quota and AI/template draft generation` |
| 6 | Phase 6 | `feat(mail): email finder and verifier, encrypted mailbox, send window, caps and send worker` |
| 7 | Phase 7 | `feat(tracker): status state machine, kanban, reply and bounce detection, follow-up drafts` |
| 8 | Phase 8 | `feat(analytics): KPIs, funnel, time series and breakdowns with a best-connection insight` |
| 9 | Progress bar + hiring | `feat(ux): background tasks with a global progress bar, parser transparency, Hiring-now tab and people discovery` |
| 10 | Gmail Drafts | `feat(mail): save approved drafts to your Gmail Drafts folder and auto-detect manual sends` |
| 11 | Phase 9 | `chore: Docker, backup script, app smoke test, README and METHODOLOGY, git workflow` |

## Going forward (suggested habits)
```bash
git switch -c feat/<short-name>          # one branch per change
git add -p                               # review what you stage
git commit -m "fix(matcher): handle empty college"   # type(scope): summary
git tag v1.0.0 && git push -u origin main --tags
```
Types used: `feat`, `fix`, `chore`, `docs`, `test`, `refactor`. Never commit `server/.env` (it is git-ignored).
