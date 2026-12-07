# Methodology

## Approach
Pingr replicates the flow of Mapped (onboard → find people → review and send → track → analyse), specialised for **tech roles in India**. It is a local, single-user app (Node/TypeScript, SQLite, React).

## Data sourcing (legal sources only)
- **Companies**: hand-curated `seed/companies.json` (187 Indian tech companies) plus the optional open `yc-oss` dataset filtered to India.
- **Hiring signals**: public ATS JSON APIs (Greenhouse, Lever, Ashby), HN "Who is hiring" via Algolia, and Remotive / Arbeitnow / RemoteOK feeds. For companies without an ATS, an HTML fallback extracts anchor/heading text that *classifies as a real tech job title*; the words "careers/jobs/hiring" alone never count. Non-tech titles are dropped. Signals expire after 30 days. Global feeds only attach to companies already tracked (matched by company id/name, never by URL string).
- **People**: GitHub REST API (public org members and top contributors, affiliation-checked), company team/about pages (robots.txt obeyed; heuristic parser with an LLM fallback whose output must literally appear on the page), and CSVs you import (including LinkedIn's own Connections export). Every person stores `source` and `source_url`. **LinkedIn is never scraped.**
- All outbound requests go through one SSRF-safe helper: http/https only, DNS resolved and every address checked (loopback, private, link-local, metadata, IPv6 equivalents, IPv4-mapped), redirects followed manually and re-validated per hop, connection pinned to the validated IP, size/time caps, per-host spacing, honest `User-Agent` with `SCRAPER_CONTACT`, robots.txt cached per host.

## Email finding and verification
1. Use an address found on a first-party source (CSV, public GitHub profile, team page), or Hunter's finder if a key is set.
2. Otherwise generate pattern candidates (`first.last`, `first`, `firstlast`, `flast`, `first_last`) at the company domain and store the top one as **`guessed`**. It is never silently trusted.
3. Local verification: syntax, MX lookup, disposable-domain list, role-address flag. Statuses: `invalid` (blocked from sending), `risky`, `guessed`, `verified` (first-party source or an optional provider says valid), `unknown`. The UI forces explicit per-address confirmation for `guessed|risky|unknown`.
Limit: without a paid provider, a mailbox cannot be proven to exist; guesses can bounce, which is detected and suppressed.

## Truthfulness (no hallucinated data)
- People are only created from sources that name them: GitHub profiles, team pages (an LLM fallback must return names that appear verbatim on the page), or your own CSV. Each row keeps `source` and `source_url`.
- Resume extraction is grounded: skills, companies, schools, projects and links must appear in the resume text or they are removed; the UI says how many were dropped.
- Hiring contacts are emails found by regex inside real postings, stored with the posting URL and surrounding text. Nothing is guessed there.
- Companies in "Hiring now" come only from real job postings (ATS APIs, HN threads, job feeds, or titles extracted from a careers page).
- Drafts may use only the supplied facts; HTML and URLs other than the one real job link are stripped.

## Gmail Drafts flow
Approved drafts can be APPENDed to your mailbox Drafts folder over IMAP (the only mailbox write Pingr ever makes). You review and send in Gmail. Pingr then reads your Sent folder read-only, matches by recipient and subject, stores the Message-ID and moves the outreach to Sent. Follow-up drafts can be saved the same way; mark follow-ups as sent yourself in the Tracker.

## Matching and ranking
`services/matcher.ts` (all weights in one config): same college 25, past-company overlap 20, skills Jaccard up to 20 (a 50% overlap earns full marks), role fit up to 15 (managers/founders first), active matching tech hiring signal 10, same city 8 / hometown 5, GitHub signal up to 8, shared hobby 3, optional embedding similarity up to 5; then a company-stage multiplier (Seed 1.3, A 1.2, B 1.1, C 1.0, later 0.9). Each match stores `reasons[]`; the **connection tag** is the strongest *connection* reason (college, past company, stack, city…), falling back to role/hiring. Recomputed on profile or people changes.

## Drafting
Prompts use only supplied facts, wrap all untrusted text in delimiters, and ask for JSON that is zod-validated (one retry). Drafts lead with the connection, mention at most one real job (title + URL), ≤100 words, one ask. URLs/HTML other than the signal URL are stripped. If the model fails or is off, a template renders instead. Quota (1000/month, 250 rolling 7 days; regenerations count) is enforced server-side.

## Sending and tracking
Gmail SMTP with an app password (AES-256-GCM encrypted). The send worker runs every minute: inside the user's days/hours (timezone aware), under the daily cap (default 20, hard max 40), one email per tick with randomised delay, duplicate guard, suppression list, identical-body guard, plain text with an opt-out line. Replies/bounces are detected by read-only IMAP (`In-Reply-To`/`References` match against stored `Message-ID`, sender fallback); nothing is marked read, moved, deleted or auto-answered. All status changes go through one validated state machine and an append-only event log. Follow-ups are drafts needing approval; after 3 attempts the person becomes `no_response`.

## Tools used
Node 20, TypeScript, Express, better-sqlite3, zod, pino, Nodemailer, imapflow, mailparser, node-cron, cheerio, csv-parse, pdf-parse, mammoth, Vitest; React, Vite, Tailwind, TanStack Query, Recharts, dnd-kit; Ollama. **Cost: $0.**

## Limitations
- Public sources give partial coverage; many people will have no email until you add one.
- Analytics bucket days/hours using the current UTC offset of your timezone (DST shifts are approximate).
- Local 7B models can produce weaker drafts; always review.
- Single user, single process; SQLite needs a persistent disk.
- Cold email from a personal mailbox carries deliverability risk. Keep volumes low. Respect GDPR/DPDP: minimal data, and "Delete all my data" is provided.
