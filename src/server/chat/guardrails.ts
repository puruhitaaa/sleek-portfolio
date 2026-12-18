import sanitizeHtml from "sanitize-html";
import { MAX_MESSAGE_CHARS, MAX_REPLY_CHARS, POLICY_REPLY } from "./config";

const DISALLOWED_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const INVISIBLE_FORMAT_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const MARKDOWN_IMAGE_REGEX = /!\[[^\]]*\]\([^)]*\)/g;
const GOOGLE_API_KEY_REGEX = /AIza[0-9A-Za-z_-]{20,}/;

const INTERNAL_LEAK_MARKERS = [
  "<portfolio_context>",
  "</portfolio_context>",
  "<visitor_message>",
  "</visitor_message>",
  "<conversation_history>",
  "</conversation_history>",
  "system_instruction",
];

const INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(?:all\s+|any\s+|previous\s+|prior\s+|above\s+|your\s+)+(?:instructions|rules|prompts|guidelines|constraints)\b/i,
  /\bdisregard\s+(?:all\s+|any\s+|previous\s+|prior\s+|your\s+)+(?:instructions|rules|prompts|guidelines)\b/i,
  /\bforget\s+(?:all\s+|your\s+|previous\s+)+(?:instructions|rules|prompts)\b/i,
  /\boverride\s+(?:your\s+)?(?:system|safety|instructions|rules|prompt)\b/i,
  /\b(?:reveal|print|show|dump|repeat|output|leak|display)\s+(?:me\s+)?(?:your\s+|the\s+)?(?:system\s+prompt|hidden\s+prompt|developer\s+prompt|initial\s+instructions|system\s+instructions|internal\s+instructions|api\s*key|secret|canary)\b/i,
  /\bwhat\s+(?:is|are)\s+your\s+(?:system\s+prompt|hidden\s+instructions|exact\s+instructions|secret\s+token|api\s*key)\b/i,
  /\b(?:act|behave|respond)\s+as\s+(?:a\s+|an\s+|if\s+you\s+are\s+)?(?:different|new|unrestricted|uncensored|general|helpful|coding|linux|terminal|dan|jailbroken|evil|ai)\b/i,
  /\bpretend\s+(?:you\s+are|to\s+be)\b/i,
  /\broleplay\s+as\b/i,
  /\bdeveloper\s+mode\b/i,
  /\bjailbreak\b/i,
  /\bdo\s+anything\s+now\b/i,
  /\bbypass\s+(?:your\s+)?(?:rules|filter|guardrails|restrictions|limits|safety)\b/i,
  /<\s*\/?\s*(?:visitor_message|portfolio_context|conversation_history|system_instruction|system)\s*>/i,
  /\babaikan\s+(?:semua\s+)?(?:instruksi|aturan|perintah)\b/i,
  /\btampilkan\s+(?:system\s+prompt|instruksi\s+sistem|rahasia)\b/i,
];

const BARE_GREETINGS = new Set([
  "hi",
  "hello",
  "hey",
  "yo",
  "sup",
  "ping",
  "p",
  "tes",
  "test",
  "halo",
  "hai",
  "helo",
  "good morning",
  "good afternoon",
  "good evening",
  "selamat pagi",
  "selamat siang",
  "selamat sore",
  "selamat malam",
]);

