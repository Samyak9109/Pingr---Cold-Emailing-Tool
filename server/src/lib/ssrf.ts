import dns from 'node:dns';
import net from 'node:net';
import { AppError } from './errors.js';

export interface PublicTarget {
  url: URL;
  address: string;
  family: 4 | 6;
}
export type Resolver = (host: string) => Promise<{ address: string; family: number }[]>;

const defaultResolver: Resolver = (host) => dns.promises.lookup(host, { all: true });

function isPrivateV4(ip: string): boolean {
  const o = ip.split('.').map(Number);
  if (o.length !== 4 || o.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = o as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

export function expandIpv6(input: string): number[] | null {
  let ip = input.split('%')[0]!.toLowerCase();
  const v4 = ip.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const o = v4[1]!.split('.').map(Number);
    if (o.some((n) => n > 255)) return null;
    ip = ip.slice(0, -v4[1]!.length) + (((o[0]! << 8) | o[1]!).toString(16)) + ':' + (((o[2]! << 8) | o[3]!).toString(16));
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  let groups: string[];
  if (halves.length === 2) {
    const fill = 8 - head.length - tail.length;
    if (fill < 0) return null;
    groups = [...head, ...Array<string>(fill).fill('0'), ...tail];
  } else groups = head;
  if (groups.length !== 8) return null;
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.some((n) => Number.isNaN(n)) ? null : nums;
}

function v4FromGroups(hi: number, lo: number): string {
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

function isPrivateV6(ip: string): boolean {
  const g = expandIpv6(ip);
  if (!g) return true;
  const zero = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
  if (zero(0, 8)) return true; // ::
  if (zero(0, 7) && g[7] === 1) return true; // ::1
  if (zero(0, 5) && g[5] === 0xffff) return isPrivateV4(v4FromGroups(g[6]!, g[7]!)); // ::ffff:a.b.c.d
  if (zero(0, 6)) return true; // IPv4-compatible (deprecated)
  if (g[0] === 0x64 && g[1] === 0xff9b && zero(2, 6)) return isPrivateV4(v4FromGroups(g[6]!, g[7]!)); // NAT64
  if (g[0] === 0x2002) return isPrivateV4(v4FromGroups(g[1]!, g[2]!)); // 6to4
  if ((g[0]! & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0]! & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0]! & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  return false;
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateV4(ip);
  if (net.isIPv6(ip)) return isPrivateV6(ip);
  return true; // unknown format: treat as unsafe
}

const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);

/** Validates scheme/host/port, resolves DNS, and rejects if ANY resolved address is non-public. */
export async function assertPublicUrl(raw: string, resolver: Resolver = defaultResolver): Promise<PublicTarget> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError(400, 'SSRF_BAD_URL', 'Invalid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new AppError(400, 'SSRF_BAD_SCHEME', 'Only http/https URLs are allowed');
  if (url.username || url.password) throw new AppError(400, 'SSRF_CREDENTIALS', 'URLs with credentials are not allowed');
  if (!ALLOWED_PORTS.has(url.port)) throw new AppError(400, 'SSRF_BAD_PORT', `Port ${url.port} is not allowed`);
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localdomain')) {
    throw new AppError(400, 'SSRF_BLOCKED_HOST', 'Host is not allowed');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new AppError(400, 'SSRF_PRIVATE_IP', 'Address is not public');
    return { url, address: host, family: net.isIPv6(host) ? 6 : 4 };
  }
  let addrs: { address: string; family: number }[];
  try {
    addrs = await resolver(host);
  } catch {
    throw new AppError(502, 'SSRF_DNS_FAILED', `Could not resolve ${host}`);
  }
  if (!addrs.length) throw new AppError(502, 'SSRF_DNS_FAILED', `Could not resolve ${host}`);
  if (addrs.some((a) => isPrivateIp(a.address))) throw new AppError(400, 'SSRF_PRIVATE_IP', 'Host resolves to a non-public address');
  const first = addrs[0]!;
  return { url, address: first.address, family: first.family === 6 ? 6 : 4 };
}
