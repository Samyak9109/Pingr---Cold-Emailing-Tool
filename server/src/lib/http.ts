// The ONLY outbound fetch helper for scraping / third-party APIs.
// (The LLM client talks to the operator-configured Ollama/OpenAI-compatible endpoint directly, since that is
// usually localhost and is not user-controlled input.)
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { env } from '../env.js';
import { AppError } from './errors.js';
import { HostLimiter } from './rateLimit.js';
import { assertPublicUrl, type PublicTarget } from './ssrf.js';

export interface FetchOpts {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** obey robots.txt (use for HTML pages) */
  robots?: boolean;
  /** use ETag / Last-Modified conditional requests (GET only) */
  cache?: boolean;
}
export interface FetchResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  url: string;
  body: Buffer;
  fromCache: boolean;
  text(): string;
  json<T>(): T;
}

export const USER_AGENT = `PingrBot/1.0 (+contact: ${env.SCRAPER_CONTACT})`;
const limiter = new HostLimiter(env.SCRAPER_MIN_DELAY_MS);
const cache = new Map<string, { etag?: string; lastModified?: string; body: Buffer; headers: http.IncomingHttpHeaders; status: number }>();

function once(
  target: PublicTarget,
  method: string,
  headers: Record<string, string>,
  body: string | Buffer | undefined,
  timeoutMs: number,
  maxBytes: number,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const lib = target.url.protocol === 'https:' ? https : http;
    const req = lib.request(
      target.url,
      {
        method,
        headers,
        timeout: timeoutMs,
        // Connect to the already-validated IP: defeats DNS rebinding between check and connect.
        lookup: ((_h: string, o: { all?: boolean }, cb: (e: null, a: unknown, f?: number) => void) => {
          if (o && o.all) cb(null, [{ address: target.address, family: target.family }]);
          else cb(null, target.address, target.family);
        }) as never,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (c: Buffer) => {
          total += c.length;
          if (total > maxBytes) {
            req.destroy(new AppError(502, 'RESPONSE_TOO_LARGE', 'Response too large'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new AppError(504, 'FETCH_TIMEOUT', 'Request timed out')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function decode(buf: Buffer, headers: http.IncomingHttpHeaders, maxBytes: number): Buffer {
  const enc = String(headers['content-encoding'] ?? '').toLowerCase();
  try {
    if (enc === 'gzip') return zlib.gunzipSync(buf, { maxOutputLength: maxBytes });
    if (enc === 'deflate') return zlib.inflateSync(buf, { maxOutputLength: maxBytes });
  } catch {
    throw new AppError(502, 'BAD_ENCODING', 'Could not decode response');
  }
  return buf;
}

export async function safeFetch(urlStr: string, opts: FetchOpts = {}): Promise<FetchResult> {
  const maxRedirects = opts.maxRedirects ?? 5;
  const maxBytes = opts.maxBytes ?? 3_000_000;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  let method = (opts.method ?? 'GET').toUpperCase();
  let body = opts.body;
  let current = urlStr;
  const cacheKey = urlStr;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const target = await assertPublicUrl(current); // re-validated on EVERY hop
    if (opts.robots && !(await robotsAllowed(target.url))) {
      throw new AppError(403, 'ROBOTS_DISALLOWED', `robots.txt disallows fetching ${target.url.origin}${target.url.pathname}`);
    }
    const headers: Record<string, string> = { 'user-agent': USER_AGENT, accept: '*/*', 'accept-encoding': 'gzip', ...(opts.headers ?? {}) };
    const cached = opts.cache && method === 'GET' && hop === 0 ? cache.get(cacheKey) : undefined;
    if (cached?.etag) headers['if-none-match'] = cached.etag;
    if (cached?.lastModified) headers['if-modified-since'] = cached.lastModified;
    if (body && !headers['content-length']) headers['content-length'] = String(Buffer.byteLength(body));

    const res = await limiter.run(target.url.host, () => once(target, method, headers, body, timeoutMs, maxBytes));

    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
      current = new URL(String(res.headers.location), target.url).toString();
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
        method = 'GET';
        body = undefined;
      }
      continue;
    }
    if (res.status === 304 && cached) return build(current, cached.status, cached.headers, cached.body, true);
    const decoded = decode(res.body, res.headers, maxBytes);
    if (opts.cache && method === 'GET' && res.status === 200 && (res.headers.etag || res.headers['last-modified'])) {
      cache.set(cacheKey, {
        etag: res.headers.etag as string | undefined,
        lastModified: res.headers['last-modified'] as string | undefined,
        body: decoded,
        headers: res.headers,
        status: res.status,
      });
    }
    return build(current, res.status, res.headers, decoded, false);
  }
  throw new AppError(502, 'TOO_MANY_REDIRECTS', 'Too many redirects');
}

function build(url: string, status: number, headers: http.IncomingHttpHeaders, body: Buffer, fromCache: boolean): FetchResult {
  return {
    status,
    headers,
    url,
    body,
    fromCache,
    text: () => body.toString('utf8'),
    json: <T>() => JSON.parse(body.toString('utf8')) as T,
  };
}

/** GET JSON and throw a clear error on non-2xx. */
export async function fetchJson<T>(url: string, opts: FetchOpts = {}): Promise<T> {
  const r = await safeFetch(url, { ...opts, headers: { accept: 'application/json', ...(opts.headers ?? {}) } });
  if (r.status < 200 || r.status >= 300) throw new AppError(502, 'UPSTREAM_ERROR', `${new URL(url).host} responded ${r.status}`);
  try {
    return r.json<T>();
  } catch {
    throw new AppError(502, 'UPSTREAM_BAD_JSON', `${new URL(url).host} returned invalid JSON`);
  }
}

// ---- robots.txt -----------------------------------------------------------
export interface RobotsRules {
  allow: string[];
  disallow: string[];
}

export function parseRobots(text: string, agent = 'pingrbot'): RobotsRules {
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let cur: { agents: string[]; allow: string[]; disallow: string[] } | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], allow: [], disallow: [] };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!cur) continue;
      if (key === 'allow') cur.allow.push(val);
      else if (key === 'disallow') cur.disallow.push(val);
    }
  }
  const specific = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes('*'));
  return { allow: chosen.flatMap((g) => g.allow).filter(Boolean), disallow: chosen.flatMap((g) => g.disallow).filter(Boolean) };
}

