import { Elysia, status } from "elysia";
import { env } from "@/env";
import { isSafeHttpUrl } from "@/lib/security";
import { authPlugin } from "../context";

export interface NowPlayingPayload {
  isPlaying: boolean;
  songName: string | undefined;
  artistName: string | undefined;
  songURL: string | undefined;
  imageURL: string | undefined;
}

interface ListenBrainzMbidMapping {
  recording_mbid?: string;
  release_mbid?: string;
  caa_id?: number;
  caa_release_mbid?: string;
  artist_mbids?: string[];
}

interface ListenBrainzAdditionalInfo {
  origin_url?: string;
  spotify_id?: string;
  recording_mbid?: string;
  release_mbid?: string;
}

export interface ListenBrainzTrackMetadata {
  artist_name?: string;
  track_name?: string;
  release_name?: string;
  mbid_mapping?: ListenBrainzMbidMapping;
  additional_info?: ListenBrainzAdditionalInfo;
}

interface ListenBrainzListen {
  listened_at?: number;
  playing_now?: boolean;
  track_metadata?: ListenBrainzTrackMetadata;
}

interface ListenBrainzListensResponse {
  payload?: {
    count?: number;
    playing_now?: boolean;
    listens?: ListenBrainzListen[];
    user_id?: string;
  };
}

export interface ListenBrainzLookupResponse {
  caa_id?: number;
  caa_release_mbid?: string;
  release_mbid?: string;
  recording_mbid?: string;
}

const LISTENBRAINZ_API_BASE = "https://api.listenbrainz.org";
const COVER_ART_ARCHIVE_BASE = "https://coverartarchive.org";
const LISTENBRAINZ_USER_AGENT =
  "sleek-portfolio/1.0 (+https://baiqueee.vercel.app)";

const CACHE_TTL_MS = 15_000;
const DEGRADED_CACHE_TTL_MS = 5_000;
const LOOKUP_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_LOOKUP_CACHE_ENTRIES = 100;
const FETCH_TIMEOUT_MS = 10_000;
const LOOKUP_TIMEOUT_MS = 3_500;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let cachedPayload: { data: NowPlayingPayload; expiresAt: number } | null = null;
let inFlightFetch: Promise<NowPlayingPayload> | null = null;
const lookupCache = new Map<
  string,
  { data: ListenBrainzLookupResponse | null; expiresAt: number }
>();

export function resetNowPlayingCache(keepLookupCache = false): void {
  cachedPayload = null;
  inFlightFetch = null;
  if (!keepLookupCache) {
    lookupCache.clear();
  }
}

export function expireNowPlayingCache(): void {
  if (cachedPayload) {
    cachedPayload.expiresAt = 0;
  }
}

export const resetSpotifyCache = resetNowPlayingCache;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function buildListenBrainzHeaders(
  token: string | undefined = env.LISTENBRAINZ_TOKEN,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": LISTENBRAINZ_USER_AGENT,
  };

  const trimmedToken = token?.trim();
  if (trimmedToken) {
    headers.Authorization = `Token ${trimmedToken}`;
  }

  return headers;
}

export function resolveCoverArtUrl(
  metadata: ListenBrainzTrackMetadata,
  lookup?: ListenBrainzLookupResponse | null,
): string | undefined {
  const mapping = metadata.mbid_mapping;
  if (
    isValidUuid(mapping?.caa_release_mbid) &&
    isPositiveSafeInt(mapping?.caa_id)
  ) {
    return `${COVER_ART_ARCHIVE_BASE}/release/${mapping.caa_release_mbid.trim()}/${mapping.caa_id}-250.jpg`;
  }

  if (
    isValidUuid(lookup?.caa_release_mbid) &&
    isPositiveSafeInt(lookup?.caa_id)
  ) {
    return `${COVER_ART_ARCHIVE_BASE}/release/${lookup.caa_release_mbid.trim()}/${lookup.caa_id}-250.jpg`;
  }

  const releaseCandidates = [
    mapping?.release_mbid,
    metadata.additional_info?.release_mbid,
    lookup?.release_mbid,
  ];
  for (const candidate of releaseCandidates) {
    if (isValidUuid(candidate)) {
      return `${COVER_ART_ARCHIVE_BASE}/release/${candidate.trim()}/front-250`;
    }
  }

  return undefined;
}

