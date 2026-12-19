import { createHash, timingSafeEqual } from "node:crypto";
import {
  checkRateLimit,
  getClientIp,
  normalizeIpForRateLimit,
  type TrustedProxyProvider,
} from "@/lib/ratelimit";
import { getHeaderOrigin } from "@/server/elysia/origin";

export const MIN_MCP_API_KEY_LENGTH = 32;

const AUTH_FAILURE_LIMIT = 20;
const AUTH_FAILURE_WINDOW_MS = 5 * 60_000;
const AUTH_REQUEST_LIMIT = 120;
const AUTH_REQUEST_WINDOW_MS = 60_000;
const MAX_BLOCKED_KEYS = 10_000;
const BEARER_HEADER_REGEX = /^Bearer ([^\s]+)$/i;

const authFailureBlockedUntil = new Map<string, number>();

export type BearerVerifyResult = "valid" | "invalid" | "unconfigured";

export type OriginValidationResult =
  | { allowed: true; origin: string | null }
  | { allowed: false; origin: null; reason: string };

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function verifyBearerSecret(
  authorizationHeader: string | null,
  expectedSecret: string | undefined,
): BearerVerifyResult {
  if (!expectedSecret || expectedSecret.length < MIN_MCP_API_KEY_LENGTH) {
    return "unconfigured";
  }

  if (!authorizationHeader) {
    return "invalid";
  }

  const match = BEARER_HEADER_REGEX.exec(authorizationHeader);
  const providedToken = match?.[1];
  if (!providedToken) {
    return "invalid";
  }

  return timingSafeEqual(sha256(providedToken), sha256(expectedSecret))
    ? "valid"
    : "invalid";
}

export function validateMcpOrigin(
  request: Request,
  allowedOrigins: Set<string>,
): OriginValidationResult {
  const originHeader = request.headers.get("origin");
  if (originHeader !== null) {
    const parsedOrigin = getHeaderOrigin(originHeader);
    if (!parsedOrigin || !allowedOrigins.has(parsedOrigin)) {
      return {
        allowed: false,
        origin: null,
        reason: "Forbidden: Untrusted origin",
      };
    }
    return { allowed: true, origin: parsedOrigin };
  }

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    return {
      allowed: false,
      origin: null,
      reason: "Forbidden: Cross-site request blocked",
    };
  }

  return { allowed: true, origin: null };
}

export function getMcpRateLimitIp(
  request: Request,
  proxyProvider: TrustedProxyProvider,
): string {
  return normalizeIpForRateLimit(getClientIp(request, proxyProvider));
}

function pruneBlockedEntries(now: number): void {
  for (const [key, expiresAt] of authFailureBlockedUntil.entries()) {
    if (expiresAt <= now) {
      authFailureBlockedUntil.delete(key);
    }
  }

  if (authFailureBlockedUntil.size >= MAX_BLOCKED_KEYS) {
    const excess =
      authFailureBlockedUntil.size - Math.floor(MAX_BLOCKED_KEYS * 0.8);
    let removed = 0;
    for (const key of authFailureBlockedUntil.keys()) {
      authFailureBlockedUntil.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function getMcpAuthLockoutRetryAfter(
  ip: string,
  now = Date.now(),
): number | null {
  const expiresAt = authFailureBlockedUntil.get(ip);
  if (expiresAt === undefined) return null;
  if (expiresAt <= now) {
    authFailureBlockedUntil.delete(ip);
    return null;
  }
  return Math.max(1, Math.ceil((expiresAt - now) / 1000));
}

export function recordMcpAuthFailure(ip: string): {
  limited: boolean;
  retryAfterSeconds: number;
} {
  const result = checkRateLimit(`mcp:auth-fail:${ip}`, {
    limit: AUTH_FAILURE_LIMIT,
    windowMs: AUTH_FAILURE_WINDOW_MS,
  });

  if (!result.success) {
    const now = Date.now();
    if (authFailureBlockedUntil.size >= MAX_BLOCKED_KEYS) {
      pruneBlockedEntries(now);
    }
    authFailureBlockedUntil.set(ip, result.reset);
    return {
      limited: true,
      retryAfterSeconds: Math.max(1, Math.ceil((result.reset - now) / 1000)),
    };
  }

  return { limited: false, retryAfterSeconds: 0 };
}

export function checkMcpRequestRateLimit(ip: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const result = checkRateLimit(`mcp:req:${ip}`, {
    limit: AUTH_REQUEST_LIMIT,
    windowMs: AUTH_REQUEST_WINDOW_MS,
  });

  if (!result.success) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((result.reset - Date.now()) / 1000),
      ),
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function clearMcpAuthBlocklist(): void {
  authFailureBlockedUntil.clear();
}
