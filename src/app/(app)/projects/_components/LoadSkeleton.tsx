"use client";

import { Skeleton } from "@/components/ui/skeleton";

export const LoadSkeleton = () => {
  return (
    <div className="space-y-6" aria-label="Loading projects">
      {Array.from({ length: 2 }).map((_, index) => (
        <div
          key={index}
          className="overflow-hidden rounded-lg border border-border bg-card"
        >
          <Skeleton className="aspect-[2/1] w-full rounded-none" />
          <div className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
            <div className="flex gap-4 pt-1">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-16" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
