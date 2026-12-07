export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}

async function handle<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!res.ok) throw new ApiError(res.status, data?.code ?? 'ERROR', data?.error ?? res.statusText ?? 'Request failed', data?.details);
  return data as T;
}

export function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = opts.body !== undefined;
  return fetch('/api' + path, {
    method: opts.method ?? (hasBody ? 'POST' : 'GET'),
    headers: hasBody ? { 'content-type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(opts.body) : undefined,
  }).then((r) => handle<T>(r));
}

/** The one shared upload helper (resume + CSV import both use it). */
export function uploadFile<T>(path: string, file: File, field = 'file'): Promise<T> {
  const fd = new FormData();
  fd.append(field, file);
  return fetch('/api' + path, { method: 'POST', body: fd }).then((r) => handle<T>(r));
}

export const qs = (o: Record<string, string | number | boolean | undefined | null>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
