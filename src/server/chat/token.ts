import { createHmac, timingSafeEqual } from "node:crypto";
import {
  MAX_HISTORY_ASSISTANT_CHARS,
  MAX_HISTORY_TURNS,
  MAX_HISTORY_USER_CHARS,
  MAX_TOKEN_CHARS,
  TOKEN_TTL_MS,
} from "./config";

export interface ConversationTurn {
  u: string;
  a: string;
}

interface ConversationTokenPayload {
  ip: string;
  exp: number;
  turns: ConversationTurn[];
}

const TOKEN_VERSION = "v1";

function deriveSigningKey(secret: string): Buffer {
  return createHmac("sha256", secret).update("chat-token-v1").digest();
}

function clampTurn(turn: ConversationTurn): ConversationTurn {
  return {
    u: turn.u.slice(0, MAX_HISTORY_USER_CHARS),
    a: turn.a.slice(0, MAX_HISTORY_ASSISTANT_CHARS),
  };
}

export function signConversationToken(
  turns: ConversationTurn[],
  ipHash: string,
  secret: string,
  now = Date.now(),
): string {
  const safeTurns = turns.slice(-MAX_HISTORY_TURNS).map(clampTurn);
  const payload: ConversationTokenPayload = {
    ip: ipHash,
    exp: now + TOKEN_TTL_MS,
    turns: safeTurns,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const signingInput = `${TOKEN_VERSION}.${encodedPayload}`;
  const signature = createHmac("sha256", deriveSigningKey(secret))
    .update(signingInput)
    .digest("base64url");

  return `${signingInput}.${signature}`;
}

export function verifyConversationToken(
  token: string | undefined,
  ipHash: string,
  secret: string,
  now = Date.now(),
): ConversationTurn[] {
  if (
    !token ||
    typeof token !== "string" ||
    token.length > MAX_TOKEN_CHARS
  ) {
    return [];
  }

  const parts = token.split(".");
  if (parts.length !== 3) return [];

  const [version, encodedPayload, providedSig] = parts;
  if (version !== TOKEN_VERSION || !encodedPayload || !providedSig) {
    return [];
  }

  const signingInput = `${version}.${encodedPayload}`;
  const expectedSig = createHmac("sha256", deriveSigningKey(secret))
    .update(signingInput)
    .digest();

  let providedSigBuf: Buffer;
  try {
    providedSigBuf = Buffer.from(providedSig, "base64url");
  } catch {
    return [];
  }

  if (
    providedSigBuf.length !== expectedSig.length ||
    !timingSafeEqual(providedSigBuf, expectedSig)
  ) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    );
  } catch {
    return [];
  }

  if (!parsed || typeof parsed !== "object") return [];
  const candidate = parsed as Partial<ConversationTokenPayload>;

  if (
    candidate.ip !== ipHash ||
    typeof candidate.exp !== "number" ||
    !Number.isFinite(candidate.exp) ||
    candidate.exp <= now ||
    !Array.isArray(candidate.turns)
  ) {
    return [];
  }

  const verifiedTurns: ConversationTurn[] = [];
  for (const item of candidate.turns.slice(-MAX_HISTORY_TURNS)) {
    if (
      item &&
      typeof item === "object" &&
      typeof item.u === "string" &&
      typeof item.a === "string"
    ) {
      verifiedTurns.push(clampTurn({ u: item.u, a: item.a }));
    }
  }

  return verifiedTurns;
}