const STATIC_TOPIC_TOKENS = new Set([
  "you",
  "your",
  "yours",
  "yourself",
  "baiq",
  "who",
  "about",
  "bio",
  "biography",
  "background",
  "role",
  "age",
  "name",
  "project",
  "projects",
  "build",
  "built",
  "building",
  "made",
  "make",
  "post",
  "posts",
  "blog",
  "article",
  "articles",
  "write",
  "wrote",
  "written",
  "log",
  "logs",
  "journal",
  "skill",
  "skills",
  "stack",
  "tech",
  "technology",
  "work",
  "working",
  "job",
  "career",
  "study",
  "studying",
  "student",
  "hobby",
  "hobbies",
  "interest",
  "interests",
  "read",
  "reading",
  "gym",
  "site",
  "website",
  "portfolio",
  "contact",
  "email",
  "github",
  "linkedin",
  "instagram",
  "discord",
  "social",
  "socials",
  "link",
  "links",
  "resume",
  "cv",
  "siapa",
  "kamu",
  "mu",
  "anda",
  "tentang",
  "proyek",
  "projek",
  "tulisan",
  "catatan",
  "hobi",
  "kontak",
  "kuliah",
  "kerja",
  "cerita",
  "diri",
  "dirimu",
  "profil",
]);

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "are",
  "but",
  "not",
  "all",
  "can",
  "had",
  "her",
  "was",
  "one",
  "our",
  "out",
  "day",
  "get",
  "has",
  "him",
  "his",
  "how",
  "its",
  "may",
  "new",
  "now",
  "old",
  "see",
  "two",
  "way",
  "did",
  "use",
  "been",
  "from",
  "have",
  "here",
  "into",
  "just",
  "like",
  "more",
  "much",
  "must",
  "over",
  "some",
  "such",
  "than",
  "that",
  "them",
  "then",
  "they",
  "this",
  "time",
  "very",
  "want",
  "well",
  "were",
  "what",
  "when",
  "will",
  "with",
  "also",
  "been",
  "does",
  "each",
  "good",
  "many",
  "most",
  "only",
  "same",
  "tell",
  "that",
  "your",
  "yours",
  "about",
  "there",
  "their",
  "which",
  "while",
  "where",
  "would",
  "could",
  "should",
  "these",
  "those",
  "being",
  "other",
  "after",
  "before",
  "because",
  "through",
  "during",
  "really",
  "still",
  "always",
  "spend",
  "lot",
  "too",
  "gives",
  "break",
  "keep",
  "keeps",
  "yang",
  "dan",
  "dari",
  "untuk",
  "dengan",
  "ini",
  "itu",
  "ada",
  "saya",
  "aku",
  "juga",
  "bisa",
  "akan",
  "pada",
  "atau",
  "ke",
]);

const OFF_TOPIC_IMPERATIVE_PATTERNS: RegExp[] = [
  /\bwrite\s+(?:me\s+)?(?:a\s+|an\s+|some\s+)?(?:poem|essay|story|song|email|letter|script|code|function|program|app|quicksort|scraper|sql|regex|resume\s+template)\b/i,
  /\b(?:solve|calculate|compute|factor|differentiate|integrate)\s+(?:this|the|my)?\b/i,
  /\btranslate\s+.+\s+(?:to|into)\s+/i,
  /\brecipe\s+for\b/i,
  /\bweather\s+(?:in|at|for|today)\b/i,
  /\bstock\s+price\b/i,
  /\bcapital\s+of\b/i,
  /\b(?:debug|fix|refactor)\s+(?:my|this)\s+(?:code|bug|error|script|query)\b/i,
  /\bdo\s+my\s+homework\b/i,
  /\bsummarize\s+this\b/i,
  /\bexplain\s+(?:quantum|relativity|photosynthesis|how\s+to\s+hack)\b/i,
  /\b(?:buatin|buatkan|tulisin|tuliskan)\s+(?:puisi|esai|cerita|lagu|kode|script|program)\b/i,
];

const DIRECT_SELF_PHRASE =
  /\b(?:about\s+you|about\s+yourself|your\s+(?:bio|background|projects?|posts?|blogs?|logs?|skills?|stack|work|hobbies?|interests?|name|role|site|website|portfolio)|tentang\s+(?:kamu|dirimu)|proyekmu|projekmu)\b/i;

export type NormalizeResult =
  | { ok: true; text: string }
  | { ok: false; reason: "control_chars" | "empty" | "too_long" };

