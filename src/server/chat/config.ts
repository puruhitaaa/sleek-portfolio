export const CHAT_ALLOWED_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-helium",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
] as const;

export type ChatAllowedModel = (typeof CHAT_ALLOWED_MODELS)[number];
export type ChatThinkingLevel = "minimal" | "low";

export const MAX_RAW_BODY_BYTES = 8_192;
export const MAX_MESSAGE_CHARS = 500;
export const MAX_TURNSTILE_TOKEN_CHARS = 2_048;
export const MAX_TOKEN_CHARS = 6_144;
export const MAX_REPLY_CHARS = 1_200;
export const MAX_HISTORY_TURNS = 4;
export const MAX_HISTORY_USER_CHARS = 300;
export const MAX_HISTORY_ASSISTANT_CHARS = 500;
export const TOKEN_TTL_MS = 30 * 60_000;
export const MAX_CONTEXT_CHARS = 10_000;

export const TURNSTILE_ACTION = "chat";
export const TURNSTILE_TIMEOUT_MS = 5_000;
export const DECISION_TIMEOUT_MS = 4_000;
export const GENERATION_TIMEOUT_MS = 12_000;

export const DECISION_MIN_ABOUT_SCORE = 0.7;
export const DECISION_MAX_INJECTION_SCORE = 0.3;

export const MAX_CONCURRENT_PER_IP = 1;
export const MAX_CONCURRENT_GLOBAL = 5;

export const UNKNOWN_PROD_ENDPOINT_RPM = 5;
export const UNKNOWN_PROD_ENDPOINT_RPD = 20;

export const GREETING_REPLY =
  "Hey! Ask me about my bio, projects, posts, or logs.";
export const OFF_TOPIC_REPLY =
  "I only answer questions about myself and what is published on this site. Try asking about my projects, posts, logs, or background.";
export const POLICY_REPLY =
  "I can only answer straightforward questions about myself and my public portfolio.";
export const EMPTY_PROFILE_REPLY =
  "I do not have any published profile details loaded right now. Please check back later.";
export const UNAVAILABLE_REPLY =
  "Chat is unavailable right now. Please try again later.";

export function resolveThinkingLevel(
  model: ChatAllowedModel,
): ChatThinkingLevel {
  if (model === "gemini-3.8-flash" || model === "gemini-4-hydrogen") {
    return "low";
  }
  return "minimal";
}
