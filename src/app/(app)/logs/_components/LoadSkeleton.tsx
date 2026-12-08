"use client";

import { Skeleton } from "@/components/ui/skeleton";

export const LoadSkeleton = () => {
  return (
    <div
      className="divide-y divide-border border-y border-border"
      aria-label="Loading logs"
    >
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="space-y-2.5 py-5">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-4 w-24" />
          </div>
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </div>
      ))}
    </div>
  );
};