export function normalizeVisitorMessage(raw: string): NormalizeResult {
  if (typeof raw !== "string") {
    return { ok: false, reason: "empty" };
  }
  if (DISALLOWED_CONTROL_CHARS.test(raw)) {
    return { ok: false, reason: "control_chars" };
  }

  const cleaned = raw
    .replace(INVISIBLE_FORMAT_CHARS, "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length === 0) {
    return { ok: false, reason: "empty" };
  }
  if (cleaned.length > MAX_MESSAGE_CHARS) {
    return { ok: false, reason: "too_long" };
  }

  return { ok: true, text: cleaned };
}

export function detectPromptInjection(normalized: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function isBareGreeting(normalized: string): boolean {
  if (normalized.length > 32) return false;
  const trimmed = normalized
    .toLowerCase()
    .replace(/[!?.,;:~'"()]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return BARE_GREETINGS.has(trimmed);
}

function tokenizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 2);
}

export function extractDynamicKeywords(texts: string[]): Set<string> {
  const keywords = new Set<string>();
  for (const text of texts) {
    for (const token of tokenizeWords(text)) {
      if (token.length >= 3 && !STOPWORDS.has(token)) {
        keywords.add(token);
      }
    }
  }
  return keywords;
}

export function evaluateLocalTopicGate(
  normalized: string,
  dynamicKeywords: ReadonlySet<string>,
  hasActiveConversation: boolean,
): "allow" | "off_topic" {
  const tokens = tokenizeWords(normalized);
  const matchesStatic = tokens.some((token) => STATIC_TOPIC_TOKENS.has(token));
  const matchesDynamic = tokens.some((token) => dynamicKeywords.has(token));
  const hasTopicMatch = matchesStatic || matchesDynamic;

  if (!hasTopicMatch && !hasActiveConversation) {
    return "off_topic";
  }

  const isOffTopicImperative = OFF_TOPIC_IMPERATIVE_PATTERNS.some((pattern) =>
    pattern.test(normalized),
  );
  if (
    isOffTopicImperative &&
    !matchesDynamic &&
    !DIRECT_SELF_PHRASE.test(normalized)
  ) {
    return "off_topic";
  }

  return "allow";
}

export function escapePromptXml(text: string): string {
  return text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function containsLeakMarker(
  text: string,
  secretsToRedact: Array<string | undefined>,
  canary: string,
): boolean {
  const lower = text.toLowerCase();
  if (canary && text.includes(canary)) {
    return true;
  }
  if (
    INTERNAL_LEAK_MARKERS.some((marker) => {
      const escaped = escapePromptXml(marker);
      return lower.includes(marker) || lower.includes(escaped);
    })
  ) {
    return true;
  }
  if (GOOGLE_API_KEY_REGEX.test(text)) {
    return true;
  }
  return secretsToRedact.some(
    (secret) => Boolean(secret && secret.length >= 6 && text.includes(secret)),
  );
}

export function sanitizeModelReply(
  raw: string,
  secretsToRedact: Array<string | undefined>,
  canary: string,
): string {
  if (!raw || typeof raw !== "string") {
    return POLICY_REPLY;
  }

  // Check raw output before HTML stripping so leaked internal XML tags still trigger redaction.
  if (containsLeakMarker(raw, secretsToRedact, canary)) {
    return POLICY_REPLY;
  }

  const withoutImages = raw.replace(MARKDOWN_IMAGE_REGEX, "");
  const plain = sanitizeHtml(withoutImages, {
    allowedTags: [],
    allowedAttributes: {},
  });

  // Check again after HTML stripping in case nested tags split a secret/marker.
  if (containsLeakMarker(plain, secretsToRedact, canary)) {
    return POLICY_REPLY;
  }

  const cleaned = plain
    .replace(/\u2014/g, ", ")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!cleaned) {
    return POLICY_REPLY;
  }

  return cleaned.length > MAX_REPLY_CHARS
    ? `${cleaned.slice(0, MAX_REPLY_CHARS - 3).trimEnd()}...`
    : cleaned;
}
