import { Elysia, status } from "elysia";
import { env } from "@/env";
import { isSafeHttpUrl } from "@/lib/security";
import { authPlugin } from "../context";

interface NowPlayingPayload {
  isPlaying: boolean;
  songName: string | undefined;
  artistName: string | undefined;
  songURL: string | undefined;
  imageURL: string | undefined;
}

const CACHE_TTL_MS = 15_000;
const FETCH_TIMEOUT_MS = 4_000;

let cachedPayload: { data: NowPlayingPayload; expiresAt: number } | null = null;
let inFlightFetch: Promise<NowPlayingPayload> | null = null;

async function fetchNowPlaying(): Promise<NowPlayingPayload> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const resp = await fetch(
      `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${encodeURIComponent(env.LASTFM_USERNAME)}&api_key=${encodeURIComponent(env.LASTFM_API_KEY)}&format=json&limit=2`,
      {
        cache: "no-store",
        signal: controller.signal,
      },
    );

    if (!resp.ok) {
      throw new Error(`Last.fm API error: ${resp.status}`);
    }

    const response = (await resp.json()) as {
      recenttracks?: {
        track?: Array<{
          name: string;
          artist: { "#text": string };
          url: string;
          image: Array<{ "#text": string }>;
          "@attr"?: { nowplaying: string };
        }>;
      };
    };

    const tracks = response?.recenttracks?.track;
    const song = Array.isArray(tracks) ? tracks[0] : undefined;

    if (!song) {
      return {
        isPlaying: false,
        songName: undefined,
        artistName: undefined,
        songURL: undefined,
        imageURL: undefined,
      };
    }

    const rawSongUrl = song.url;
    const rawImageUrl = song.image?.[3]?.["#text"];

    return {
      isPlaying: song["@attr"]?.nowplaying === "true",
      songName: song.name,
      artistName: song.artist["#text"],
      songURL:
        rawSongUrl && isSafeHttpUrl(rawSongUrl) ? rawSongUrl : undefined,
      imageURL:
        rawImageUrl && isSafeHttpUrl(rawImageUrl) ? rawImageUrl : undefined,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export const spotifyRouter = new Elysia({ prefix: "/spotify" })
  .use(authPlugin)
  .get(
    "/now-playing",
    async () => {
      const now = Date.now();
      if (cachedPayload && cachedPayload.expiresAt > now) {
        return cachedPayload.data;
      }

      if (!inFlightFetch) {
        inFlightFetch = fetchNowPlaying()
          .then((data) => {
            cachedPayload = { data, expiresAt: Date.now() + CACHE_TTL_MS };
            return data;
          })
          .finally(() => {
            inFlightFetch = null;
          });
      }

      try {
        return await inFlightFetch;
      } catch (error) {
        console.error("Failed to fetch Last.fm recent tracks:", error);
        return status(502, { message: "Unable to fetch now-playing track" });
      }
    },
    {
      rateLimit: { key: "spotify:now-playing", limit: 30, windowMs: 60_000 },
    },
  );
