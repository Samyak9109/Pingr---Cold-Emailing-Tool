/** SQLite returns JSON columns as strings. Always go through these helpers. */
export function safeJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
export function safeArr(value: unknown): string[] {
  const v = safeJson<unknown>(value, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
