import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import { Elysia } from "elysia";

const testEnv: {
  NODE_ENV: "production" | "development" | "test";
  DATABASE_URL: string;
  BETTER_AUTH_SECRET: string;
  CLOUDINARY_CLOUD_NAME: string;
  CLOUDINARY_API_KEY: string;
  CLOUDINARY_API_SECRET: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  LISTENBRAINZ_USERNAME: string;
  LISTENBRAINZ_TOKEN: string | undefined;
  ADMIN_EMAIL: string;
  NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT: string;
  NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION: string;
  NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT: string;
  NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION: string;
  CORS_ALLOWED_ORIGINS: string;
  CV_SITE_SYNC_URL: string | undefined;
  CV_SITE_SYNC_SECRET: string | undefined;
  NEXT_PUBLIC_RESUME_URL: string | undefined;
} = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://postgres:postgres@127.0.0.1:5432/test",
  BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  CLOUDINARY_CLOUD_NAME: "demo",
  CLOUDINARY_API_KEY: "test_key",
  CLOUDINARY_API_SECRET: "test_secret",
  GOOGLE_CLIENT_ID: "google_client_id",
  GOOGLE_CLIENT_SECRET: "google_client_secret",
  LISTENBRAINZ_USERNAME: "listenbrainz_user",
  LISTENBRAINZ_TOKEN: undefined,
  ADMIN_EMAIL: "admin@example.com",
  NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT: "http://localhost:3000",
  NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION: "https://site.example",
  NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT: "http://localhost:3000",
  NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION: "https://site.example",
  CORS_ALLOWED_ORIGINS: "https://allowed.example",
  CV_SITE_SYNC_URL: undefined,
  CV_SITE_SYNC_SECRET: undefined,
  NEXT_PUBLIC_RESUME_URL: undefined,
};

mock.module("@/env", () => ({ env: testEnv }));
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async () => null,
    },
  },
}));
mock.module("@/server/db", () => ({
  db: {},
}));

let spotifyRouter: (typeof import("../spotify"))["spotifyRouter"];
let resetNowPlayingCache: (typeof import("../spotify"))["resetNowPlayingCache"];
let expireNowPlayingCache: (typeof import("../spotify"))["expireNowPlayingCache"];
let resolveCoverArtUrl: (typeof import("../spotify"))["resolveCoverArtUrl"];
let resolveSongUrl: (typeof import("../spotify"))["resolveSongUrl"];
let memoryRateLimiter: (typeof import("@/lib/ratelimit"))["memoryRateLimiter"];
let testApp: { handle: (request: Request) => Promise<Response> };

const originalFetch = globalThis.fetch;

function jsonResponse(body: unknown, statusCode = 200): Response {
  return new Response(JSON.stringify(body), {
    status: statusCode,
    headers: { "Content-Type": "application/json" },
  });
}

beforeAll(async () => {
  ({
    spotifyRouter,
    resetNowPlayingCache,
    expireNowPlayingCache,
    resolveCoverArtUrl,
    resolveSongUrl,
  } = await import("../spotify"));
  ({ memoryRateLimiter } = await import("@/lib/ratelimit"));
  testApp = new Elysia({ prefix: "/api" }).use(spotifyRouter);
});

