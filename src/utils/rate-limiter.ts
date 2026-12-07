/**
 * Fixed-window, in-memory rate limiter keyed by client (IP) and bucket name.
 * In-memory is enough for a single Strapi instance. With several instances, move this to Redis.
 */
import { timingSafeEqual } from 'node:crypto';

export class FixedWindowLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;

  private readonly maxEntries: number;

  constructor(maxEntries = 50_000) {
    this.maxEntries = maxEntries;
  }

  /** Records one hit. Returns whether it is allowed and how many seconds until the window resets. */
  hit(key: string, max: number, windowMs: number, now = Date.now()): { allowed: boolean; retryAfterSec: number; remaining: number } {
    this.sweep(now);
    let entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      this.hits.set(key, entry);
    }
    entry.count += 1;
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return { allowed: entry.count <= max, retryAfterSec, remaining: Math.max(0, max - entry.count) };
  }

  private sweep(now: number) {
    if (now - this.lastSweep < 60_000 && this.hits.size < this.maxEntries) return;
    this.lastSweep = now;
    for (const [key, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(key);
    // Hard cap: if still too big (attack with many IPs), drop the oldest entries.
    if (this.hits.size >= this.maxEntries) {
      const excess = this.hits.size - Math.floor(this.maxEntries * 0.9);
      let i = 0;
      for (const key of this.hits.keys()) {
        if (i++ >= excess) break;
        this.hits.delete(key);
      }
    }
  }
}

/**
 * The client IP used as the limiter key. When the request comes through our own frontend proxy, the proxy
 * proves itself with INTERNAL_PROXY_SECRET and passes the visitor IP in `x-client-ip`. Anyone else's
 * `x-client-ip` is ignored, so the header cannot be used to dodge the limit.
 */
/**
 * IPv6 hosts usually own a whole /64, so rotating addresses inside it must not reset the limit.
 * IPv4 (and IPv4-mapped IPv6) addresses are used as they are.
 */
export function normalizeIp(ip: string): string {
  const value = ip.trim().toLowerCase();
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  if (!value.includes(':')) return value;
  const [head, tail = ''] = value.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail ? tail.split(':') : [];
  const missing = value.includes('::') ? 8 - headParts.length - tailParts.length : 0;
  const full = [...headParts, ...Array(Math.max(missing, 0)).fill('0'), ...tailParts];
  return `${full.slice(0, 4).map((h) => (h || '0').replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

export function clientKey(
  headers: Record<string, string | string[] | undefined>,
  socketIp: string,
  proxySecret = process.env.INTERNAL_PROXY_SECRET || '',
): string {
  const header = (name: string) => {
    const v = headers[name];
    return Array.isArray(v) ? v[0] : v;
  };
  const presented = header('x-internal-proxy-secret') || '';
  if (proxySecret && presented && timingSafeEqualStr(presented, proxySecret)) {
    const forwarded = (header('x-client-ip') || '').trim();
    if (/^[0-9a-fA-F:.]{3,45}$/.test(forwarded)) return normalizeIp(forwarded);
  }
  return socketIp ? normalizeIp(socketIp) : 'unknown';
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
