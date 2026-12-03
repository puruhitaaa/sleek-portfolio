"use client";

import { useState } from "react";
import Image from "next/image";
import { Music } from "lucide-react";
import { Skeleton } from "../ui/skeleton";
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
    <div className="group flex flex-col gap-2 rounded-lg border border-stone-800/90 bg-stone-900/80 p-3 sm:flex-row sm:justify-between sm:gap-[initial]">
      {loadingData ? (
        <>
          <div className="flex flex-col justify-between gap-2">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-24" />
          </div>

          <Skeleton className="h-20 w-20" />
        </>
      ) : isError ? (
        <div className="flex flex-col justify-between gap-2">
          <p className="text-sm text-zinc-400 dark:text-zinc-600">
            Last Played
          </p>
          <h2 className="font-medium text-zinc-500">Unable to load</h2>
        </div>
      ) : (
        <>
          <div className="flex flex-col justify-between gap-2">
            <p
              className={cn("text-sm text-zinc-400 dark:text-zinc-600", {
                "!text-green-500": spotifyData?.isPlaying,
              })}
            >
              {spotifyData?.isPlaying ? "Now Playing" : "Last Played"}
            </p>
            <h2 className="font-medium">
              {trackLabel ? (
                safeSongUrl ? (
                  <a
                    href={safeSongUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline"
                  >
                    {trackLabel}
                  </a>
                ) : (
                  trackLabel
                )
              ) : (
                <span className="text-zinc-500">No recent tracks</span>
              )}
            </h2>
          </div>
          {showImage && imageUrl ? (
            <Image
              src={imageUrl}
              alt={trackLabel || "Album cover"}
              className="h-20 w-20 rounded-lg grayscale transition-all duration-300 group-hover:grayscale-0"
              width={250}
              height={250}
              onError={() => setFailedImageUrl(imageUrl)}
            />
          ) : (
            <div
              className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-stone-800/80 text-zinc-500"
              aria-label="No album cover"
            >
              <Music className="h-6 w-6" />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default SpotifyWidget;
