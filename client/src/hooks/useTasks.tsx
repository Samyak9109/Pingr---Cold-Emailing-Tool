import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import { useToast } from './useToast';

export interface Task {
  id: string; kind: string; label: string; status: 'running' | 'done' | 'error'; total: number | null; done: number; message: string;
  summary?: string; error?: string; started_at: string; finished_at?: string;
}
interface Ctx { tasks: Task[]; watch: (id: string, doneMessage?: string) => void; dismiss: (id: string) => void; running: (kind: string) => boolean }
const C = createContext<Ctx>({ tasks: [], watch: () => {}, dismiss: () => {}, running: () => false });
export const useTasks = () => useContext(C);

/** Polls /api/tasks so long jobs (resume parsing, people search, drafting…) show progress on every page and survive navigation. */
export function TaskProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const watched = useRef(new Map<string, string | undefined>());
  const notified = useRef(new Set<string>());
  const qc = useQueryClient();
  const { toast } = useToast();
  const [kick, setKick] = useState(0);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      let anyRunning = false;
      try {
        const { items } = await api<{ items: Task[] }>('/tasks');
        if (stop) return;
        setTasks(items);
        anyRunning = items.some((t) => t.status === 'running');
        for (const t of items) {
          if (t.status === 'running' || !watched.current.has(t.id) || notified.current.has(t.id)) continue;
          notified.current.add(t.id);
          toast(t.status === 'done' ? t.summary ?? watched.current.get(t.id) ?? 'Done' : `${t.label} failed: ${t.error}`, t.status === 'done' ? 'ok' : 'error');
          qc.invalidateQueries(); // data changed: refresh every list
        }
      } catch { /* server restarting; try again */ }
      if (!stop) timer = setTimeout(tick, anyRunning || watched.current.size > notified.current.size ? 1000 : 8000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [kick, qc, toast]);

  const watch = useCallback((id: string, doneMessage?: string) => { watched.current.set(id, doneMessage); setKick((k) => k + 1); }, []);
  const dismiss = useCallback((id: string) => { setTasks((t) => t.filter((x) => x.id !== id)); api(`/tasks/${id}`, { method: 'DELETE' }).catch(() => {}); }, []);
  const running = useCallback((kind: string) => tasks.some((t) => t.kind === kind && t.status === 'running'), [tasks]);
  return <C.Provider value={{ tasks, watch, dismiss, running }}>{children}</C.Provider>;
}
