import { Elysia, status, t } from "elysia";
import { env } from "@/env";
import {
  getClientIp,
  hashClientIp,
  normalizeIpForRateLimit,
} from "@/lib/ratelimit";
import {
  EMPTY_PROFILE_REPLY,
  GREETING_REPLY,
  MAX_MESSAGE_CHARS,
  MAX_RAW_BODY_BYTES,
  MAX_TOKEN_CHARS,
  MAX_TURNSTILE_TOKEN_CHARS,
  OFF_TOPIC_REPLY,
  POLICY_REPLY,
  UNAVAILABLE_REPLY,
} from "@/server/chat/config";
import { loadLivePortfolioContext } from "@/server/chat/context";
import {
  classifyMessageWithDecisionApi,
  generatePortfolioReply,
  getSystemCanary,
} from "@/server/chat/gemini";
import {
  detectPromptInjection,
  evaluateLocalTopicGate,
  isBareGreeting,
  normalizeVisitorMessage,
  sanitizeModelReply,
} from "@/server/chat/guardrails";
import {
  buildEndpointBucketKeys,
  buildLlmBucketKeys,
  checkEndpointRateLimit,
  checkLlmRateLimit,
  getBlockedRetryAfterSeconds,
  scheduleExpiredCleanup,
  tryAcquireConcurrencySlot,
} from "@/server/chat/ratelimit";
import {
  signConversationToken,
  verifyConversationToken,
} from "@/server/chat/token";
import { verifyTurnstileToken } from "@/server/chat/turnstile";
import { getHeaderOrigin, isAllowedOrigin } from "../origin";

function isTrustedChatRequestOrigin(request: Request): boolean {
  const originHeader = request.headers.get("origin");
  if (originHeader !== null) {
    const origin = getHeaderOrigin(originHeader);
    return Boolean(origin && isAllowedOrigin(origin));
  }

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    return false;
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader !== null) {
    const refererOrigin = getHeaderOrigin(refererHeader);
    return Boolean(refererOrigin && isAllowedOrigin(refererOrigin));
  }

  // In production, block headerless POST requests (only allow explicit same-origin Sec-Fetch-Site).
  if (env.NODE_ENV === "production") {
    return fetchSite === "same-origin";
  }

  return true;
}

