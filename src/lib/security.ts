import sanitizeHtml from "sanitize-html";

export const ALLOWED_CLOUDINARY_FOLDERS = [
  "projects",
  "posts",
  "profile",
] as const;

export type AllowedCloudinaryFolder =
  (typeof ALLOWED_CLOUDINARY_FOLDERS)[number];

export const CLOUDINARY_PUBLIC_ID_REGEX =
  /^(projects|posts|profile)\/[A-Za-z0-9_-]{1,128}$/;

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

const TRUSTED_AVATAR_HOSTS = new Set([
  "res.cloudinary.com",
  "lh3.googleusercontent.com",
]);

const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;
const BASE64_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/i;

export function isSafeHttpUrl(value: string): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || CONTROL_CHARS_REGEX.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isSafeLinkUrl(value: string): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || CONTROL_CHARS_REGEX.test(trimmed)) return false;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "mailto:" ||
      parsed.protocol === "tel:"
    );
  } catch {
    return false;
  }
}

export function isSafeAvatarUrl(value: string): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || CONTROL_CHARS_REGEX.test(trimmed)) return false;

  if (
    trimmed.startsWith("/assets/") &&
    !trimmed.startsWith("//") &&
    !trimmed.includes("..")
  ) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      TRUSTED_AVATAR_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function normalizeAnchorTag(
  tagName: string,
  attribs: sanitizeHtml.Attributes,
): sanitizeHtml.Tag {
  const nextAttribs: sanitizeHtml.Attributes = { ...attribs };
  if (nextAttribs.target === "_blank") {
    nextAttribs.rel = "noopener noreferrer";
  } else {
    delete nextAttribs.target;
  }
  return { tagName, attribs: nextAttribs };
}

export function sanitizeBioHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "p",
      "br",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "s",
      "del",
      "code",
      "pre",
      "blockquote",
      "ul",
      "ol",
      "li",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "hr",
      "a",
      "span",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      "*": ["class"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      a: normalizeAnchorTag,
    },
  });
}

export function sanitizePostHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "p",
      "br",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "s",
      "del",
      "code",
      "pre",
      "blockquote",
      "ul",
      "ol",
      "li",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "hr",
      "a",
      "span",
      "img",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      img: ["src", "alt", "title", "width", "height"],
      "*": ["class"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: {
      img: ["https"],
    },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      a: normalizeAnchorTag,
    },
  });
}

export function validateBase64Image(
  input: string,
  maxBytes: number = MAX_IMAGE_UPLOAD_BYTES,
):
  | { valid: true; mimeType: string; byteLength: number }
  | { valid: false; error: string } {
  if (typeof input !== "string") {
    return { valid: false, error: "Invalid image payload" };
  }

  const trimmed = input.trim();
  const match = BASE64_IMAGE_REGEX.exec(trimmed);
  if (!match) {
    return {
      valid: false,
      error: "Image must be a base64-encoded PNG, JPEG, WEBP, or GIF data URL",
    };
  }

  const subtype = match[1]!.toLowerCase();
  const payload = match[2]!;

  if (payload.length === 0 || payload.length % 4 !== 0) {
    return { valid: false, error: "Malformed base64 image encoding" };
  }

  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  const byteLength = (payload.length / 4) * 3 - padding;

  if (byteLength <= 0 || byteLength > maxBytes) {
    return {
      valid: false,
      error: `Image exceeds maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))}MB`,
    };
  }

  return {
    valid: true,
    mimeType: `image/${subtype === "jpg" ? "jpeg" : subtype}`,
    byteLength,
  };
}

export function isValidCloudinaryPublicId(publicId: string): boolean {
  return (
    typeof publicId === "string" &&
    !CONTROL_CHARS_REGEX.test(publicId) &&
    CLOUDINARY_PUBLIC_ID_REGEX.test(publicId)
  );
}

export function extractCloudinaryPublicId(
  imageUrl: string,
  expectedFolder: AllowedCloudinaryFolder,
): string | null {
  if (typeof imageUrl !== "string" || CONTROL_CHARS_REGEX.test(imageUrl)) {
    return null;
  }

  try {
    const parsed = new URL(imageUrl.trim());
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname.toLowerCase() !== "res.cloudinary.com"
    ) {
      return null;
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    const lastSegment = segments[segments.length - 1];
    if (!lastSegment) return null;

    const stem = lastSegment.replace(/\.[^.]+$/, "");
    const candidate = `${expectedFolder}/${stem}`;
    return isValidCloudinaryPublicId(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function parseOriginList(raw?: string): string[] {
  if (!raw) return [];
  const origins: string[] = [];

  for (const item of raw.split(",")) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        origins.push(parsed.origin);
      }
    } catch {
      // Ignore malformed origins
    }
  }

  return origins;
}
