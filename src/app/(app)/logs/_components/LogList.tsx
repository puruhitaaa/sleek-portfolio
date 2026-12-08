"use client";

import { useEffect } from "react";
import { useInView } from "react-intersection-observer";
import { useQueryState } from "nuqs";
import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/lib/eden";
import { useSession } from "@/lib/auth-client";
import { QueryStateCard } from "@/components/shared/QueryStateCard";
import { LogItem } from "./LogItem";
import { LoadSkeleton } from "./LoadSkeleton";

function LogList() {
  const { ref, inView } = useInView();
  const [category, setCategory] = useQueryState("category");
  const [sort] = useQueryState("sort");
  const { data: authData } = useSession();
  const isAdmin = Boolean(
    authData?.session && authData?.user?.role === "admin",
  );

  const currentSort = (sort === "oldest" ? "oldest" : "newest") as
    | "newest"
    | "oldest";
  const hasCategoryFilter = Boolean(category && category !== "all");

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isPending,
    isError,
    isFetching,
    refetch,
  } = useInfiniteQuery({
    queryKey: [
      "logs",
      "list",
      {
        category: category ?? undefined,
        sort: currentSort,
        published: isAdmin ? "all" : "published",
      },
    ],
    queryFn: async ({ pageParam }) => {
      const { data, error } = await api.logs.get({
        query: {
          limit: 10,
          cursor: pageParam,
          category: category ?? undefined,
          published: isAdmin ? "all" : "published",
          sort: currentSort,
        },
      });
      if (error) throw error;
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage?.nextCursor ?? undefined,
    staleTime: 0,
  });

  useEffect(() => {
    if (inView && hasNextPage) {
      void fetchNextPage();
    }
  }, [inView, fetchNextPage, hasNextPage]);

  const logs = data?.pages.flatMap((page) => page.items);

  return (
    <>
      <div>
        {isPending ? (
          <LoadSkeleton />
        ) : isError ? (
          <QueryStateCard
            variant="error"
            title="Could not load logs"
            description="Something went wrong while fetching log entries. Try again."
            actionLabel="Retry"
            onAction={() => void refetch()}
            isBusy={isFetching}
          />
        ) : logs?.length ? (
          <div className="divide-y divide-border border-y border-border">
            {logs.map((log) => (
              <LogItem key={log.id} log={log} />
            ))}
          </div>
        ) : hasCategoryFilter ? (
          <QueryStateCard
            variant="empty"
            title={`No logs in "${category}"`}
            description="No entries match the selected category filter."
            actionLabel="Show all categories"
            onAction={() => void setCategory("all")}
          />
        ) : (
          <QueryStateCard
            variant="empty"
            title="No logs published yet"
            description="Engineering notes and updates will appear here once published."
          />
        )}
      </div>

      <div ref={ref} className="min-h-8" aria-live="polite">
        {isFetchingNextPage && (
          <p className="text-center font-mono text-xs text-muted-foreground">
            Loading more logs...
          </p>
        )}
      </div>
    </>
  );
}

export default LogList;
