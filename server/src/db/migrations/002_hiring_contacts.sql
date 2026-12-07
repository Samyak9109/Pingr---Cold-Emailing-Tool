-- Contact emails that appear LITERALLY in public job postings (HN "Who is hiring", ATS descriptions).
-- Nothing here is guessed: every row stores the posting URL and the surrounding text as evidence.
CREATE TABLE hiring_contacts (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  context TEXT,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  signal_title TEXT,
  detected_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE(company_id, email)
);
CREATE INDEX idx_hiring_contacts_company ON hiring_contacts(company_id);
