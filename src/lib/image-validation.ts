export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

const BASE64_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/i;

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