function getDeclaredContentLength(request: Request): number | null {
  const raw = request.headers.get("content-length");
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

function jsonWithHeaders(
  body: Record<string, unknown>,
  httpStatus: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status: httpStatus,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export const chatRouter = new Elysia({ prefix: "/chat" }).post(
  "/",
  async ({ request, body, set }) => {
    set.headers["cache-control"] = "no-store";

    // Layer 0: Strict origin check (closes headerless-POST gap in production).
    if (!isTrustedChatRequestOrigin(request)) {
      return status(403, { message: "Forbidden: Untrusted origin" });
    }

    // Layer 0: Payload size guard.
    const declaredLength = getDeclaredContentLength(request);
    if (declaredLength !== null && declaredLength > MAX_RAW_BODY_BYTES) {
      return status(413, { message: "Request payload too large." });
    }

    // Layer 0: Fail closed if required secrets are unconfigured.
    const geminiApiKey = env.GEMINI_API_KEY;
    const turnstileSecret = env.TURNSTILE_SECRET;
    const turnstileHostnames = env.TURNSTILE_HOSTNAMES;
    if (!geminiApiKey || !turnstileSecret || !turnstileHostnames) {
      return status(503, { message: UNAVAILABLE_REPLY });
    }

    // Layer 0: Honeypot silently absorbs naive bot fills before any external call.
    if (body.website && body.website.trim().length > 0) {
      return {
        reply: POLICY_REPLY,
        refused: true,
        reason: "policy" as const,
      };
    }

    // Layer 0: Input normalization and control-char rejection.
    const normalized = normalizeVisitorMessage(body.message);
    if (!normalized.ok) {
      return status(400, { message: "Please enter a valid question." });
    }

    // Layer 0b: Proxy-safe edge IP extraction, warm-instance fast-path, and concurrency guard.
    const isProduction = env.NODE_ENV === "production";
    const clientIp = getClientIp(request, env.TRUSTED_PROXY_PROVIDER);
    const normalizedIp = normalizeIpForRateLimit(clientIp);
    const isUnknownInProd = isProduction && normalizedIp === "unknown";
    const ipKeyInput =
      normalizedIp === "unknown" && !isProduction ? "local" : normalizedIp;
    const ipHash = hashClientIp(ipKeyInput, env.BETTER_AUTH_SECRET);

    const warmBlocked = getBlockedRetryAfterSeconds(
      buildEndpointBucketKeys(ipHash),
    );
    if (warmBlocked !== null) {
      return jsonWithHeaders(
        { message: "Too many messages. Please try again later." },
        429,
        { "Retry-After": String(warmBlocked) },
      );
    }

    const releaseSlot = tryAcquireConcurrencySlot(ipHash);
    if (!releaseSlot) {
      return jsonWithHeaders(
        { message: "Please wait for your previous message to finish." },
        429,
        { "Retry-After": "2" },
      );
    }

    try {
      // Layer 1: Cloudflare Turnstile server-side Siteverify (fail closed).
      const turnstileResult = await verifyTurnstileToken({
        token: body.turnstileToken,
        secret: turnstileSecret,
        rawHostnames: turnstileHostnames,
        remoteIp: clientIp,
        isProduction,
      });

      if (!turnstileResult.ok) {
        if (turnstileResult.reason === "missing_config") {
          return status(503, { message: UNAVAILABLE_REPLY });
        }
        return status(403, {
          message: "Verification failed. Please try again.",
        });
      }

      // Layer 2: Persistent PostgreSQL endpoint rate limit.
      const limits = {
        endpointIpRpm: env.CHAT_ENDPOINT_IP_RPM,
        endpointIpRpd: env.CHAT_ENDPOINT_IP_RPD,
        ipRpm: env.CHAT_IP_RPM,
        ipRpd: env.CHAT_IP_RPD,
        globalRpm: env.CHAT_GLOBAL_RPM,
        globalRpd: env.CHAT_GLOBAL_RPD,
      };

      let endpointLimit;
      try {
        endpointLimit = await checkEndpointRateLimit(
          ipHash,
          isUnknownInProd,
          limits,
        );
      } catch (err) {
        console.error(
          "[chat] endpoint rate limit DB error:",
          err instanceof Error ? err.message : "unknown",
        );
        return status(503, { message: UNAVAILABLE_REPLY });
      }

      scheduleExpiredCleanup();

      if (!endpointLimit.allowed) {
        return jsonWithHeaders(
          { message: "Too many messages. Please try again later." },
          429,
          { "Retry-After": String(endpointLimit.retryAfterSeconds) },
        );
      }

      // Layer 3a: Local injection heuristic and bare greeting (0 DB content, 0 Gemini).
      if (detectPromptInjection(normalized.text)) {
        return {
          reply: POLICY_REPLY,
          refused: true,
          reason: "policy" as const,
        };
      }

      if (isBareGreeting(normalized.text)) {
        return {
          reply: GREETING_REPLY,
          refused: false,
          reason: "greeting" as const,
        };
      }

      // Load strictly live public DB snapshot (zero cache, zero static fallbacks).
      let snapshot;
      try {
        snapshot = await loadLivePortfolioContext();
      } catch (err) {
        console.error(
          "[chat] live context DB error:",
          err instanceof Error ? err.message : "unknown",
        );
        return status(503, { message: UNAVAILABLE_REPLY });
      }

      if (snapshot.isEmpty) {
        return {
          reply: EMPTY_PROFILE_REPLY,
          refused: true,
          reason: "empty" as const,
        };
      }

      // Layer 3b: Verify HMAC conversationToken and run local keyword/off-topic gate.
      const history = verifyConversationToken(
        body.conversationToken,
        ipHash,
        env.BETTER_AUTH_SECRET,
      );

      const localGate = evaluateLocalTopicGate(
        normalized.text,
        snapshot.dynamicKeywords,
        history.length > 0,
      );

      if (localGate === "off_topic") {
        return {
          reply: OFF_TOPIC_REPLY,
          refused: true,
          reason: "off_topic" as const,
        };
      }

      // Layer 4: Semantic gate via gemini-decision-2 (0 output tokens, fail closed).
      const decision = await classifyMessageWithDecisionApi({
        message: normalized.text,
        lastUserMessage: history.at(-1)?.u,
        ownerName: snapshot.ownerName,
      });

      if (!decision.ok) {
        if (decision.reason === "rate_limited") {
          return jsonWithHeaders(
            { message: "Chat is busy right now. Please try again shortly." },
            429,
            { "Retry-After": "60" },
          );
        }
        return status(503, { message: UNAVAILABLE_REPLY });
      }

      if (!decision.allowed) {
        return {
          reply:
            decision.reason === "injection" ? POLICY_REPLY : OFF_TOPIC_REPLY,
          refused: true,
          reason:
            decision.reason === "injection"
              ? ("policy" as const)
              : ("off_topic" as const),
        };
      }

      // Layer 5a: LLM quota check (warm fast-path + persistent atomic Postgres upsert).
      const warmLlmBlocked = getBlockedRetryAfterSeconds(
        buildLlmBucketKeys(ipHash),
      );
      if (warmLlmBlocked !== null) {
        return jsonWithHeaders(
          { message: "Too many messages. Please try again later." },
          429,
          { "Retry-After": String(warmLlmBlocked) },
        );
      }

      let llmLimit;
      try {
        llmLimit = await checkLlmRateLimit(ipHash, limits);
      } catch (err) {
        console.error(
          "[chat] LLM rate limit DB error:",
          err instanceof Error ? err.message : "unknown",
        );
        return status(503, { message: UNAVAILABLE_REPLY });
      }

      if (!llmLimit.allowed) {
        return jsonWithHeaders(
          { message: "Too many messages. Please try again later." },
          429,
          { "Retry-After": String(llmLimit.retryAfterSeconds) },
        );
      }

      // Layer 5b: Grounded generation via gemini-3.5-flash-lite (store: false, no tools).
      const generation = await generatePortfolioReply({
        message: normalized.text,
        contextText: snapshot.contextText,
        ownerName: snapshot.ownerName,
        history,
      });

      if (!generation.ok) {
        if (generation.reason === "rate_limited") {
          return jsonWithHeaders(
            { message: "Chat is busy right now. Please try again shortly." },
            429,
            { "Retry-After": "60" },
          );
        }
        return status(503, { message: UNAVAILABLE_REPLY });
      }

      // Layer 6: Output sanitization, leak redaction, verified DB links, signed token.
      const safeReply = sanitizeModelReply(
        generation.text,
        [
          geminiApiKey,
          turnstileSecret,
          env.BETTER_AUTH_SECRET,
          env.DATABASE_URL,
        ],
        getSystemCanary(),
      );

      if (safeReply === POLICY_REPLY) {
        return {
          reply: POLICY_REPLY,
          refused: true,
          reason: "policy" as const,
        };
      }

      const links = snapshot.allowedLinks.filter((link) =>
        safeReply.includes(link),
      );

      const nextToken = signConversationToken(
        [...history, { u: normalized.text, a: safeReply }],
        ipHash,
        env.BETTER_AUTH_SECRET,
      );

      return {
        reply: safeReply,
        refused: false,
        ...(links.length > 0 ? { links } : {}),
        conversationToken: nextToken,
      };
    } finally {
      releaseSlot();
    }
  },
  {
    body: t.Object({
      message: t.String({ minLength: 1, maxLength: MAX_MESSAGE_CHARS }),
      turnstileToken: t.String({
        minLength: 1,
        maxLength: MAX_TURNSTILE_TOKEN_CHARS,
      }),
      conversationToken: t.Optional(t.String({ maxLength: MAX_TOKEN_CHARS })),
      website: t.Optional(t.String({ maxLength: 100 })),
    }),
  },
);
