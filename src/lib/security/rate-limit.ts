/**
 * In-memory sliding-window rate limiter (sliding log).
 *
 * Per-instance only: with several server instances each one keeps its own
 * window. That is acceptable for the demo tier. Swap in a shared store
 * (e.g. Redis via the Vercel Marketplace) for strict global limits.
 */

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Milliseconds until the next request would be allowed (0 if allowed). */
  retryAfterMs: number;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  /** Upper bound on tracked keys to cap memory; oldest keys are evicted first. */
  maxKeys?: number;
  now?: () => number;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(opts: RateLimiterOptions) {
    if (opts.limit < 1 || opts.windowMs < 1) throw new RangeError("limit and windowMs must be positive");
    this.limit = opts.limit;
    this.windowMs = opts.windowMs;
    this.maxKeys = opts.maxKeys ?? 10_000;
    this.now = opts.now ?? Date.now;
  }

  check(key: string): RateLimitResult {
    const now = this.now();
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > cutoff);

    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        retryAfterMs: Math.max(0, recent[0] + this.windowMs - now),
      };
    }

    recent.push(now);
    // Re-insert to keep Map insertion order ≈ LRU for eviction.
    this.hits.delete(key);
    this.hits.set(key, recent);
    this.evict();
    return { allowed: true, limit: this.limit, remaining: this.limit - recent.length, retryAfterMs: 0 };
  }

  reset(): void {
    this.hits.clear();
  }

  private evict(): void {
    while (this.hits.size > this.maxKeys) {
      const oldest = this.hits.keys().next().value;
      if (oldest === undefined) break;
      this.hits.delete(oldest);
    }
  }
}

/**
 * Best-effort client IP, most-specific proxy header first:
 * x-vercel-forwarded-for (Vercel) → x-real-ip → x-forwarded-for (first hop).
 * Falls back to a shared bucket when unknown.
 */
export function clientIp(headers: Headers): string {
  for (const header of ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"]) {
    const value = headers.get(header);
    if (value) {
      const first = value.split(",")[0]?.trim();
      if (first) return first;
    }
  }
  return "unknown";
}

const globalForLimiter = globalThis as unknown as { __preauthApiLimiter?: SlidingWindowRateLimiter };

/** Shared limiter for API routes: 30 requests per minute per IP by default. */
export const apiRateLimiter: SlidingWindowRateLimiter =
  globalForLimiter.__preauthApiLimiter ??
  (globalForLimiter.__preauthApiLimiter = new SlidingWindowRateLimiter({
    limit: Number(process.env.RATE_LIMIT_PER_MINUTE) || 30,
    windowMs: 60_000,
  }));
