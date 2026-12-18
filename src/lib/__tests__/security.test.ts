import { afterEach, describe, expect, test } from "bun:test";
import {
  getClientIp,
  hashClientIp,
  memoryRateLimiter,
  normalizeIpForRateLimit,
} from "../ratelimit";
import {
  extractCloudinaryPublicId,
  isSafeAvatarUrl,
  isSafeHttpUrl,
  isSafeLinkUrl,
  isValidCloudinaryPublicId,
  parseOriginList,
  sanitizeBioHtml,
  sanitizePostHtml,
  validateBase64Image,
} from "../security";

describe("security helpers", () => {
  describe("URL validation", () => {
    test("isSafeHttpUrl allows only http and https URLs", () => {
      expect(isSafeHttpUrl("https://example.com/path?a=1")).toBe(true);
      expect(isSafeHttpUrl("http://localhost:3000")).toBe(true);

      expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
      expect(isSafeHttpUrl("JAVASCRIPT:alert(1)")).toBe(false);
      expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(
        false,
      );
      expect(isSafeHttpUrl("vbscript:msgbox(1)")).toBe(false);
      expect(isSafeHttpUrl("file:///etc/passwd")).toBe(false);
      expect(isSafeHttpUrl("//evil.com/path")).toBe(false);
      expect(isSafeHttpUrl("https://evil.com/\nfoo")).toBe(false);
      expect(isSafeHttpUrl("")).toBe(false);
    });

    test("isSafeLinkUrl allows http(s), mailto, tel, and single-slash paths", () => {
      expect(isSafeLinkUrl("https://example.com")).toBe(true);
      expect(isSafeLinkUrl("mailto:user@example.com")).toBe(true);
      expect(isSafeLinkUrl("tel:+1234567890")).toBe(true);
      expect(isSafeLinkUrl("/posts/abc")).toBe(true);

      expect(isSafeLinkUrl("//evil.com")).toBe(false);
      expect(isSafeLinkUrl("javascript:alert(1)")).toBe(false);
      expect(isSafeLinkUrl("data:text/html,hi")).toBe(false);
    });

    test("isSafeAvatarUrl restricts to /assets/* or trusted https hosts", () => {
      expect(isSafeAvatarUrl("/assets/images/home-pic.webp")).toBe(true);
      expect(
        isSafeAvatarUrl("https://res.cloudinary.com/demo/image/upload/a.webp"),
      ).toBe(true);
      expect(
        isSafeAvatarUrl("https://lh3.googleusercontent.com/a/avatar"),
      ).toBe(true);

      expect(isSafeAvatarUrl("http://res.cloudinary.com/demo/a.png")).toBe(
        false,
      );
      expect(isSafeAvatarUrl("https://evil.com/avatar.png")).toBe(false);
      expect(isSafeAvatarUrl("/assets/../etc/passwd")).toBe(false);
      expect(isSafeAvatarUrl("//evil.com/avatar.png")).toBe(false);
      expect(isSafeAvatarUrl("javascript:alert(1)")).toBe(false);
    });

    test("parseOriginList extracts valid http/https origins", () => {
      expect(
        parseOriginList(
          "https://app.example.com/path, http://localhost:3000, invalid, ftp://files.example.com",
        ),
      ).toEqual(["https://app.example.com", "http://localhost:3000"]);
    });
  });

  describe("HTML sanitization", () => {
    test("sanitizeBioHtml strips XSS payloads and keeps safe TipTap tags", () => {
      const dirty = `
        <p>Hello <strong>world</strong></p>
        <script>alert("xss")</script>
        <img src="x" onerror="alert(1)" />
        <iframe src="https://evil.com"></iframe>
        <a href="javascript:alert(1)" target="_blank">bad link</a>
        <a href="https://example.com" target="_blank" onclick="alert(1)">good link</a>
      `;
      const clean = sanitizeBioHtml(dirty);

      expect(clean).not.toContain("<script");
      expect(clean).not.toContain("onerror");
      expect(clean).not.toContain("<iframe");
      expect(clean).not.toContain("javascript:");
      expect(clean).not.toContain("onclick");
      expect(clean).toContain("<p>Hello <strong>world</strong></p>");
      expect(clean).toContain('href="https://example.com"');
      expect(clean).toContain('rel="noopener noreferrer"');
    });

    test("sanitizePostHtml allows https images while blocking unsafe schemes", () => {
      const dirty = `
        <p>Post</p>
        <img src="https://res.cloudinary.com/demo/image/upload/v1/posts/pic.webp" alt="ok" />
        <img src="http://insecure.example.com/pic.png" />
        <img src="data:image/svg+xml,<svg onload=alert(1)>" />
        <script>evil()</script>
      `;
      const clean = sanitizePostHtml(dirty);

      expect(clean).toContain(
        "https://res.cloudinary.com/demo/image/upload/v1/posts/pic.webp",
      );
      expect(clean).not.toContain("http://insecure.example.com");
      expect(clean).not.toContain("data:image/svg+xml");
      expect(clean).not.toContain("<script");
    });
  });

  describe("Cloudinary & upload validation", () => {
    test("validateBase64Image accepts valid PNG/JPEG/WEBP/GIF and rejects SVG or URLs", () => {
      const onePxPng =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

      const ok = validateBase64Image(onePxPng);
      expect(ok.valid).toBe(true);
      if (ok.valid) {
        expect(ok.mimeType).toBe("image/png");
        expect(ok.byteLength).toBeGreaterThan(0);
      }

      expect(
        validateBase64Image("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=").valid,
      ).toBe(false);
      expect(validateBase64Image("https://evil.com/a.png").valid).toBe(false);
      expect(validateBase64Image("data:text/plain;base64,SGVsbG8=").valid).toBe(
        false,
      );
      expect(validateBase64Image(onePxPng, 10).valid).toBe(false);
    });

    test("isValidCloudinaryPublicId & extractCloudinaryPublicId enforce strict allowlist", () => {
      expect(isValidCloudinaryPublicId("projects/abc_123-xyz")).toBe(true);
      expect(isValidCloudinaryPublicId("posts/image1")).toBe(true);
      expect(isValidCloudinaryPublicId("profile/avatar")).toBe(true);

      expect(isValidCloudinaryPublicId("other/abc")).toBe(false);
      expect(isValidCloudinaryPublicId("projects/../secret")).toBe(false);
      expect(isValidCloudinaryPublicId("projects/a/b")).toBe(false);

      expect(
        extractCloudinaryPublicId(
          "https://res.cloudinary.com/demo/image/upload/v123/projects/my_proj-1.webp",
          "projects",
        ),
      ).toBe("projects/my_proj-1");

      expect(
        extractCloudinaryPublicId(
          "https://evil.com/projects/my_proj.webp",
          "projects",
        ),
      ).toBeNull();
      expect(
        extractCloudinaryPublicId(
          "http://res.cloudinary.com/demo/projects/my_proj.webp",
          "projects",
        ),
      ).toBeNull();
    });
  });

  describe("in-memory rate limiter & client IP", () => {
    afterEach(() => {
      memoryRateLimiter.clear();
    });

    test("enforces sliding window limit per key", async () => {
      const r1 = memoryRateLimiter.check("test:user1", {
        limit: 2,
        windowMs: 100,
      });
      const r2 = memoryRateLimiter.check("test:user1", {
        limit: 2,
        windowMs: 100,
      });
      const r3 = memoryRateLimiter.check("test:user1", {
        limit: 2,
        windowMs: 100,
      });
      const other = memoryRateLimiter.check("test:user2", {
        limit: 2,
        windowMs: 100,
      });

      expect(r1.success).toBe(true);
      expect(r2.success).toBe(true);
      expect(r3.success).toBe(false);
      expect(other.success).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 120));
      const afterWindow = memoryRateLimiter.check("test:user1", {
        limit: 2,
        windowMs: 100,
      });
      expect(afterWindow.success).toBe(true);
    });

    test("getClientIp parses forwarding headers safely per proxy provider", () => {
      const vercelReq = new Request("http://localhost/api/test", {
        headers: {
          "x-forwarded-for": "192.0.2.99, 10.0.0.1",
          "x-vercel-forwarded-for": "203.0.113.10",
          "x-real-ip": "198.51.100.2",
        },
      });
      expect(getClientIp(vercelReq)).toBe("203.0.113.10");
      expect(getClientIp(vercelReq, "vercel")).toBe("203.0.113.10");

      const vercelFallbackReq = new Request("http://localhost/api/test", {
        headers: {
          "x-forwarded-for": "192.0.2.99",
          "x-real-ip": "198.51.100.2",
        },
      });
      expect(getClientIp(vercelFallbackReq, "vercel")).toBe("198.51.100.2");

      const xffOnlyReq = new Request("http://localhost/api/test", {
        headers: {
          "x-forwarded-for": "192.0.2.99, 10.0.0.1",
        },
      });
      expect(getClientIp(xffOnlyReq, "vercel")).toBe("unknown");

      const cfReq = new Request("http://localhost/api/test", {
        headers: {
          "cf-connecting-ip": "::ffff:203.0.113.55",
          "x-vercel-forwarded-for": "198.51.100.2",
        },
      });
      expect(getClientIp(cfReq, "cloudflare")).toBe("203.0.113.55");
      expect(getClientIp(cfReq, "none")).toBe("unknown");

      const badReq = new Request("http://localhost/api/test", {
        headers: {
          "x-vercel-forwarded-for": "203.0.113.10:8080",
          "x-real-ip": "fe80::1%eth0",
        },
      });
      expect(getClientIp(badReq, "vercel")).toBe("unknown");

      const emptyReq = new Request("http://localhost/api/test");
      expect(getClientIp(emptyReq)).toBe("unknown");
    });

    test("normalizeIpForRateLimit collapses IPv6 to /64 and hashClientIp is deterministic HMAC", () => {
      expect(normalizeIpForRateLimit("203.0.113.10")).toBe("203.0.113.10");
      expect(normalizeIpForRateLimit("::ffff:203.0.113.10")).toBe(
        "203.0.113.10",
      );
      expect(normalizeIpForRateLimit("2001:0db8:0000:0001::1")).toBe(
        "2001:db8:0:1::/64",
      );
      expect(normalizeIpForRateLimit("2001:db8:0:1:abcd::9999")).toBe(
        "2001:db8:0:1::/64",
      );
      expect(normalizeIpForRateLimit("not-an-ip")).toBe("unknown");

      const h1 = hashClientIp("203.0.113.10", "secret-1");
      const h2 = hashClientIp("203.0.113.10", "secret-1");
      const h3 = hashClientIp("203.0.113.10", "secret-2");
      expect(h1.length).toBe(32);
      expect(h1).toBe(h2);
      expect(h1).not.toBe(h3);
      expect(h1).not.toContain("203.0.113.10");
    });
  });
});
