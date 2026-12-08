"use client";

import { useEffect } from "react";
import { useInView } from "react-intersection-observer";
import { useInfiniteQuery } from "@tanstack/react-query";
import { signIn, useSession } from "@/lib/auth-client";
import { api } from "@/lib/eden";
import { QueryStateCard } from "@/components/shared/QueryStateCard";
import { CommentItem } from "./CommentItem";
import { LoadSkeleton } from "./LoadSkeleton";

export default function CommentList() {
  const { ref, inView } = useInView();
  const { data: authData, isPending: loadingAuth } = useSession();

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isPending: loadingData,
    isError,
    isFetching,
    refetch,
  } = useInfiniteQuery({
    queryKey: ["guestbook", "list", { limit: 10 }],
    queryFn: async ({ pageParam }) => {
      const { data, error } = await api.guestbook.get({
        query: {
          limit: 10,
          cursor: pageParam,
        },
      });
      if (error) throw error;
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage?.nextCursor ?? undefined,
  });

  const handleSignIn = async () => {
    await signIn.social({ provider: "google", callbackURL: "/guestbook" });
  };

  useEffect(() => {
    if (inView && hasNextPage) {
      void fetchNextPage();
    }
  }, [inView, fetchNextPage, hasNextPage]);

  const comments = data?.pages.flatMap((page) => page.items);

  return (
    <div className="flex flex-col gap-5">
      {!loadingAuth && !authData?.session ? (
        <div className="flex flex-col items-start justify-between gap-2 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center">
          <p className="text-sm text-muted-foreground">
            Sign in with Google to leave a note in the guestbook.
          </p>
          <button
            type="button"
            onClick={handleSignIn}
            className="inline-flex min-h-11 items-center text-sm font-medium text-brand underline underline-offset-4 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
          >
            Sign in
          </button>
        </div>
      ) : null}

      <div>
        {loadingData ? (
          <LoadSkeleton />
        ) : isError ? (
          <QueryStateCard
            variant="error"
            title="Could not load guestbook notes"
            description="Something went wrong while fetching messages. Try again."
            actionLabel="Retry"
            onAction={() => void refetch()}
            isBusy={isFetching}
          />
        ) : comments?.length ? (
          <div className="divide-y divide-border border-y border-border">
            {comments.map((comment) => (
              <CommentItem key={comment.id} {...comment} />
            ))}
          </div>
        ) : (
          <QueryStateCard
            variant="empty"
            title="No guestbook notes yet"
            description={
              authData?.session
                ? "Be the first to leave a message using the add button above."
                : "Sign in to leave the first note in the guestbook."
            }
            actionLabel={!authData?.session ? "Sign in" : undefined}
            onAction={!authData?.session ? () => void handleSignIn() : undefined}
          />
        )}
      </div>

      <div ref={ref} className="min-h-8" aria-live="polite">
        {isFetchingNextPage && (
          <p className="text-center font-mono text-xs text-muted-foreground">
            Loading more notes...
          </p>
        )}
      </div>
    </div>
  );
}
