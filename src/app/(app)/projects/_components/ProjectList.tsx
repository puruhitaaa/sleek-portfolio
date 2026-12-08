"use client";

import { useEffect } from "react";
import { useInView } from "react-intersection-observer";
import { useQueryState } from "nuqs";
import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/lib/eden";
import { QueryStateCard } from "@/components/shared/QueryStateCard";
import { ProjectItem } from "./ProjectItem";
import { LoadSkeleton } from "./LoadSkeleton";

export default function ProjectList() {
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
    queryKey: ["projects", "list", { sort: currentSort }],
    queryFn: async ({ pageParam }) => {
      const { data, error } = await api.projects.get({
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

  const projects = data?.pages.flatMap((page) => page.items);

  return (
    <>
      <div className="space-y-6">
        {isPending ? (
          <LoadSkeleton />
        ) : isError ? (
          <QueryStateCard
            variant="error"
            title="Could not load projects"
            description="Something went wrong while fetching projects. Try again."
            actionLabel="Retry"
            onAction={() => void refetch()}
            isBusy={isFetching}
          />
        ) : projects?.length ? (
          projects.map((project, index) => (
            <ProjectItem
              key={project.id}
              {...project}
              priority={index === 0}
            />
          ))
        ) : (
          <QueryStateCard
            variant="empty"
            title="No projects published yet"
            description="Shipped projects and case studies will appear here once published."
          />
        )}
      </div>

      <div ref={ref} className="min-h-8" aria-live="polite">
        {isFetchingNextPage && (
          <p className="text-center font-mono text-xs text-muted-foreground">
            Loading more projects...
          </p>
        )}
      </div>
    </>
  );
}
