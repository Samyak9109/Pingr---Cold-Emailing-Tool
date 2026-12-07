import { useMutation, useQuery } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, uploadFile } from '../api/client';
import type { Profile } from '../types';
import { useTasks } from './useTasks';
import { useToast } from './useToast';

const APPLIED_KEY = 'pingr.resume.applied';

export const EMPTY_PROFILE: Profile = { name: '', college: '', degree: '', grad_year: null, hometown: '', current_city: '', target_roles: [], skills: [], past_companies: [], experience: [], education: [], projects: [], orgs_clubs: [], hobbies: [], summary: '', github_username: '', linkedin_url: '', portfolio_url: '' };

export interface ParserInfo { method: 'ollama' | 'openai_compatible' | 'heuristic'; configured: 'ollama' | 'openai_compatible' | 'off'; model: string; endpoint: string; fallback_reason: string | null }
interface ParseResp { extracted: any; resume_filename: string; resume_text: string; warning: string | null; truncated: boolean; llm_used: boolean; parser: ParserInfo }

export function describeParser(p: ParserInfo): string {
  if (p.method === 'ollama') return `Local Ollama · ${p.model} · ${p.endpoint}`;
  if (p.method === 'openai_compatible') return `LLM endpoint you configured · ${p.model} · ${p.endpoint}`;
  return 'Basic keyword extraction (no AI)';
}

interface Ctx {
  step: number; setStep: (n: number) => void;
  p: Profile; setP: React.Dispatch<React.SetStateAction<Profile>>; set: <K extends keyof Profile>(k: K, v: Profile[K]) => void;
  warning: string | null; parser: ParserInfo | null; fileName: string | null;
  upload: { mutate: (f: File) => void; isPending: boolean };
  readyToReview: boolean; ack: () => void;
}
const C = createContext<Ctx | null>(null);
export const useOnboarding = (): Ctx => { const c = useContext(C); if (!c) throw new Error('OnboardingProvider missing'); return c; };

/** Lives above the router outlet so an in-flight resume upload (and the wizard state) survive navigating to other tabs. */
export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const [step, setStep] = useState(1);
  const [p, setP] = useState<Profile>(EMPTY_PROFILE);
  const [warning, setWarning] = useState<string | null>(null);
  const [parser, setParser] = useState<ParserInfo | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [readyToReview, setReady] = useState(false);
  const existing = useQuery({ queryKey: ['profile'], queryFn: () => api<{ profile: Profile | null }>('/profile') });
  useEffect(() => { if (existing.data?.profile) setP((cur) => (cur.name || cur.skills.length ? cur : { ...EMPTY_PROFILE, ...existing.data!.profile! })); }, [existing.data]);

  const { tasks, watch } = useTasks();
  const apply = useCallback((r: ParseResp) => {
    const x = r.extracted;
    setP((cur) => ({
      ...cur, name: x.name || cur.name, summary: x.summary || cur.summary, skills: x.skills ?? [], experience: x.experience ?? [], education: x.education ?? [], projects: x.projects ?? [],
      college: x.college || cur.college, degree: x.degree || cur.degree, grad_year: x.grad_year ?? cur.grad_year, past_companies: x.past_companies ?? [],
      github_username: x.links?.github || cur.github_username, linkedin_url: x.links?.linkedin || cur.linkedin_url, portfolio_url: x.links?.portfolio || cur.portfolio_url,
      resume_filename: r.resume_filename, resume_text: r.resume_text,
    }));
    setWarning(r.warning); setParser(r.parser); setStep(2); setReady(true);
  }, []);
  // The server parses in the background (progress bar on every page). Upload returns immediately with a task id.
  const m = useMutation({
    mutationFn: (f: File) => { setFileName(f.name); return uploadFile<{ task_id: string; parser: ParserInfo }>('/resume/parse', f); },
    onSuccess: (r) => { setParser(r.parser); watch(r.task_id, 'Resume read. Open Onboarding to review it'); toast(`Reading your resume with ${describeParser(r.parser)}. Keep browsing; progress shows at the top.`); },
    onError: (e: Error) => toast(e.message, 'error'),
  });
  const parsing = tasks.some((t) => t.kind === 'resume_parse' && t.status === 'running');
  useEffect(() => { // pick up the finished result once, even if you were on another tab (or reloaded) meanwhile
    const done = tasks.find((t) => t.kind === 'resume_parse' && t.status === 'done');
    if (!done || localStorage.getItem(APPLIED_KEY) === done.id) return;
    localStorage.setItem(APPLIED_KEY, done.id);
    api<{ task: { result: ParseResp } }>(`/tasks/${done.id}`).then(({ task }) => apply(task.result)).catch(() => localStorage.removeItem(APPLIED_KEY));
  }, [tasks, apply]);
  const ack = useCallback(() => setReady(false), []);
  const set = useCallback(<K extends keyof Profile>(k: K, v: Profile[K]) => setP((cur) => ({ ...cur, [k]: v })), []);
  return <C.Provider value={{ step, setStep, p, setP, set, warning, parser, fileName, upload: { mutate: m.mutate, isPending: m.isPending || parsing }, readyToReview, ack }}>{children}</C.Provider>;
}
