"use client";

import { Skeleton } from "@/components/ui/skeleton";

export const LoadSkeleton = () => {
  return (
    <div
      className="divide-y divide-border border-y border-border"
      aria-label="Loading posts"
    >
      {Array.from({ length: 5 }).map((_, index) => (
        <div
          key={index}
          className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-24" />
        </div>
      ))}
    </div>
  );
};
