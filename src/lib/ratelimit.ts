import { createHmac } from "node:crypto";
import { isIP } from "node:net";

export type TrustedProxyProvider = "vercel" | "cloudflare" | "none";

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

function sanitizeCandidateIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate || candidate.includes("%")) return null;

  if (candidate.startsWith("[") && candidate.includes("]")) {
    return null;
  }

  // Strip IPv4-mapped IPv6 prefix (e.g. ::ffff:203.0.113.10 -> 203.0.113.10)
  const lower = candidate.toLowerCase();
  if (lower.startsWith("::ffff:")) {
    const mapped = candidate.slice(7);
    if (isIP(mapped) === 4) {
      candidate = mapped;
    }
  }

  const version = isIP(candidate);
  if (version === 0) return null;
  return version === 6 ? candidate.toLowerCase() : candidate;
}

export function getClientIp(
  request: Request,
  provider: TrustedProxyProvider = "vercel",
): string {
  if (provider === "none") {
    return "unknown";
  }

  if (provider === "cloudflare") {
    return sanitizeCandidateIp(request.headers.get("cf-connecting-ip")) ?? "unknown";
  }

  // Vercel overwrites x-vercel-forwarded-for and x-real-ip at the edge.
  // Never trust client-supplied multi-hop x-forwarded-for directly.
  const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const first = vercelForwarded.split(",")[0]?.trim();
    const valid = sanitizeCandidateIp(first);
    if (valid) return valid;
  }

  const realIp = sanitizeCandidateIp(request.headers.get("x-real-ip"));
  if (realIp) return realIp;

  return "unknown";
}

function expandIpv6(ip: string): string[] | null {
  const normalized = ip.toLowerCase();
  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string): string[] | null => {
    if (!side) return [];
    const parts = side.split(":");
    const result: string[] = [];
    for (const part of parts) {
      if (part.includes(".")) {
        if (isIP(part) !== 4) return null;
        const octets = part.split(".").map((n) => Number.parseInt(n, 10));
        if (octets.length !== 4 || octets.some((n) => Number.isNaN(n))) {
          return null;
        }
        const hi = ((octets[0]! << 8) | octets[1]!).toString(16).padStart(4, "0");
        const lo = ((octets[2]! << 8) | octets[3]!).toString(16).padStart(4, "0");
        result.push(hi, lo);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        result.push(part.padStart(4, "0"));
      }
    }
    return result;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0] ?? "");
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(halves[0] ?? "");
  const right = parseSide(halves[1] ?? "");
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<string>(missing).fill("0000"), ...right];
}

export function normalizeIpForRateLimit(ip: string): string {
  const cleaned = sanitizeCandidateIp(ip);
  if (!cleaned) return "unknown";
  if (isIP(cleaned) === 4) return cleaned;

  const groups = expandIpv6(cleaned);
  if (!groups) return cleaned;

  const prefix = groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+/, "") || "0");
  return `${prefix.join(":")}::/64`;
}

export function hashClientIp(ip: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`chat-ip-v1:${ip}`)
    .digest("hex")
    .slice(0, 32);
}

export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
): RateLimitResult {
  return memoryRateLimiter.check(key, options);
}
