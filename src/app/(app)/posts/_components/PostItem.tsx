"use client";

import { format } from "date-fns";
import Link from "next/link";
import { Eye, EyeOff, MoreHorizontal, Pencil, Pin } from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ConfirmDeleteButton } from "@/components/shared/ConfirmDeleteButton";
import { cn } from "@/lib/utils";
import PostFormDialog from "./PostFormDialog";
import { api } from "@/lib/eden";
import { useSession } from "@/lib/auth-client";

interface PostItemProps {
  id: string;
  title: string;
  content: string;
  isPinned?: boolean | null;
  isPublished?: boolean | null;
  createdAt: Date | string;
  updatedAt?: Date | string | null;
}

export function PostItem(post: PostItemProps) {
  const { id, title, createdAt, isPinned, isPublished } = post;
  const queryClient = useQueryClient();

  const { data: authData } = useSession();
  const isAdmin = Boolean(
    authData?.session && authData?.user?.role === "admin",
  );

  const deleteMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.posts({ id: input.id }).delete();
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to delete post",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Deleting post...");
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success("Post deleted successfully");
      queryClient.invalidateQueries({ queryKey: ["posts", "list"] });
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error("Failed to delete post");
    },
  });

  const togglePinMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.posts({ id: input.id }).pin.patch();
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to toggle pin",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading(
        `${isPinned ? "Unpinning" : "Pinning"} post...`,
      );
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success(`Post ${isPinned ? "unpinned" : "pinned"} successfully`);
      queryClient.invalidateQueries({ queryKey: ["posts", "list"] });
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error(`Failed to ${isPinned ? "unpin" : "pin"} post`);
    },
  });

  const togglePublishMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.posts({ id: input.id }).publish.patch();
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to toggle publish status",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading(
        `${isPublished ? "Unpublishing" : "Publishing"} post...`,
      );
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success(
        `Post ${isPublished ? "unpublished" : "published"} successfully`,
      );
      queryClient.invalidateQueries({ queryKey: ["posts", "list"] });
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error(`Failed to ${isPublished ? "unpublish" : "publish"} post`);
    },
  });

  return (
    <article className="flex flex-col gap-2 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h2 className="text-base font-medium tracking-tight text-foreground">
            <Link
              href={`/posts/${id}`}
              className="inline-flex min-h-11 items-center underline-offset-4 transition-colors hover:text-brand hover:underline hover:decoration-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-0"
            >
              {title}
            </Link>
          </h2>

          {isPinned && (
            <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-brand">
              <Pin className="h-3 w-3" aria-hidden="true" />
              <span>Pinned</span>
            </span>
          )}

          {isAdmin && !isPublished && (
            <span className="rounded border border-border bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground">
              Unpublished
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
        <time className="font-mono text-xs tabular-nums text-muted-foreground">
          {format(new Date(createdAt), "MMM d, yyyy")}
        </time>

        {isAdmin ? (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Post actions for ${title}`}
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-48 p-2">
              <div className="flex flex-col gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={togglePinMutation.isPending}
                  onClick={() => void togglePinMutation.mutateAsync({ id })}
                  className="w-full justify-start text-foreground"
                >
                  <Pin
                    className={cn(
                      "h-4 w-4",
                      isPinned && "fill-current text-brand",
                    )}
                    aria-hidden="true"
                  />
                  <span>{isPinned ? "Unpin" : "Pin"}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={togglePublishMutation.isPending}
                  onClick={() =>
                    void togglePublishMutation.mutateAsync({ id })
                  }
                  className="w-full justify-start text-foreground"
                >
                  {isPublished ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{isPublished ? "Unpublish" : "Publish"}</span>
                </Button>
                <PostFormDialog
                  mode="edit"
                  post={post}
                  trigger={
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full justify-start text-foreground"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                  }
                />
                <ConfirmDeleteButton
                  itemLabel="post"
                  isPending={deleteMutation.isPending}
                  onConfirm={async () => {
                    await deleteMutation.mutateAsync({ id });
                  }}
                />
              </div>
            </PopoverContent>
          </Popover>
        ) : null}
      </div>
    </article>
  );
}
