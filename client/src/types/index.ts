export * from './status';
export interface Experience { company: string; role: string; duration: string }
export interface Education { school: string; degree: string; year: string }
export interface Project { name: string; stack: string[]; summary: string }
export interface Profile {
  name: string; college: string; degree: string; grad_year: number | null; hometown: string; current_city: string;
  target_roles: string[]; skills: string[]; past_companies: string[]; experience: Experience[]; education: Education[]; projects: Project[];
  orgs_clubs: string[]; hobbies: string[]; summary: string; github_username: string; linkedin_url: string; portfolio_url: string;
  resume_filename?: string | null; has_resume?: boolean; resume_text?: string;
}
export interface Reason { type: string; label: string; weight: number }
export interface MatchRow {
  rank: number; score: number; reasons: Reason[]; top_reason: string | null; top_type: string | null; person_id: number; full_name: string;
  role_title: string | null; role_category: string; location: string | null; email: string | null; email_status: string; email_confirmed: number;
  source: string; source_url: string | null; github_url: string | null; linkedin_url: string | null; bio: string | null; skills: string[]; college: string | null;
  company_id: number; company_name: string; company_stage: string | null; company_domain: string | null; hiring_count: number; hiring_title: string | null; hiring_url: string | null; outreach_status: string | null;
}
export interface Draft {
  id: number; person_id: number; kind: string; outreach_id: number | null; subject: string; body: string; status: string; regen_count: number; attach_resume: number; model: string | null;
  full_name: string; role_title: string | null; email: string | null; email_status: string; email_confirmed: number; company_name: string; top_reason: string | null; top_type: string | null; hiring_title: string | null; outreach_status: string | null;
}
export interface Outreach {
  id: number; person_id: number; status: import('./status').OutreachStatus; attempt_no: number; connection_type: string | null; scheduled_for: string | null; sent_at: string | null;
  replied_at: string | null; call_at: string | null; notes: string | null; followup_due_at: string | null; full_name: string; role_title: string | null; role_category: string;
  email: string | null; company_name: string; company_stage: string | null; top_reason: string | null; last_activity: string | null; pending_followup_drafts: number; created_at: string; updated_at: string;
}
export interface OutreachEvent { id: number; type: string; meta: Record<string, unknown>; created_at: string }
export interface Template { id: number; kind: 'first' | 'followup' | 'thankyou'; name: string; subject_tpl: string; body_tpl: string; is_default: number }
export interface Usage { month: { used: number; limit: number; remaining: number }; week: { used: number; limit: number; remaining: number } }
export interface SendSettings { timezone: string; send_days: number[]; send_start_hour: number; send_end_hour: number; daily_cap: number; min_delay_sec: number; max_delay_sec: number }
