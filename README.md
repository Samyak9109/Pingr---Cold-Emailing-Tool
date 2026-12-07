# Pingr

Warm outreach for **tech job seekers in India**. Upload a resume, get a ranked list of real engineers, hiring managers, founders and tech recruiters at Indian startups (ranked by what you share), review AI-drafted emails, send them from your own Gmail inside strict limits, and track replies on a kanban board.

Everything runs locally for **$0**: SQLite, a local LLM (Ollama), public APIs, your own mailbox. Single-user for now (tables already carry `user_id`).

> Human in the loop: nothing is sent without you approving that exact email and confirming the address. No LinkedIn scraping. No tracking pixels.

## Quick start

```bash
# 1. Node 20+ required
npm install

# 2. config
cp env.example server/.env
#    edit server/.env: at least SCRAPER_CONTACT and TOKEN_ENC_KEY
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # paste as TOKEN_ENC_KEY

# 3. local AI (optional; template mode works without it)
ollama pull qwen2.5:7b

# 4. check everything
npm run doctor

# 5. run
npm run dev        # server http://localhost:4001, app http://localhost:5178
```

Companies are seeded automatically on first boot (187 Indian tech companies from `seed/companies.json`). Optionally add India-based YC companies: `npm run seed -- --yc`.

## What's new in this version
- **Background tasks + progress bar**: resume reading, people search, hiring-signal refresh, drafting and Gmail saving all run in the background. A progress bar at the top of every page shows what is happening, so you can browse other tabs meanwhile.
- **See which AI is used**: Onboarding shows whether your resume is read by local Ollama, your own LLM endpoint, or basic keyword extraction (and why it fell back).
- **No made-up facts**: every skill, company, school and project the AI extracts is checked against the text of your resume; anything not found is removed.
- **Hiring now tab**: companies with open tech roles, even where Pingr knows nobody yet. Each links to its real posting; **Find people at hiring companies** searches team pages and public GitHub orgs. Contact emails appear only if literally written in a posting.
- **Save to Gmail Drafts**: approve a draft, click **Save to Gmail Drafts**, then open Gmail and press Send yourself. Pingr notices the sent mail (read-only look at your Sent folder) and moves the card to Sent.

## Using it

1. **Onboarding** (`/app/onboarding`): upload resume, answer questions, review "What Pingr read", save.
2. **People**: click **Sync GitHub** (needs a free `GITHUB_TOKEN`), **Sync team pages**, or **Import CSV** (your own LinkedIn "Connections.csv" export works). Click **Refresh hiring signals** to pull real tech job titles. **Re-rank** at any time.
3. Select people → **Generate drafts** → review/edit/approve on **Drafts** (J/K to move, A to approve).
4. **Settings**: add Gmail + app password, test, set days/hours/cap. Then either **Save to Gmail Drafts** (you press Send in Gmail) or, in **Drafts → Ready to send**, confirm guessed addresses and let Pingr send within your limits.
5. **Tracker**: cards move automatically on replies/bounces; follow-up *drafts* appear after 6 days (you still approve them).
6. **Analytics**: sends, replies, calls by date range. `npm run seed:demo` fills demo data.

## Credentials you may supply (all free)

| What | Where | Needed for |
|---|---|---|
| GitHub personal access token (no scopes) | `GITHUB_TOKEN` | People sync (otherwise 60 req/h) |
| Gmail address + app password (2-step verification on) | Settings page | Sending + reply detection |
| `TOKEN_ENC_KEY` (random 32 bytes, base64) | `server/.env` | Encrypting the app password |
| Hunter / ZeroBounce / Abstract / OpenAI-compatible key | env | Optional upgrades, all off by default |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | server + client with reload |
| `npm test` | server tests (matcher, skills, quota, send window, transitions, SSRF, adapters, e2e smoke) |
| `npm run lint` | strict type-check of both packages |
| `npm run doctor` | environment check |
| `npm run build` / `npm start` | production build / run (server serves the built client) |
| `npm run backup` | online SQLite backup into `data/backups/` |
| `npm run seed:demo` | fake data for charts |

## Docker

```bash
cp env.example server/.env   # edit it
docker compose up --build                     # http://localhost:4001
docker compose --profile ollama up --build    # also runs Ollama; then: docker compose exec ollama ollama pull qwen2.5:7b
```
Data lives in the `pingr-data` volume (SQLite needs a persistent disk).

## Layout

```
server/src  env.ts app.ts index.ts | db/ (migrations) | routes/ | services/ (llm, matcher, tracker, quota, sources, mail…) | jobs/ | lib/ (ssrf, http, crypto…)
client/src  pages/ components/ api/ hooks/ types/
seed/       companies.json, disposable-domains.txt, skills-aliases.json
```

## Troubleshooting

- **"Cannot reach Ollama"**: start it (`ollama serve`) or set `LLM_ENABLED=false`.
- **Gmail login fails**: you need an *app password* (not your normal password) with 2-step verification enabled.
- **No people**: run GitHub sync / team-page sync / CSV import; sources are public data only, so coverage is limited by design.
- **Port in use**: change `PORT` in `server/.env` and the proxy target in `client/vite.config.ts`.

See `METHODOLOGY.md` for how data is sourced and ranking works.
