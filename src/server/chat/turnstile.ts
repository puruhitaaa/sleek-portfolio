import {
  MAX_TURNSTILE_TOKEN_CHARS,
  TURNSTILE_ACTION,
  TURNSTILE_TIMEOUT_MS,
} from "./config";

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const LOCAL_DEV_HOSTNAMES = new Set(["localhost", "127.0.0.1"]);

export interface VerifyTurnstileParams {
  token: string;
  secret: string | undefined;
  rawHostnames: string | undefined;
  remoteIp?: string;
  isProduction: boolean;
}

export interface VerifyTurnstileResult {
  ok: boolean;
  reason?:
    | "missing_config"
    | "invalid_token"
    | "siteverify_error"
    | "verification_failed"
    | "action_mismatch"
    | "hostname_mismatch";
}

interface TurnstileSiteverifyResponse {
  success?: unknown;
  action?: unknown;
  hostname?: unknown;
  "error-codes"?: unknown;
}

export function parseTurnstileHostnames(
  raw: string | undefined,
  isProduction: boolean,
): { allowed: Set<string>; strippedLocalhost: boolean } {
  const allowed = new Set<string>();
  let strippedLocalhost = false;
  if (!raw) return { allowed, strippedLocalhost };

  for (const part of raw.split(",")) {
    const hostname = part.trim().toLowerCase();
    if (!hostname) continue;
    if (isProduction && LOCAL_DEV_HOSTNAMES.has(hostname)) {
      strippedLocalhost = true;
      continue;
    }
    allowed.add(hostname);
  }

  return { allowed, strippedLocalhost };
}

export async function verifyTurnstileToken({
  token,
  secret,
  rawHostnames,
  remoteIp,
  isProduction,
}: VerifyTurnstileParams): Promise<VerifyTurnstileResult> {
  if (!secret || !rawHostnames) {
    return { ok: false, reason: "missing_config" };
  }

  const { allowed: expectedHostnames, strippedLocalhost } =
    parseTurnstileHostnames(rawHostnames, isProduction);

  if (strippedLocalhost) {
    console.error(
      "[turnstile] TURNSTILE_HOSTNAMES contained localhost/127.0.0.1 in production; rejected those entries.",
    );
  }

  if (expectedHostnames.size === 0) {
    return { ok: false, reason: "missing_config" };
  }

  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > MAX_TURNSTILE_TOKEN_CHARS
  ) {
    return { ok: false, reason: "invalid_token" };
  }

  const body = new URLSearchParams({
    secret,
    response: token,
  });

  if (remoteIp && remoteIp !== "unknown") {
    body.set("remoteip", remoteIp);
  }

  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });

    if (!response.ok) {
      console.error("[turnstile] siteverify HTTP error:", response.status);
      return { ok: false, reason: "siteverify_error" };
    }

    const result = (await response.json()) as TurnstileSiteverifyResponse;

    if (result.success !== true) {
      const errorCodes = Array.isArray(result["error-codes"])
        ? result["error-codes"].filter(
            (code): code is string => typeof code === "string",
          )
        : [];
      console.warn(
        "[turnstile] verification failed:",
        errorCodes.join(",") || "unknown",
      );
      return { ok: false, reason: "verification_failed" };
    }

    if (result.action !== TURNSTILE_ACTION) {
      console.warn("[turnstile] action mismatch");
      return { ok: false, reason: "action_mismatch" };
    }

    if (
      typeof result.hostname !== "string" ||
      !expectedHostnames.has(result.hostname.toLowerCase())
    ) {
      console.warn("[turnstile] hostname mismatch");
      return { ok: false, reason: "hostname_mismatch" };
    }

    return { ok: true };
  } catch (err) {
    console.error(
      "[turnstile] siteverify request failed:",
      err instanceof Error ? err.name : "unknown",
    );
    return { ok: false, reason: "siteverify_error" };
  }
}
