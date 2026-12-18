import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";

const testEnv = {
  NODE_ENV: "production" as const,
  DATABASE_URL: "postgres://postgres:postgres@127.0.0.1:5432/test",
  BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  CLOUDINARY_CLOUD_NAME: "demo",
  CLOUDINARY_API_KEY: "test_key",
  CLOUDINARY_API_SECRET: "test_secret",
  GOOGLE_CLIENT_ID: "google_client_id",
  GOOGLE_CLIENT_SECRET: "google_client_secret",
  LISTENBRAINZ_USERNAME: "listenbrainz_user",
  LISTENBRAINZ_TOKEN: undefined as string | undefined,
  ADMIN_EMAIL: "admin@example.com",
  NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT: "http://localhost:3000",
  NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION: "https://site.example",
  NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT: "http://localhost:3000",
  NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION: "https://site.example",
  CORS_ALLOWED_ORIGINS: "https://allowed.example",
  CV_SITE_SYNC_URL: undefined,
  CV_SITE_SYNC_SECRET: undefined,
  NEXT_PUBLIC_RESUME_URL: undefined,
  GEMINI_API_KEY: undefined as string | undefined,
  GEMINI_MODEL: "gemini-3.5-flash-lite" as const,
  GEMINI_DECISION_MODEL: "gemini-decision-2" as const,
  TURNSTILE_SECRET: undefined as string | undefined,
  TURNSTILE_HOSTNAMES: undefined as string | undefined,
  TRUSTED_PROXY_PROVIDER: "vercel" as const,
  CHAT_IP_RPM: 5,
  CHAT_IP_RPD: 25,
  CHAT_ENDPOINT_IP_RPM: 12,
  CHAT_ENDPOINT_IP_RPD: 60,
  CHAT_GLOBAL_RPM: 10,
  CHAT_GLOBAL_RPD: 250,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined as string | undefined,
};

mock.module("@/env", () => ({ env: testEnv }));

type MockSession = {
  session: { id: string; userId: string };
  user: { id: string; email: string; role: string; name: string };
} | null;

let currentSession: MockSession = null;
let mockDbRows: unknown[] = [];

const makeChain = () => {
  const chain: Record<string, unknown> = {
    from: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => Promise.resolve(mockDbRows),
    returning: () => Promise.resolve(mockDbRows),
    then: (resolve: (value: unknown[]) => unknown) =>
      Promise.resolve(mockDbRows).then(resolve),
    values: () => chain,
    set: () => chain,
    onConflictDoUpdate: () => chain,
  };
  return chain;
};

mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async () => currentSession,
    },
  },
}));

mock.module("@/server/db", () => ({
  db: {
    select: () => makeChain(),
    insert: () => makeChain(),
    update: () => makeChain(),
    delete: () => makeChain(),
  },
}));

let app: (typeof import("../index"))["app"];
let isUserAdmin: (typeof import("../context"))["isUserAdmin"];
let memoryRateLimiter: (typeof import("@/lib/ratelimit"))["memoryRateLimiter"];
let resetSpotifyCache: (typeof import("../routers/spotify"))["resetSpotifyCache"];

beforeAll(async () => {
  ({ app } = await import("../index"));
  ({ isUserAdmin } = await import("../context"));
  ({ memoryRateLimiter } = await import("@/lib/ratelimit"));
  ({ resetSpotifyCache } = await import("../routers/spotify"));
});

beforeEach(() => {
  currentSession = null;
  mockDbRows = [];
  memoryRateLimiter?.clear();
  resetSpotifyCache?.();
});