export function resolveSongUrl(
  metadata: ListenBrainzTrackMetadata,
  lookup: ListenBrainzLookupResponse | null | undefined,
  username: string,
): string | undefined {
  const originUrl = metadata.additional_info?.origin_url?.trim();
  if (originUrl && isSafeHttpUrl(originUrl)) {
    return originUrl;
  }

  const spotifyUrl = metadata.additional_info?.spotify_id?.trim();
  if (spotifyUrl && isSafeHttpUrl(spotifyUrl)) {
    return spotifyUrl;
  }

  const recordingCandidates = [
    metadata.mbid_mapping?.recording_mbid,
    metadata.additional_info?.recording_mbid,
    lookup?.recording_mbid,
  ];
  for (const candidate of recordingCandidates) {
    if (isValidUuid(candidate)) {
      return `https://musicbrainz.org/recording/${candidate.trim()}`;
    }
  }

  const trimmedUser = username.trim();
  if (trimmedUser) {
    return `https://listenbrainz.org/user/${encodeURIComponent(trimmedUser)}/`;
  }

  return undefined;
}

async function fetchListenBrainzJson<T>(
  url: string,
  headers: Record<string, string>,
  label: string,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(url, {
      cache: "no-store",
      headers,
      signal: controller.signal,
    });

    if (!resp.ok) {
      const bodyText = await resp.text().catch(() => "");
      const snippet = bodyText.trim().slice(0, 200);
      throw new Error(
        `ListenBrainz ${label} API error: ${resp.status}${snippet ? ` - ${snippet}` : ""}`,
      );
    }

    return (await resp.json()) as T;
  } catch (error) {
    if (
      controller.signal.aborted ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      throw new Error(
        `ListenBrainz ${label} request timed out after ${timeoutMs}ms`,
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function setBoundedLookupCache(
  key: string,
  data: ListenBrainzLookupResponse | null,
): void {
  if (lookupCache.size >= MAX_LOOKUP_CACHE_ENTRIES) {
    const oldestKey = lookupCache.keys().next().value;
    if (oldestKey !== undefined) {
      lookupCache.delete(oldestKey);
    }
  }
  lookupCache.set(key, {
    data,
    expiresAt: Date.now() + LOOKUP_CACHE_TTL_MS,
  });
}

async function lookupMetadataFallback(
  artistName: string,
  trackName: string,
  releaseName?: string,
): Promise<ListenBrainzLookupResponse | null> {
  if (!env.LISTENBRAINZ_TOKEN?.trim()) {
    return null;
  }

  const cacheKey = `${artistName.trim().toLowerCase()}::${trackName.trim().toLowerCase()}::${(releaseName ?? "").trim().toLowerCase()}`;
  const cached = lookupCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const params = new URLSearchParams({
    artist_name: artistName,
    recording_name: trackName,
    metadata: "true",
  });
  const trimmedRelease = releaseName?.trim();
  if (trimmedRelease) {
    params.set("release_name", trimmedRelease);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);

  try {
    const resp = await fetch(
      `${LISTENBRAINZ_API_BASE}/1/metadata/lookup/?${params.toString()}`,
      {
        cache: "no-store",
        headers: buildListenBrainzHeaders(),
        signal: controller.signal,
      },
    );

    if (!resp.ok) {
      return null;
    }

    const data = (await resp.json()) as ListenBrainzLookupResponse;
    setBoundedLookupCache(cacheKey, data);
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function hasDirectCoverArtMapping(
  metadata: ListenBrainzTrackMetadata,
): boolean {
  return (
    isValidUuid(metadata.mbid_mapping?.caa_release_mbid) &&
    isPositiveSafeInt(metadata.mbid_mapping?.caa_id)
  );
}

interface FetchResult {
  data: NowPlayingPayload;
  ttlMs: number;
}

async function fetchNowPlaying(): Promise<FetchResult> {
  const username = env.LISTENBRAINZ_USERNAME?.trim();
  if (!username) {
    throw new Error("ListenBrainz username is missing (LISTENBRAINZ_USERNAME)");
  }

  const encodedUser = encodeURIComponent(username);
  const headers = buildListenBrainzHeaders();

  const playingNowResp =
    await fetchListenBrainzJson<ListenBrainzListensResponse>(
      `${LISTENBRAINZ_API_BASE}/1/user/${encodedUser}/playing-now`,
      headers,
      "playing-now",
    );

  let listen = playingNowResp?.payload?.listens?.[0];
  let isPlaying = Boolean(listen);

  if (!listen) {
    try {
      const listensResp =
        await fetchListenBrainzJson<ListenBrainzListensResponse>(
          `${LISTENBRAINZ_API_BASE}/1/user/${encodedUser}/listens?count=1`,
          headers,
          "listens",
        );
      listen = listensResp?.payload?.listens?.[0];
      isPlaying = false;
    } catch (error) {
      // ListenBrainz /listens queries TimescaleDB and can stall under load;
      // degrade gracefully instead of failing the widget when playing-now succeeded.
      const message = error instanceof Error ? error.message : String(error);
      console.warn("ListenBrainz listens fallback failed:", message);
      if (
        cachedPayload &&
        (cachedPayload.data.songName || cachedPayload.data.artistName)
      ) {
        return {
          data: { ...cachedPayload.data, isPlaying: false },
          ttlMs: DEGRADED_CACHE_TTL_MS,
        };
      }
      return {
        data: {
          isPlaying: false,
          songName: undefined,
          artistName: undefined,
          songURL: undefined,
          imageURL: undefined,
        },
        ttlMs: DEGRADED_CACHE_TTL_MS,
      };
    }
  }

  const metadata = listen?.track_metadata;
  if (!metadata) {
    return {
      data: {
        isPlaying: false,
        songName: undefined,
        artistName: undefined,
        songURL: undefined,
        imageURL: undefined,
      },
      ttlMs: CACHE_TTL_MS,
    };
  }

  const songName = metadata.track_name?.trim() || undefined;
  const artistName = metadata.artist_name?.trim() || undefined;

  let lookup: ListenBrainzLookupResponse | null = null;
  if (!hasDirectCoverArtMapping(metadata) && artistName && songName) {
    lookup = await lookupMetadataFallback(
      artistName,
      songName,
      metadata.release_name,
    );
  }

  return {
    data: {
      isPlaying,
      songName,
      artistName,
      songURL: resolveSongUrl(metadata, lookup, username),
      imageURL: resolveCoverArtUrl(metadata, lookup),
    },
    ttlMs: CACHE_TTL_MS,
  };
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
          .then(({ data, ttlMs }) => {
            cachedPayload = { data, expiresAt: Date.now() + ttlMs };
            return data;
          })
          .finally(() => {
            inFlightFetch = null;
          });
      }

      try {
        return await inFlightFetch;
      } catch (error) {
        console.error(
          "Failed to fetch ListenBrainz tracks:",
          error instanceof Error ? error.message : error,
        );
        if (
          cachedPayload &&
          (cachedPayload.data.songName || cachedPayload.data.artistName)
        ) {
          return cachedPayload.data;
        }
        return status(502, { message: "Unable to fetch now-playing track" });
      }
    },
    {
      rateLimit: { key: "spotify:now-playing", limit: 30, windowMs: 60_000 },
    },
  );
