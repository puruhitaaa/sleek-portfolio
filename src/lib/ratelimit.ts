export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

const MAX_MEMORY_KEYS = 10_000;

class InMemorySlidingWindowLimiter {
  private readonly store = new Map<string, number[]>();

  check(key: string, { limit, windowMs }: RateLimitOptions): RateLimitResult {
    const now = Date.now();
    const cutoff = now - windowMs;

    if (this.store.size >= MAX_MEMORY_KEYS) {
      this.prune(cutoff);
    }

    const existing = this.store.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= limit) {
      const oldest = active[0] ?? now;
      this.store.set(key, active);
      return {
        success: false,
        limit,
        remaining: 0,
        reset: oldest + windowMs,
      };
    }

    active.push(now);
    this.store.set(key, active);

    return {
      success: true,
      limit,
      remaining: Math.max(0, limit - active.length),
      reset: now + windowMs,
    };
  }

  private prune(cutoff: number) {
    for (const [key, timestamps] of this.store.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.store.delete(key);
      } else {
        this.store.set(key, active);
      }
    }

    // If still above capacity, evict oldest keys in insertion order
    if (this.store.size >= MAX_MEMORY_KEYS) {
      const excess = this.store.size - Math.floor(MAX_MEMORY_KEYS * 0.8);
      let removed = 0;
      for (const key of this.store.keys()) {
        this.store.delete(key);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }

  clear() {
    this.store.clear();
  }
}

export const memoryRateLimiter = new InMemorySlidingWindowLimiter();

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  return "unknown";
}

export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
): RateLimitResult {
  return memoryRateLimiter.check(key, options);
}
