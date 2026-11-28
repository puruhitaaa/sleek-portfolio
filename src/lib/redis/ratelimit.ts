import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { env } from "@/env";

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

let cachedRedis: Redis | null = null;
const upstashLimiters = new Map<string, Ratelimit>();

function getUpstashRatelimit(options: RateLimitOptions): Ratelimit | null {
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
    return null;
  }

  if (!cachedRedis) {
    cachedRedis = new Redis({
      url: env.UPSTASH_REDIS_REST_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN,
    });
  }

  const windowSeconds = Math.max(1, Math.ceil(options.windowMs / 1000));
  const cacheKey = `${options.limit}:${windowSeconds}`;
  let limiter = upstashLimiters.get(cacheKey);

  if (!limiter) {
    limiter = new Ratelimit({
      redis: cachedRedis,
      limiter: Ratelimit.slidingWindow(options.limit, `${windowSeconds} s`),
      analytics: false,
      prefix: "@upstash/ratelimit",
    });
    upstashLimiters.set(cacheKey, limiter);
  }

  return limiter;
}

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

export async function checkRateLimit(
  key: string,
  options: RateLimitOptions,
): Promise<RateLimitResult> {
  const upstash = getUpstashRatelimit(options);
  if (upstash) {
    try {
      const res = await upstash.limit(key);
      return {
        success: res.success,
        limit: res.limit,
        remaining: res.remaining,
        reset: res.reset,
      };
    } catch (error) {
      console.error("Upstash ratelimit error; falling back to memory:", error);
    }
  }

  return memoryRateLimiter.check(key, options);
}
