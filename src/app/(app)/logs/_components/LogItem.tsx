"use client";

import { format } from "date-fns";
import { Eye, EyeOff, MoreHorizontal, Pencil } from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteButton } from "@/components/shared/ConfirmDeleteButton";
import LogFormDialog from "./LogFormDialog";
import { useSession } from "@/lib/auth-client";
import { api } from "@/lib/eden";

interface LogItemData {
  id: string;
  title: string;
  content: string;
  category: string;
  isPublished?: boolean | null;
  createdAt: Date | string;
  updatedAt?: Date | string | null;
}

type LogItemProps = {
  log: LogItemData;
};

export function LogItem({ log }: LogItemProps) {
  const { title, content, createdAt, isPublished } = log;
  const queryClient = useQueryClient();

  const { data: authData } = useSession();
  const isAdmin = Boolean(
    authData?.session && authData?.user?.role === "admin",
  );

  const deleteMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.logs({ id: input.id }).delete();
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to delete log",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Deleting log...");
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success("Log deleted successfully");
      queryClient.invalidateQueries({ queryKey: ["logs", "list"] });
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error("Failed to delete log");
    },
  });

  const togglePublishMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.logs({ id: input.id }).publish.patch();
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
        `${isPublished ? "Unpublishing" : "Publishing"} log...`,
      );
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success(
        `Log ${isPublished ? "unpublished" : "published"} successfully`,
      );
      queryClient.invalidateQueries({ queryKey: ["logs", "list"] });
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error(`Failed to ${isPublished ? "unpublish" : "publish"} log`);
    },
  });

  return (
    <article className="space-y-2 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
            {log.category}
          </span>
          {isAdmin && !isPublished && (
            <span className="rounded border border-border bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground">
              Unpublished
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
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
                  aria-label="Log actions"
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
                    disabled={togglePublishMutation.isPending}
                    onClick={() =>
                      void togglePublishMutation.mutateAsync({ id: log.id })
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
                  <LogFormDialog
                    mode="edit"
                    log={log}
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
                    itemLabel="log"
                    isPending={deleteMutation.isPending}
                    onConfirm={async () => {
                      await deleteMutation.mutateAsync({ id: log.id });
                    }}
                  />
                </div>
              </PopoverContent>
            </Popover>
          ) : null}
        </div>
      </div>

      <h2 className="text-base font-medium tracking-tight text-foreground">
        {title}
      </h2>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
        {content}
      </p>
    </article>
  );
}
