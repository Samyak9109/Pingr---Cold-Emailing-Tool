export interface ProfileRow {
  id: number; user_id: number; name: string | null; college: string | null; degree: string | null; grad_year: number | null;
  hometown: string | null; current_city: string | null; target_roles: string; skills: string; past_companies: string;
  experience: string; education: string; projects: string; orgs_clubs: string; hobbies: string; summary: string | null;
  github_username: string | null; linkedin_url: string | null; portfolio_url: string | null; resume_text: string | null;
  resume_filename: string | null; updated_at: string;
}
export interface CompanyRow {
  id: number; name: string; domain: string | null; careers_url: string | null; ats_type: string | null; ats_token: string | null;
  github_org: string | null; city: string | null; stage: string | null; size_band: string | null; tags: string; source: string | null;
  last_enriched_at: string | null;
}
export interface PersonRow {
  id: number; company_id: number; full_name: string; role_title: string | null; role_category: string; location: string | null;
  college: string | null; past_companies: string; skills: string; github_username: string | null; github_url: string | null;
  linkedin_url: string | null; personal_site: string | null; email: string | null; email_status: string; email_source: string | null;
  email_confirmed: number; bio: string | null; source: string; source_url: string | null; do_not_contact: number;
  created_at: string; updated_at: string;
}
export interface SignalRow {
  id: number; company_id: number; title: string; role_category: string | null; location: string | null; url: string;
  snippet: string | null; source: string; detected_at: string; expires_at: string;
}
export interface TemplateRow {
  id: number; user_id: number; kind: string; name: string; subject_tpl: string; body_tpl: string; is_default: number; updated_at: string;
}
export interface DraftRow {
  id: number; user_id: number; person_id: number; template_id: number | null; kind: string; outreach_id: number | null;
  subject: string; body: string; status: string; regen_count: number; attach_resume: number; model: string | null;
  created_at: string; updated_at: string;
}
export interface OutreachRow {
  id: number; user_id: number; person_id: number; draft_id: number | null; active_draft_id: number | null; template_id: number | null;
  message_id: string | null; status: string; attempt_no: number; connection_type: string | null; attach_resume: number;
  scheduled_for: string | null; sent_at: string | null; replied_at: string | null; call_at: string | null; notes: string | null;
  followup_due_at: string | null; created_at: string; updated_at: string;
}
export interface SendSettingsRow {
  user_id: number; timezone: string; send_days: string; send_start_hour: number; send_end_hour: number; daily_cap: number;
  min_delay_sec: number; max_delay_sec: number;
}
export interface JobRow {
  id: number; kind: string; payload: string; run_at: string; status: string; attempts: number; last_error: string | null;
  created_at: string; updated_at: string;
}
