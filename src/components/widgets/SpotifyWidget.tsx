"use client";

import { useState } from "react";
import Image from "next/image";
import { Music, RefreshCw } from "lucide-react";
import { Skeleton } from "../ui/skeleton";
import { Button } from "../ui/button";
import { isSafeHttpUrl } from "@/lib/security";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/eden";

function SpotifyWidget() {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);

  const {
    data: spotifyData,
    isLoading: loadingData,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["spotify", "nowPlaying"],
    queryFn: async () => {
      const { data, error } = await api.spotify["now-playing"].get();
      if (error) throw error;
      return data;
    },
    refetchInterval: (query) =>
      query.state.status === "error" ? 30_000 : 10_000,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 0,
  });

  const trackLabel = [spotifyData?.artistName, spotifyData?.songName]
    .filter(Boolean)
    .join(" - ");
  const safeSongUrl =
    spotifyData?.songURL && isSafeHttpUrl(spotifyData.songURL)
      ? spotifyData.songURL
      : undefined;
  const imageUrl = spotifyData?.imageURL;
  const showImage = Boolean(imageUrl && failedImageUrl !== imageUrl);

  return (
    <div className="group flex flex-col gap-3 rounded-lg border border-border bg-card p-3.5 text-card-foreground sm:flex-row sm:items-center sm:justify-between">
      {loadingData ? (
        <>
          <div className="flex flex-col justify-between gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-44" />
          </div>

          <Skeleton className="h-16 w-16 shrink-0 rounded-md" />
        </>
      ) : isError ? (
        <div
          role="alert"
          className="flex w-full flex-col items-start justify-between gap-3 sm:flex-row sm:items-center"
        >
          <div className="space-y-1">
            <p className="font-mono text-xs text-muted-foreground">
              Listening activity
            </p>
            <p className="text-sm font-medium text-foreground">
              Could not reach listening service.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", isFetching && "animate-spin")}
              aria-hidden="true"
            />
            <span>{isFetching ? "Retrying..." : "Retry"}</span>
          </Button>
        </div>
      ) : (
        <>
          <div className="flex min-w-0 flex-col justify-between gap-1.5">
            <p
              className={cn(
                "inline-flex items-center gap-2 font-mono text-xs text-muted-foreground",
                spotifyData?.isPlaying && "font-medium text-status-live",
              )}
            >
              {spotifyData?.isPlaying && (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full bg-status-live"
                />
              )}
              <span>
                {spotifyData?.isPlaying ? "Now Playing" : "Last Played"}
              </span>
            </p>
            <h2 className="truncate text-sm font-medium text-foreground sm:text-base">
              {trackLabel ? (
                safeSongUrl ? (
                  <a
                    href={safeSongUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline decoration-border underline-offset-4 transition-colors hover:text-brand hover:decoration-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {trackLabel}
                  </a>
                ) : (
                  trackLabel
                )
              ) : (
                <span className="text-muted-foreground">No recent tracks</span>
              )}
            </h2>
          </div>

          {showImage && imageUrl ? (
            <Image
              src={imageUrl}
              alt={trackLabel || "Album cover"}
              sizes="64px"
              className="h-16 w-16 shrink-0 rounded-md border border-border object-cover transition-all duration-300 [@media(hover:hover)]:grayscale [@media(hover:hover)]:group-hover:grayscale-0"
              width={64}
              height={64}
              onError={() => setFailedImageUrl(imageUrl)}
            />
          ) : (
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground"
              aria-label="No album cover"
            >
              <Music className="h-5 w-5" aria-hidden="true" />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default SpotifyWidget;
