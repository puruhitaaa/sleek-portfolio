import { format } from "date-fns";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import LogFormDialog from "./LogFormDialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Eye, EyeOff, MoreHorizontal, Pencil, Trash } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/lib/auth-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
  const isAdmin = Boolean(authData?.session && authData?.user?.role === "admin");

  const deleteMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.logs({ id: input.id }).delete();
      if (error) {
        throw new Error(
          typeof error.value === "object" && error.value && "message" in error.value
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

  const handleDelete = async () => {
    await deleteMutation.mutateAsync({ id: log.id });
  };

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

  const handleTogglePublish = async () => {
    await togglePublishMutation.mutateAsync({ id: log.id });
  };

  return (
    <Card className="rounded-lg border-stone-800/90 bg-stone-900/80">
      <CardHeader className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm text-zinc-400 dark:text-zinc-600">
              {log.category}
            </span>
            {isAdmin && !isPublished && (
              <span className="rounded bg-stone-800 px-1.5 py-0.5 text-xs text-zinc-400">
                Unpublished
              </span>
            )}
          </div>
          <div
            className={cn({
              "flex items-center gap-3": isAdmin,
            })}
          >
            <time className="text-sm text-zinc-400 dark:text-zinc-500">
              {format(createdAt, "MMM d, yyyy")}
            </time>
            {isAdmin ? (
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <MoreHorizontal className="dark:text-foreground h-4 w-4 text-zinc-100" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-40 border-stone-800 bg-stone-900">
                  <div className="flex flex-col space-y-3">
                    <Button
                      variant="ghost"
                      className={cn(
                        "text-foreground grid w-full grid-cols-3 text-zinc-400 hover:text-zinc-100",
                        isPublished
                          ? "bg-stone-700 hover:bg-stone-600"
                          : "bg-green-700 hover:bg-green-500",
                      )}
                      onClick={handleTogglePublish}
                    >
                      {isPublished ? (
                        <EyeOff className="dark:text-foreground h-4 w-4 text-zinc-100" />
                      ) : (
                        <Eye className="dark:text-foreground h-4 w-4 text-zinc-100" />
                      )}
                      <span className="dark:text-foreground col-span-2 text-zinc-100">
                        {isPublished ? "Unpublish" : "Publish"}
                      </span>
                    </Button>
                    <LogFormDialog
                      mode="edit"
                      log={log}
                      trigger={
                        <Button className="text-foreground grid w-full grid-cols-3 bg-yellow-700 text-zinc-400 hover:bg-yellow-500 hover:text-zinc-100">
                          <Pencil className="dark:text-foreground h-4 w-4 text-zinc-100" />
                          <span className="dark:text-foreground col-span-2 text-zinc-100">
                            Update
                          </span>
                        </Button>
                      }
                    />
                    <Button
                      variant="ghost"
                      className="text-foreground grid w-full grid-cols-3 bg-red-700 text-zinc-400 hover:bg-red-500 hover:text-zinc-100"
                      onClick={handleDelete}
                    >
                      <Trash className="dark:text-foreground h-4 w-4 text-zinc-100" />
                      <span className="dark:text-foreground col-span-2 text-zinc-100">
                        Delete
                      </span>
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
            ) : null}
          </div>
        </div>
        <h3 className="dark:text-foreground font-medium text-zinc-100">
          {title}
        </h3>
      </CardHeader>
      <CardContent>
        <p className="text-zinc-300 dark:text-zinc-400">{content}</p>
      </CardContent>
    </Card>
  );
}
