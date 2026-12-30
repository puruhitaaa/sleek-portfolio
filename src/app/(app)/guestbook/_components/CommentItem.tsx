"use client";

import { format } from "date-fns";
import { PortfolioImage } from "@/components/shared/PortfolioImage";
import { MoreHorizontal, Pencil } from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ConfirmDeleteButton } from "@/components/shared/ConfirmDeleteButton";
import CommentFormDialog from "./CommentFormDialog";
import { api } from "@/lib/api";
import { useSession } from "@/lib/auth-client";

interface CommentItemProps {
  id: string;
  content: string;
  createdAt: Date | string;
  user: {
    id: string;
    name: string | null;
    image: string | null;
  } | null;
}

export function CommentItem({
  id,
  content,
  createdAt,
  user,
}: CommentItemProps) {
  const { data: authData } = useSession();
  const queryClient = useQueryClient();

  const deleteMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.guestbook({ id: input.id }).delete();
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to delete comment",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Deleting comment...");
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success("Comment deleted successfully");
      queryClient.invalidateQueries({ queryKey: ["guestbook", "list"] });
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error("Failed to delete comment");
    },
  });

  const isOwner = authData?.session?.userId === user?.id;
  const isAdmin = authData?.user?.role === "admin";
  const canModify = isOwner || isAdmin;
  const displayName = user?.name ?? "Anonymous";
  const initial = displayName.trim().charAt(0).toUpperCase() || "?";

  return (
    <article className="py-5">
      <div className="mb-2.5 flex items-center gap-3">
        {user?.image ? (
            <PortfolioImage
            src={user.image}
            alt={displayName}
            width={32}
            height={32}
            sizes="32px"
            className="h-8 w-8 shrink-0 rounded-full border border-border object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted font-mono text-xs font-medium text-muted-foreground"
          >
            {initial}
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
          <span className="truncate text-sm font-medium text-foreground">
            {displayName}
          </span>

          <div className="flex items-center gap-2">
            <time className="font-mono text-xs tabular-nums text-muted-foreground">
              {format(new Date(createdAt), "MMM d, yyyy")}
            </time>

            {canModify ? (
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Comment actions"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-48 p-2">
                  <div className="flex flex-col gap-1">
                    {isOwner && (
                      <CommentFormDialog
                        mode="edit"
                        comment={{ id, content }}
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
                    )}
                    <ConfirmDeleteButton
                      itemLabel="comment"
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
        </div>
      </div>

      <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words pl-11 text-sm leading-relaxed text-muted-foreground">
        {content}
      </p>
    </article>
  );
}