beforeEach(() => {
  testEnv.LISTENBRAINZ_USERNAME = "listenbrainz_user";
  testEnv.LISTENBRAINZ_TOKEN = undefined;
  resetNowPlayingCache();
  memoryRateLimiter?.clear();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("ListenBrainz now-playing router", () => {
  test("returns playing-now track with CAA cover art and skips listens endpoint", async () => {
    const requestedUrls: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      return jsonResponse({
        payload: {
          count: 1,
          playing_now: true,
          user_id: "listenbrainz_user",
          listens: [
            {
              playing_now: true,
              track_metadata: {
                artist_name: "Radiohead",
                track_name: "Everything In Its Right Place",
                release_name: "Kid A",
                mbid_mapping: {
                  recording_mbid: "8c2f3c4e-1b2a-4c3d-9e8f-1234567890ab",
                  release_mbid: "11111111-2222-3333-4444-555555555555",
                  caa_release_mbid: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
                  caa_id: 123456789,
                },
                additional_info: {
                  origin_url: "https://open.spotify.com/track/abc123",
                },
              },
            },
          ],
        },
      });
    }) as typeof fetch;

    const res = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({
      isPlaying: true,
      songName: "Everything In Its Right Place",
      artistName: "Radiohead",
      songURL: "https://open.spotify.com/track/abc123",
      imageURL:
        "https://coverartarchive.org/release/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/123456789-250.jpg",
    });
    expect(requestedUrls.length).toBe(1);
    expect(requestedUrls[0]).toContain("/1/user/listenbrainz_user/playing-now");
  });

  test("falls back to recent listens when nothing is currently playing", async () => {
    const requestedUrls: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.includes("/playing-now")) {
        return jsonResponse({
          payload: {
            count: 0,
            playing_now: false,
            listens: [],
          },
        });
      }

      return jsonResponse({
        payload: {
          count: 1,
          listens: [
            {
              listened_at: 1733200000,
              track_metadata: {
                artist_name: "Daft Punk",
                track_name: "Veridis Quo",
                mbid_mapping: {
                  recording_mbid: "8c2f3c4e-1b2a-4c3d-9e8f-1234567890ab",
                  release_mbid: "11111111-2222-3333-4444-555555555555",
                },
              },
            },
          ],
        },
      });
    }) as typeof fetch;

    const res = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({
      isPlaying: false,
      songName: "Veridis Quo",
      artistName: "Daft Punk",
      songURL:
        "https://musicbrainz.org/recording/8c2f3c4e-1b2a-4c3d-9e8f-1234567890ab",
      imageURL:
        "https://coverartarchive.org/release/11111111-2222-3333-4444-555555555555/front-250",
    });
    expect(requestedUrls.length).toBe(2);
    expect(requestedUrls[1]).toContain(
      "/1/user/listenbrainz_user/listens?count=1",
    );
  });

  test("returns empty payload when both playing-now and listens are empty", async () => {
    globalThis.fetch = (async () =>
      jsonResponse({
        payload: {
          count: 0,
          listens: [],
        },
      })) as typeof fetch;

    const res = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({
      isPlaying: false,
    });
  });

  test("uses release_mbid front-250 fallback when caa_id is absent and no token is set", async () => {
    globalThis.fetch = (async () =>
      jsonResponse({
        payload: {
          count: 1,
          playing_now: true,
          listens: [
            {
              track_metadata: {
                artist_name: "Boards of Canada",
                track_name: "Roygbiv",
                additional_info: {
                  release_mbid: "44444444-5555-6666-7777-888888888888",
                },
              },
            },
          ],
        },
      })) as typeof fetch;

    const res = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({
      isPlaying: true,
      songName: "Roygbiv",
      artistName: "Boards of Canada",
      songURL: "https://listenbrainz.org/user/listenbrainz_user/",
      imageURL:
        "https://coverartarchive.org/release/44444444-5555-6666-7777-888888888888/front-250",
    });
  });

  test("uses metadata lookup fallback when LISTENBRAINZ_TOKEN is set and caches lookup", async () => {
    testEnv.LISTENBRAINZ_TOKEN = "lb-secret-token";
    let lookupCalls = 0;
    let seenAuthHeader = "";

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      seenAuthHeader = headers.get("Authorization") ?? "";

      if (url.includes("/playing-now")) {
        return jsonResponse({
          payload: {
            count: 1,
            playing_now: true,
            listens: [
              {
                track_metadata: {
                  artist_name: "Massive Attack",
                  track_name: "Teardrop",
                  release_name: "Mezzanine",
                },
              },
            ],
          },
        });
      }

      if (url.includes("/1/metadata/lookup/")) {
        lookupCalls++;
        return jsonResponse({
          caa_id: 987654321,
          caa_release_mbid: "22222222-3333-4444-5555-666666666666",
          recording_mbid: "33333333-4444-5555-6666-777777777777",
        });
      }

      return jsonResponse({ payload: { listens: [] } });
    }) as typeof fetch;

    const res = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );

    expect(res.status).toBe(200);
    expect(seenAuthHeader).toBe("Token lb-secret-token");
    expect(lookupCalls).toBe(1);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({
      isPlaying: true,
      songName: "Teardrop",
      artistName: "Massive Attack",
      songURL:
        "https://musicbrainz.org/recording/33333333-4444-5555-6666-777777777777",
      imageURL:
        "https://coverartarchive.org/release/22222222-3333-4444-5555-666666666666/987654321-250.jpg",
    });

    // Clear the 15s response cache while keeping the 1h lookup cache warm
    resetNowPlayingCache(true);

    const res2 = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );
    expect(res2.status).toBe(200);
    expect(lookupCalls).toBe(1);
  });

  test("degrades gracefully when metadata lookup fails", async () => {
    testEnv.LISTENBRAINZ_TOKEN = "lb-secret-token";

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/playing-now")) {
        return jsonResponse({
          payload: {
            count: 1,
            playing_now: true,
            listens: [
              {
                track_metadata: {
                  artist_name: "Massive Attack",
                  track_name: "Teardrop",
                },
              },
            ],
          },
        });
      }

      return new Response("Lookup failed", { status: 500 });
    }) as typeof fetch;

    const res = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({
      isPlaying: true,
      songName: "Teardrop",
      artistName: "Massive Attack",
      songURL: "https://listenbrainz.org/user/listenbrainz_user/",
    });
  });

  test("rejects unsafe origin_url and invalid non-UUID MBIDs", () => {
    const metadata = {
      artist_name: "Artist",
      track_name: "Track",
      additional_info: {
        origin_url: "javascript:alert(1)",
        spotify_id: "data:text/html,evil",
        release_mbid: "../not-a-uuid",
        recording_mbid: "not-a-uuid",
      },
      mbid_mapping: {
        caa_release_mbid: "bad/uuid",
        caa_id: -5,
      },
    };

    expect(resolveCoverArtUrl(metadata, null)).toBe(undefined);
    expect(resolveSongUrl(metadata, null, "listenbrainz_user")).toBe(
      "https://listenbrainz.org/user/listenbrainz_user/",
    );
  });

  test("caches responses within 15s TTL and deduplicates concurrent requests", async () => {
    let fetchCount = 0;

    globalThis.fetch = (async () => {
      fetchCount++;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return jsonResponse({
        payload: {
          count: 1,
          playing_now: true,
          listens: [
            {
              track_metadata: {
                artist_name: "Portishead",
                track_name: "Glory Box",
              },
            },
          ],
        },
      });
    }) as typeof fetch;

    const [res1, res2] = await Promise.all([
      testApp.handle(
        new Request("https://site.example/api/spotify/now-playing"),
      ),
      testApp.handle(
        new Request("https://site.example/api/spotify/now-playing"),
      ),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(fetchCount).toBe(1);

    const res3 = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );
    expect(res3.status).toBe(200);
    expect(fetchCount).toBe(1);
  });

  test("returns 502 when ListenBrainz upstream returns an error", async () => {
    globalThis.fetch = (async () =>
      new Response("User not found", { status: 404 })) as typeof fetch;

    const res = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );

    expect(res.status).toBe(502);
    const body = (await res.json()) as { message: string };
    expect(body.message).toBe("Unable to fetch now-playing track");
  });

  test("degrades gracefully when playing-now is empty and listens times out", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/playing-now")) {
        return jsonResponse({
          payload: {
            count: 0,
            playing_now: false,
            listens: [],
          },
        });
      }

      const abortErr = new Error("The operation was aborted");
      abortErr.name = "AbortError";
      throw abortErr;
    }) as typeof fetch;

    const coldRes = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );
    expect(coldRes.status).toBe(200);
    expect((await coldRes.json()) as Record<string, unknown>).toEqual({
      isPlaying: false,
    });
  });

  test("serves stale cached track with isPlaying=false when listens fallback times out", async () => {
    globalThis.fetch = (async () =>
      jsonResponse({
        payload: {
          count: 1,
          playing_now: true,
          listens: [
            {
              track_metadata: {
                artist_name: "Radiohead",
                track_name: "Nude",
              },
            },
          ],
        },
      })) as typeof fetch;

    const initialRes = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );
    expect(initialRes.status).toBe(200);
    expect((await initialRes.json()) as Record<string, unknown>).toEqual({
      isPlaying: true,
      songName: "Nude",
      artistName: "Radiohead",
      songURL: "https://listenbrainz.org/user/listenbrainz_user/",
    });

    expireNowPlayingCache();
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (String(input).includes("/playing-now")) {
        return jsonResponse({
          payload: {
            count: 0,
            playing_now: false,
            listens: [],
          },
        });
      }
      const abortErr = new Error("The operation was aborted");
      abortErr.name = "AbortError";
      throw abortErr;
    }) as typeof fetch;

    const staleRes = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );
    expect(staleRes.status).toBe(200);
    expect((await staleRes.json()) as Record<string, unknown>).toEqual({
      isPlaying: false,
      songName: "Nude",
      artistName: "Radiohead",
      songURL: "https://listenbrainz.org/user/listenbrainz_user/",
    });
  });

  test("returns 502 on cold start when playing-now times out", async () => {
    globalThis.fetch = (async () => {
      const abortErr = new Error("The operation was aborted");
      abortErr.name = "AbortError";
      throw abortErr;
    }) as typeof fetch;

    const errRes = await testApp.handle(
      new Request("https://site.example/api/spotify/now-playing"),
    );
    expect(errRes.status).toBe(502);
  });
});
