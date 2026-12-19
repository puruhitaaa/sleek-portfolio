import { lt, sql } from "drizzle-orm";
import { after } from "next/server";
import { db } from "@/server/db";
import { chatRateLimits } from "@/server/db/schema";
import {
  MAX_CONCURRENT_GLOBAL,
  MAX_CONCURRENT_PER_IP,
  UNKNOWN_PROD_ENDPOINT_RPD,
  UNKNOWN_PROD_ENDPOINT_RPM,
} from "./config";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;
const MAX_BLOCKED_KEYS = 5_000;
const CLEANUP_INTERVAL_MS = 60 * 60_000;

export interface ChatRateLimitLimits {
  endpointIpRpm: number;
  endpointIpRpd: number;
  ipRpm: number;
  ipRpd: number;
  globalRpm: number;
  globalRpd: number;
}

export interface ChatRateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  scope?: "endpoint_rpm" | "endpoint_rpd" | "ip_rpm" | "ip_rpd" | "global_rpm" | "global_rpd";
}

const blockedUntil = new Map<string, number>();
const activeByIp = new Map<string, number>();
let activeGlobal = 0;
let lastCleanupAt = 0;

function pruneBlockedMap(now: number) {
  for (const [key, expiresAt] of blockedUntil.entries()) {
    if (expiresAt <= now) {
      blockedUntil.delete(key);
    }
  }
  if (blockedUntil.size >= MAX_BLOCKED_KEYS) {
    const excess = blockedUntil.size - Math.floor(MAX_BLOCKED_KEYS * 0.8);
    let removed = 0;
    for (const key of blockedUntil.keys()) {
      blockedUntil.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function markBlocked(key: string, resetAtMs: number, now = Date.now()) {
  if (resetAtMs <= now) return;
  if (blockedUntil.size >= MAX_BLOCKED_KEYS) {
    pruneBlockedMap(now);
  }
  blockedUntil.set(key, resetAtMs);
}

export function getBlockedRetryAfterSeconds(
  keys: string[],
  now = Date.now(),
): number | null {
  let maxRemainingMs = 0;
  for (const key of keys) {
    const expiresAt = blockedUntil.get(key);
    if (expiresAt === undefined) continue;
    if (expiresAt <= now) {
      blockedUntil.delete(key);
      continue;
    }
    const remaining = expiresAt - now;
    if (remaining > maxRemainingMs) {
      maxRemainingMs = remaining;
    }
  }
  if (maxRemainingMs <= 0) return null;
  return Math.max(1, Math.ceil(maxRemainingMs / 1000));
}

export function buildEndpointBucketKeys(ipHash: string): string[] {
  return [`chat:ep:rpm:${ipHash}`, `chat:ep:rpd:${ipHash}`];
}

export function buildLlmBucketKeys(ipHash: string): string[] {
  return [
    `chat:llm:rpm:${ipHash}`,
    `chat:llm:rpd:${ipHash}`,
    "chat:llm:global:rpm",
    "chat:llm:global:rpd",
  ];
}

export function tryAcquireConcurrencySlot(ipHash: string): (() => void) | null {
  const currentForIp = activeByIp.get(ipHash) ?? 0;
  if (
    currentForIp >= MAX_CONCURRENT_PER_IP ||
    activeGlobal >= MAX_CONCURRENT_GLOBAL
  ) {
    return null;
  }

  activeByIp.set(ipHash, currentForIp + 1);
  activeGlobal += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeGlobal = Math.max(0, activeGlobal - 1);
    const nextForIp = (activeByIp.get(ipHash) ?? 1) - 1;
    if (nextForIp <= 0) {
      activeByIp.delete(ipHash);
    } else {
      activeByIp.set(ipHash, nextForIp);
    }
  };
}

export function scheduleExpiredCleanup(now = Date.now()) {
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
  lastCleanupAt = now;

  try {
    after(async () => {
      try {
        const cutoff = new Date(Date.now() - DAY_MS);
        await db
          .delete(chatRateLimits)
          .where(lt(chatRateLimits.resetAt, cutoff));
      } catch (err) {
        console.error(
          "[chat-ratelimit] cleanup failed:",
          err instanceof Error ? err.message : "unknown",
        );
      }
    });
  } catch {
    // Outside Next.js request scope (e.g. unit tests); skip background cleanup.
  }
}

async function consumeBucket(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<{ allowed: boolean; resetAtMs: number }> {
  const resetAt = new Date(now + windowMs);
  const resetAtIso = resetAt.toISOString();

  const [row] = await db
    .insert(chatRateLimits)
    .values({
      key,
      count: 1,
      resetAt,
      updatedAt: new Date(now),
    })
    .onConflictDoUpdate({
      target: chatRateLimits.key,
      set: {
        count: sql`CASE WHEN ${chatRateLimits.resetAt} <= NOW() THEN 1 ELSE ${chatRateLimits.count} + 1 END`,
        resetAt: sql`CASE WHEN ${chatRateLimits.resetAt} <= NOW() THEN ${resetAtIso}::timestamptz ELSE ${chatRateLimits.resetAt} END`,
        updatedAt: sql`NOW()`,
      },
    })
    .returning({
      count: chatRateLimits.count,
      resetAt: chatRateLimits.resetAt,
    });

  if (!row) {
    throw new Error("Rate limit counter upsert returned no row");
  }

  const resetAtMs =
    row.resetAt instanceof Date
      ? row.resetAt.getTime()
      : new Date(row.resetAt).getTime();

  const allowed = row.count <= limit;
  if (!allowed) {
    markBlocked(key, resetAtMs, now);
  }

  return { allowed, resetAtMs };
}

function toRetryAfterSeconds(resetAtMs: number, now: number): number {
  return Math.max(1, Math.ceil((resetAtMs - now) / 1000));
}

export async function checkEndpointRateLimit(
  ipHash: string,
  isUnknownInProd: boolean,
  limits: Pick<ChatRateLimitLimits, "endpointIpRpm" | "endpointIpRpd">,
  now = Date.now(),
): Promise<ChatRateLimitDecision> {
  const rpmLimit = isUnknownInProd
    ? Math.min(limits.endpointIpRpm, UNKNOWN_PROD_ENDPOINT_RPM)
    : limits.endpointIpRpm;
  const rpdLimit = isUnknownInProd
    ? Math.min(limits.endpointIpRpd, UNKNOWN_PROD_ENDPOINT_RPD)
    : limits.endpointIpRpd;

  const [rpmKey, rpdKey] = buildEndpointBucketKeys(ipHash);

  const rpmResult = await consumeBucket(rpmKey!, rpmLimit, MINUTE_MS, now);
  if (!rpmResult.allowed) {
    return {
      allowed: false,
      retryAfterSeconds: toRetryAfterSeconds(rpmResult.resetAtMs, now),
      scope: "endpoint_rpm",
    };
  }

  const rpdResult = await consumeBucket(rpdKey!, rpdLimit, DAY_MS, now);
  if (!rpdResult.allowed) {
    return {
      allowed: false,
      retryAfterSeconds: toRetryAfterSeconds(rpdResult.resetAtMs, now),
      scope: "endpoint_rpd",
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function checkLlmRateLimit(
  ipHash: string,
  limits: Pick<
    ChatRateLimitLimits,
    "ipRpm" | "ipRpd" | "globalRpm" | "globalRpd"
  >,
  now = Date.now(),
): Promise<ChatRateLimitDecision> {
  const [ipRpmKey, ipRpdKey, globalRpmKey, globalRpdKey] =
    buildLlmBucketKeys(ipHash);

  const checks: Array<{
    key: string;
    limit: number;
    windowMs: number;
    scope: NonNullable<ChatRateLimitDecision["scope"]>;
  }> = [
    { key: ipRpmKey!, limit: limits.ipRpm, windowMs: MINUTE_MS, scope: "ip_rpm" },
    { key: ipRpdKey!, limit: limits.ipRpd, windowMs: DAY_MS, scope: "ip_rpd" },
    {
      key: globalRpmKey!,
      limit: limits.globalRpm,
      windowMs: MINUTE_MS,
      scope: "global_rpm",
    },
    {
      key: globalRpdKey!,
      limit: limits.globalRpd,
      windowMs: DAY_MS,
      scope: "global_rpd",
    },
  ];

  for (const check of checks) {
    const result = await consumeBucket(
      check.key,
      check.limit,
      check.windowMs,
      now,
    );
    if (!result.allowed) {
      return {
        allowed: false,
        retryAfterSeconds: toRetryAfterSeconds(result.resetAtMs, now),
        scope: check.scope,
      };
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetChatRateLimitState() {
  blockedUntil.clear();
  activeByIp.clear();
  activeGlobal = 0;
  lastCleanupAt = 0;
}