function ruleMatches(rule: string, path: string): boolean {
  const re = new RegExp('^' + rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
  return re.test(path);
}

export function robotsAllows(rules: RobotsRules, path: string): boolean {
  let best = { len: -1, allow: true };
  for (const r of rules.disallow) if (ruleMatches(r, path) && r.length > best.len) best = { len: r.length, allow: false };
  for (const r of rules.allow) if (ruleMatches(r, path) && r.length >= best.len) best = { len: r.length, allow: true };
  return best.allow;
}

const robotsCache = new Map<string, { at: number; rules: RobotsRules | 'deny' }>();
async function robotsAllowed(url: URL): Promise<boolean> {
  const key = url.origin;
  let entry = robotsCache.get(key);
  if (!entry || Date.now() - entry.at > 6 * 3600_000) {
    try {
      const r = await safeFetch(`${url.origin}/robots.txt`, { maxBytes: 500_000, timeoutMs: 8000 });
      if (r.status >= 500) entry = { at: Date.now(), rules: 'deny' };
      else if (r.status >= 400) entry = { at: Date.now(), rules: { allow: [], disallow: [] } };
      else entry = { at: Date.now(), rules: parseRobots(r.text()) };
    } catch {
      entry = { at: Date.now(), rules: 'deny' }; // be conservative if robots.txt cannot be read
    }
    robotsCache.set(key, entry);
  }
  if (entry.rules === 'deny') return false;
  return robotsAllows(entry.rules, url.pathname + url.search);
}