describe("Elysia security controls", () => {
  test("CORS allows configured origins and does not reflect untrusted origins", async () => {
    const trustedRes = await app.handle(
      new Request("https://site.example/api/bio", {
        method: "GET",
        headers: { Origin: "https://allowed.example" },
      }),
    );
    expect(trustedRes.headers.get("access-control-allow-origin")).toBe(
      "https://allowed.example",
    );
    expect(trustedRes.headers.get("access-control-allow-credentials")).toBe(
      "true",
    );

    const untrustedRes = await app.handle(
      new Request("https://site.example/api/bio", {
        method: "GET",
        headers: { Origin: "https://evil.example" },
      }),
    );
    expect(untrustedRes.headers.get("access-control-allow-origin")).not.toBe(
      "https://evil.example",
    );
  });

  test("CSRF Origin guard blocks untrusted origins and cross-site mutations", async () => {
    currentSession = {
      session: { id: "s1", userId: "u1" },
      user: {
        id: "u1",
        email: "admin@example.com",
        role: "admin",
        name: "Admin",
      },
    };

    const evilOriginRes = await app.handle(
      new Request("https://site.example/api/posts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({ title: "x", content: "y" }),
      }),
    );
    expect(evilOriginRes.status).toBe(403);

    const nullOriginRes = await app.handle(
      new Request("https://site.example/api/posts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "null",
        },
        body: JSON.stringify({ title: "x", content: "y" }),
      }),
    );
    expect(nullOriginRes.status).toBe(403);

    const crossSiteRes = await app.handle(
      new Request("https://site.example/api/posts/post-1", {
        method: "DELETE",
        headers: {
          "Sec-Fetch-Site": "cross-site",
        },
      }),
    );
    expect(crossSiteRes.status).toBe(403);
  });

  test("Swagger UI is disabled in production", async () => {
    const res = await app.handle(
      new Request("https://site.example/api/swagger", { method: "GET" }),
    );
    expect(res.status).toBe(404);
  });

  test("isUserAdmin enforces both role=admin and optional ADMIN_EMAIL", () => {
    expect(
      isUserAdmin({ role: "admin", email: "admin@example.com" }),
    ).toBe(true);
    expect(
      isUserAdmin({ role: "admin", email: "ADMIN@EXAMPLE.COM" }),
    ).toBe(true);
    expect(
      isUserAdmin({ role: "admin", email: "attacker@example.com" }),
    ).toBe(false);
    expect(
      isUserAdmin({ role: "user", email: "admin@example.com" }),
    ).toBe(false);
    expect(isUserAdmin(null)).toBe(false);
  });

  test("non-admin user is forbidden from admin endpoints", async () => {
    currentSession = {
      session: { id: "s2", userId: "u2" },
      user: {
        id: "u2",
        email: "user@example.com",
        role: "user",
        name: "Regular User",
      },
    };

    const bioRes = await app.handle(
      new Request("https://site.example/api/bio", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://site.example",
        },
        body: JSON.stringify({ greeting: "Hacked" }),
      }),
    );
    expect(bioRes.status).toBe(403);
    const bioBody = (await bioRes.json()) as { message: string };
    expect(bioBody.message).not.toContain("hughdev101");
    expect(bioBody.message).not.toContain("admin@example.com");

    const uploadRes = await app.handle(
      new Request("https://site.example/api/cloudinary/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://site.example",
        },
        body: JSON.stringify({
          image: "data:image/png;base64,AAAA",
          folder: "projects",
        }),
      }),
    );
    expect(uploadRes.status).toBe(403);
  });

  test("unpublished post detail returns 404 to non-admins", async () => {
    mockDbRows = [
      {
        id: "post-1",
        title: "Secret Draft",
        content: "<p>Draft</p>",
        isPublished: false,
        isPinned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        publishedAt: null,
      },
    ];

    const anonRes = await app.handle(
      new Request("https://site.example/api/posts/post-1", { method: "GET" }),
    );
    expect(anonRes.status).toBe(404);

    currentSession = {
      session: { id: "s1", userId: "u1" },
      user: {
        id: "u1",
        email: "admin@example.com",
        role: "admin",
        name: "Admin",
      },
    };
    const adminRes = await app.handle(
      new Request("https://site.example/api/posts/post-1", { method: "GET" }),
    );
    expect(adminRes.status).toBe(200);
  });

  test("projects endpoint rejects javascript: URLs", async () => {
    currentSession = {
      session: { id: "s1", userId: "u1" },
      user: {
        id: "u1",
        email: "admin@example.com",
        role: "admin",
        name: "Admin",
      },
    };

    const res = await app.handle(
      new Request("https://site.example/api/projects", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://site.example",
        },
        body: JSON.stringify({
          name: "Test",
          description: "Desc",
          image: "https://res.cloudinary.com/demo/image/upload/v1/projects/a.png",
          websiteLink: "javascript:alert(1)",
        }),
      }),
    );
    expect(res.status).toBe(400);
  });

  test("cloudinary endpoints reject invalid folder, SVG payload, and path traversal publicId", async () => {
    currentSession = {
      session: { id: "s1", userId: "u1" },
      user: {
        id: "u1",
        email: "admin@example.com",
        role: "admin",
        name: "Admin",
      },
    };

    const badFolderRes = await app.handle(
      new Request("https://site.example/api/cloudinary/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://site.example",
        },
        body: JSON.stringify({
          image:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          folder: "arbitrary",
        }),
      }),
    );
    expect([400, 422]).toContain(badFolderRes.status);

    const svgRes = await app.handle(
      new Request("https://site.example/api/cloudinary/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://site.example",
        },
        body: JSON.stringify({
          image: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
          folder: "projects",
        }),
      }),
    );
    expect(svgRes.status).toBe(400);

    const badDeleteRes = await app.handle(
      new Request("https://site.example/api/cloudinary/delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://site.example",
        },
        body: JSON.stringify({
          publicId: "projects/../secret",
        }),
      }),
    );
    expect(badDeleteRes.status).toBe(400);
  });

  test("guestbook DELETE permits admin moderation and blocks other users", async () => {
    mockDbRows = [
      {
        id: "c1",
        userId: "author-1",
        content: "hello",
        createdAt: new Date(),
      },
    ];

    currentSession = {
      session: { id: "s2", userId: "other-user" },
      user: {
        id: "other-user",
        email: "other@example.com",
        role: "user",
        name: "Other",
      },
    };
    const forbiddenRes = await app.handle(
      new Request("https://site.example/api/guestbook/c1", {
        method: "DELETE",
        headers: { Origin: "https://site.example" },
      }),
    );
    expect(forbiddenRes.status).toBe(403);

    currentSession = {
      session: { id: "s1", userId: "admin-1" },
      user: {
        id: "admin-1",
        email: "admin@example.com",
        role: "admin",
        name: "Admin",
      },
    };
    const adminRes = await app.handle(
      new Request("https://site.example/api/guestbook/c1", {
        method: "DELETE",
        headers: { Origin: "https://site.example" },
      }),
    );
    expect(adminRes.status).toBe(200);
  });

  test("rate limiting enforces 429 on repeated bio updates", async () => {
    currentSession = {
      session: { id: "s1", userId: "u1" },
      user: {
        id: "u1",
        email: "admin@example.com",
        role: "admin",
        name: "Admin",
      },
    };
    mockDbRows = [
      {
        id: "default",
        name: "Baiq",
        role: "Dev",
        avatar: "/assets/images/home-pic.webp",
        greeting: "Hi",
        content: "<p>Hello</p>",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    let lastStatus = 200;
    for (let i = 0; i < 21; i++) {
      const res = await app.handle(
        new Request("https://site.example/api/bio", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://site.example",
          },
          body: JSON.stringify({ greeting: "Hi" }),
        }),
      );
      lastStatus = res.status;
    }

    expect(lastStatus).toBe(429);
  });

  test("list endpoints set cache-control: no-store", async () => {
    for (const path of ["/api/projects", "/api/posts", "/api/logs"]) {
      const res = await app.handle(
        new Request(`https://site.example${path}`, { method: "GET" }),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  test("publish toggle endpoints enforce admin access and update for admins", async () => {
    currentSession = {
      session: { id: "s2", userId: "u2" },
      user: {
        id: "u2",
        email: "user@example.com",
        role: "user",
        name: "Regular User",
      },
    };

    for (const path of [
      "/api/projects/p1/publish",
      "/api/posts/p1/publish",
      "/api/logs/l1/publish",
    ]) {
      const forbiddenRes = await app.handle(
        new Request(`https://site.example${path}`, {
          method: "PATCH",
          headers: { Origin: "https://site.example" },
        }),
      );
      expect(forbiddenRes.status).toBe(403);
    }

    currentSession = {
      session: { id: "s1", userId: "u1" },
      user: {
        id: "u1",
        email: "admin@example.com",
        role: "admin",
        name: "Admin",
      },
    };
    mockDbRows = [
      {
        id: "p1",
        name: "Project",
        title: "Post/Log",
        description: "Desc",
        content: "Body",
        category: "development",
        image: "https://res.cloudinary.com/demo/image/upload/v1/projects/a.png",
        websiteLink: null,
        githubLink: null,
        youtubeLink: null,
        isPinned: true,
        isPublished: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    for (const path of [
      "/api/projects/p1/publish",
      "/api/posts/p1/publish",
      "/api/logs/l1/publish",
    ]) {
      const okRes = await app.handle(
        new Request(`https://site.example${path}`, {
          method: "PATCH",
          headers: { Origin: "https://site.example" },
        }),
      );
      expect(okRes.status).toBe(200);
    }
  });

  test("spotify now-playing uses trimmed ListenBrainz credentials, caches result, and returns 502 on upstream error", async () => {
    const originalFetch = globalThis.fetch;
    const prevToken = testEnv.LISTENBRAINZ_TOKEN;
    const prevUser = testEnv.LISTENBRAINZ_USERNAME;
    let requestedUrl = "";
    let seenAuthHeader = "";

    try {
      testEnv.LISTENBRAINZ_TOKEN = "  lb_token  ";
      testEnv.LISTENBRAINZ_USERNAME = " lb_user\n";

      globalThis.fetch = (async (
        input: RequestInfo | URL,
        init?: RequestInit,
      ) => {
        requestedUrl = String(input);
        seenAuthHeader = new Headers(init?.headers).get("Authorization") ?? "";
        return new Response(
          JSON.stringify({
            payload: {
              count: 1,
              playing_now: true,
              listens: [
                {
                  track_metadata: {
                    track_name: "Song Title",
                    artist_name: "Artist Name",
                    mbid_mapping: {
                      caa_release_mbid:
                        "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
                      caa_id: 12345,
                    },
                    additional_info: {
                      origin_url: "https://open.spotify.com/track/xyz",
                    },
                  },
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const okRes = await app.handle(
        new Request("https://site.example/api/spotify/now-playing", {
          method: "GET",
        }),
      );
      expect(okRes.status).toBe(200);
      expect(requestedUrl).toContain("/1/user/lb_user/playing-now");
      expect(seenAuthHeader).toBe("Token lb_token");
      const payload = (await okRes.json()) as {
        isPlaying: boolean;
        songName: string;
        artistName: string;
      };
      expect(payload.isPlaying).toBe(true);
      expect(payload.songName).toBe("Song Title");
      expect(payload.artistName).toBe("Artist Name");

      resetSpotifyCache();
      globalThis.fetch = (async () =>
        new Response("User not found", { status: 404 })) as typeof fetch;

      const errRes = await app.handle(
        new Request("https://site.example/api/spotify/now-playing", {
          method: "GET",
        }),
      );
      expect(errRes.status).toBe(502);
    } finally {
      globalThis.fetch = originalFetch;
      testEnv.LISTENBRAINZ_TOKEN = prevToken;
      testEnv.LISTENBRAINZ_USERNAME = prevUser;
    }
  });
});
