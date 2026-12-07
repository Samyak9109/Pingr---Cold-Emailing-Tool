-- Written to be portable to Postgres later (TEXT JSON columns -> JSONB, INTEGER PK -> BIGSERIAL).
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT,
  name TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE profiles (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name TEXT, college TEXT, degree TEXT, grad_year INTEGER, hometown TEXT, current_city TEXT,
  target_roles TEXT NOT NULL DEFAULT '[]',
  skills TEXT NOT NULL DEFAULT '[]',
  past_companies TEXT NOT NULL DEFAULT '[]',
  experience TEXT NOT NULL DEFAULT '[]',
  education TEXT NOT NULL DEFAULT '[]',
  projects TEXT NOT NULL DEFAULT '[]',
  orgs_clubs TEXT NOT NULL DEFAULT '[]',
  hobbies TEXT NOT NULL DEFAULT '[]',
  summary TEXT,
  github_username TEXT, linkedin_url TEXT, portfolio_url TEXT,
  resume_text TEXT, resume_filename TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE companies (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  domain TEXT, careers_url TEXT, ats_type TEXT, ats_token TEXT, github_org TEXT, city TEXT, stage TEXT, size_band TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  source TEXT,
  last_enriched_at TEXT
);
CREATE UNIQUE INDEX idx_companies_name ON companies(name COLLATE NOCASE);

CREATE TABLE people (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  role_title TEXT,
  role_category TEXT NOT NULL DEFAULT 'other',
  location TEXT, college TEXT,
  past_companies TEXT NOT NULL DEFAULT '[]',
  skills TEXT NOT NULL DEFAULT '[]',
  github_username TEXT, github_url TEXT, linkedin_url TEXT, personal_site TEXT,
  email TEXT,
  email_status TEXT NOT NULL DEFAULT 'unknown',
  email_source TEXT,
  email_confirmed INTEGER NOT NULL DEFAULT 0,
  bio TEXT,
  source TEXT NOT NULL,
  source_url TEXT,
  do_not_contact INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(company_id, full_name)
);
CREATE INDEX idx_people_company ON people(company_id);
CREATE INDEX idx_people_email ON people(email);
CREATE INDEX idx_people_role ON people(role_category);

CREATE TABLE hiring_signals (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  role_category TEXT, location TEXT,
  url TEXT NOT NULL,
  snippet TEXT,
  source TEXT NOT NULL,
  detected_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE(company_id, url)
);
CREATE INDEX idx_signals_company ON hiring_signals(company_id);
CREATE INDEX idx_signals_expiry ON hiring_signals(expires_at);

CREATE TABLE matches (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  score REAL NOT NULL,
  rank INTEGER NOT NULL,
  reasons TEXT NOT NULL DEFAULT '[]',
  top_reason TEXT,
  top_type TEXT,
  computed_at TEXT NOT NULL,
  UNIQUE(user_id, person_id)
);
CREATE INDEX idx_matches_rank ON matches(user_id, rank);

CREATE TABLE templates (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  subject_tpl TEXT NOT NULL,
  body_tpl TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_templates_user ON templates(user_id, kind);

CREATE TABLE drafts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'first',
  outreach_id INTEGER,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'generated',
  regen_count INTEGER NOT NULL DEFAULT 0,
  attach_resume INTEGER NOT NULL DEFAULT 1,
  model TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_drafts_user_status ON drafts(user_id, status);
CREATE INDEX idx_drafts_person ON drafts(person_id);
CREATE INDEX idx_drafts_outreach ON drafts(outreach_id);

CREATE TABLE outreach (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
  active_draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
  template_id INTEGER,
  message_id TEXT,
  status TEXT NOT NULL,
  attempt_no INTEGER NOT NULL DEFAULT 0,
  connection_type TEXT,
  attach_resume INTEGER NOT NULL DEFAULT 1,
  scheduled_for TEXT, sent_at TEXT, replied_at TEXT, call_at TEXT,
  notes TEXT,
  followup_due_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_outreach_status ON outreach(status);
CREATE INDEX idx_outreach_sent_at ON outreach(sent_at);
CREATE INDEX idx_outreach_person ON outreach(person_id);
CREATE INDEX idx_outreach_user ON outreach(user_id);
CREATE INDEX idx_outreach_message ON outreach(message_id);

CREATE TABLE outreach_events (
  id INTEGER PRIMARY KEY,
  outreach_id INTEGER NOT NULL REFERENCES outreach(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_events_outreach ON outreach_events(outreach_id);
CREATE INDEX idx_events_type ON outreach_events(type, created_at);

CREATE TABLE send_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  timezone TEXT NOT NULL,
  send_days TEXT NOT NULL,
  send_start_hour INTEGER NOT NULL,
  send_end_hour INTEGER NOT NULL,
  daily_cap INTEGER NOT NULL,
  min_delay_sec INTEGER NOT NULL,
  max_delay_sec INTEGER NOT NULL
);

CREATE TABLE mail_credentials (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  secret_enc TEXT NOT NULL,
  smtp_host TEXT NOT NULL, smtp_port INTEGER NOT NULL,
  imap_host TEXT NOT NULL, imap_port INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE suppression_list (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE usage_counters (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_start TEXT NOT NULL,
  drafts_used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, period_start)
);
-- one row per draft generated/regenerated; powers the rolling 7-day quota
CREATE TABLE draft_usage (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_draft_usage ON draft_usage(user_id, created_at);

CREATE TABLE job_queue (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  run_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_jobs_status ON job_queue(status, run_at);
