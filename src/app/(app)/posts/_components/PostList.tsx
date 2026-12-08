"use client";

import { useEffect } from "react";
import { useInView } from "react-intersection-observer";
import { useQueryState } from "nuqs";
import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/lib/eden";
import { QueryStateCard } from "@/components/shared/QueryStateCard";
import { PostItem } from "./PostItem";
import { LoadSkeleton } from "./LoadSkeleton";

export default function PostList() {
  const { ref, inView } = useInView();
  const [sort] = useQueryState("sort");

  const currentSort = (sort === "oldest" ? "oldest" : "newest") as
    | "newest"
    | "oldest";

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
    queryKey: ["posts", "list", { sort: currentSort }],
    queryFn: async ({ pageParam }) => {
      const { data, error } = await api.posts.get({
        query: {
          limit: 10,
          cursor: pageParam,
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

  const posts = data?.pages.flatMap((page) => page.items);

  return (
    <>
      <div>
        {isPending ? (
          <LoadSkeleton />
        ) : isError ? (
          <QueryStateCard
            variant="error"
            title="Could not load posts"
            description="Something went wrong while fetching articles. Try again."
            actionLabel="Retry"
            onAction={() => void refetch()}
            isBusy={isFetching}
          />
        ) : posts?.length ? (
          <div className="divide-y divide-border border-y border-border">
            {posts.map((post) => (
              <PostItem key={post.id} {...post} />
            ))}
          </div>
        ) : (
          <QueryStateCard
            variant="empty"
            title="No posts published yet"
            description="Long-form notes and technical write-ups will appear here once published."
          />
        )}
      </div>

      <div ref={ref} className="min-h-8" aria-live="polite">
        {isFetchingNextPage && (
          <p className="text-center font-mono text-xs text-muted-foreground">
            Loading more posts...
          </p>
        )}
      </div>
    </>
  );
}
