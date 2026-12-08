"use client";

import { Skeleton } from "@/components/ui/skeleton";

export const LoadSkeleton = () => {
  return (
    <div
      className="divide-y divide-border border-y border-border"
      aria-label="Loading guestbook notes"
    >
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="space-y-3 py-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Skeleton className="h-8 w-8 rounded-full" />
              <Skeleton className="h-4 w-28" />
            </div>
            <Skeleton className="h-3.5 w-20" />
          </div>
          <div className="space-y-2 pl-11">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
};
