const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Serialises requests per host (concurrency 1) with a minimum gap between request starts. */
export class HostLimiter {
  private tails = new Map<string, Promise<unknown>>();
  private lastStart = new Map<string, number>();
  constructor(private minDelayMs: number) {}

  run<T>(host: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(host) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        const wait = Math.max(0, (this.lastStart.get(host) ?? 0) + this.minDelayMs - Date.now());
        if (wait) await sleep(wait);
        this.lastStart.set(host, Date.now());
        return fn();
      });
    this.tails.set(host, next.catch(() => undefined));
    return next;
  }
}
