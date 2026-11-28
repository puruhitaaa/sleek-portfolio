import { format } from "date-fns";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import Image from "next/image";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Eye, EyeOff, MoreHorizontal, Pencil, Pin, Trash } from "lucide-react";
import { toast } from "sonner";
import ProjectFormDialog from "./ProjectFormDialog";
import { useSession } from "@/lib/auth-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/eden";
import { isSafeHttpUrl } from "@/lib/security";

interface ProjectItemProps {
  id: string;
  name: string;
  description: string;
  image: string;
  websiteLink?: string | null;
  githubLink?: string | null;
  youtubeLink?: string | null;
  isPinned?: boolean | null;
  isPublished?: boolean | null;
  createdAt: Date | string;
  updatedAt?: Date | string | null;
}

export function ProjectItem(project: ProjectItemProps) {
  const {
    name,
    description,
    image,
    websiteLink,
    githubLink,
    youtubeLink,
    createdAt,
    isPinned,
    isPublished,
  } = project;
  const queryClient = useQueryClient();

  const { data: authData } = useSession();
  const isAdmin = Boolean(authData?.session && authData?.user?.role === "admin");

  const deleteMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.projects({ id: input.id }).delete();
      if (error) {
        throw new Error(
          typeof error.value === "object" && error.value && "message" in error.value
            ? String(error.value.message)
            : "Failed to delete project",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Deleting project...");
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success("Project deleted successfully");

      queryClient.invalidateQueries({ queryKey: ["projects", "list"] });
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error("Failed to delete project");
    },
  });

  const togglePinMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.projects({ id: input.id }).pin.patch();
      if (error) {
        throw new Error(
          typeof error.value === "object" && error.value && "message" in error.value
            ? String(error.value.message)
            : "Failed to toggle pin",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading(
        `${isPinned ? "Unpinning" : "Pinning"} project...`,
      );
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success(`Project ${isPinned ? "unpinned" : "pinned"} successfully`);

      queryClient.invalidateQueries({ queryKey: ["projects", "list"] });
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error(`Failed to ${isPinned ? "unpin" : "pin"} project`);
    },
  });

  const handleDeleteProject = async () => {
    await deleteMutation.mutateAsync({ id: project.id });
  };

  const handleTogglePin = async () => {
    await togglePinMutation.mutateAsync({ id: project.id });
  };

  const togglePublishMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api
        .projects({ id: input.id })
        .publish.patch();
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
        `${isPublished ? "Unpublishing" : "Publishing"} project...`,
      );
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success(
        `Project ${isPublished ? "unpublished" : "published"} successfully`,
      );

      queryClient.invalidateQueries({ queryKey: ["projects", "list"] });
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error(
        `Failed to ${isPublished ? "unpublish" : "publish"} project`,
      );
    },
  });

  const handleTogglePublish = async () => {
    await togglePublishMutation.mutateAsync({ id: project.id });
  };

  return (
    <Card className="group rounded-lg border-stone-800/90 bg-stone-900/80">
      <CardHeader className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="font-medium text-zinc-100 dark:text-foreground">
              {name}
            </h3>
            {isPinned && (
              <Pin className="h-4 w-4 fill-yellow-500 text-yellow-500" />
            )}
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
                    <MoreHorizontal className="h-4 w-4 text-zinc-100 dark:text-foreground" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-40 border-stone-800 bg-stone-900">
                  <div className="flex flex-col space-y-3">
                    <Button
                      variant="ghost"
                      className={cn(
                        "grid w-full grid-cols-3 text-foreground text-zinc-400 hover:text-zinc-100",
                        isPinned
                          ? "bg-yellow-700 hover:bg-yellow-500"
                          : "bg-blue-700 hover:bg-blue-500",
                      )}
                      onClick={handleTogglePin}
                    >
                      <Pin
                        className={cn(
                          "h-4 w-4 text-zinc-100 dark:text-foreground",
                          isPinned && "fill-current",
                        )}
                      />
                      <span className="col-span-2 text-zinc-100 dark:text-foreground">
                        {isPinned ? "Unpin" : "Pin"}
                      </span>
                    </Button>
                    <Button
                      variant="ghost"
                      className={cn(
                        "grid w-full grid-cols-3 text-foreground text-zinc-400 hover:text-zinc-100",
                        isPublished
                          ? "bg-stone-700 hover:bg-stone-600"
                          : "bg-green-700 hover:bg-green-500",
                      )}
                      onClick={handleTogglePublish}
                    >
                      {isPublished ? (
                        <EyeOff className="h-4 w-4 text-zinc-100 dark:text-foreground" />
                      ) : (
                        <Eye className="h-4 w-4 text-zinc-100 dark:text-foreground" />
                      )}
                      <span className="col-span-2 text-zinc-100 dark:text-foreground">
                        {isPublished ? "Unpublish" : "Publish"}
                      </span>
                    </Button>
                    <ProjectFormDialog
                      mode="edit"
                      project={project}
                      trigger={
                        <Button className="grid w-full grid-cols-3 bg-yellow-700 text-foreground text-zinc-400 hover:bg-yellow-500 hover:text-zinc-100">
                          <Pencil className="h-4 w-4 text-zinc-100 dark:text-foreground" />
                          <span className="col-span-2 text-zinc-100 dark:text-foreground">
                            Update
                          </span>
                        </Button>
                      }
                    />
                    <Button
                      variant="ghost"
                      className="grid w-full grid-cols-3 bg-red-700 text-foreground text-zinc-400 hover:bg-red-500 hover:text-zinc-100"
                      onClick={handleDeleteProject}
                    >
                      <Trash className="h-4 w-4 text-zinc-100 dark:text-foreground" />
                      <span className="col-span-2 text-zinc-100 dark:text-foreground">
                        Delete
                      </span>
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
            ) : null}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <Image
          src={image}
          alt={name}
          width={800}
          height={400}
          className="max-h-[20rem] w-full rounded-lg object-cover grayscale transition-all duration-300 group-hover:grayscale-0"
        />
        <p className="truncate text-zinc-300 dark:text-zinc-400">
          {description}
        </p>
        <div className="flex gap-4">
          {websiteLink && isSafeHttpUrl(websiteLink) ? (
            <a
              href={websiteLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-zinc-400 dark:text-zinc-600"
            >
              Website
            </a>
          ) : null}
          {githubLink && isSafeHttpUrl(githubLink) ? (
            <a
              href={githubLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-zinc-400 dark:text-zinc-600"
            >
              GitHub
            </a>
          ) : null}
          {youtubeLink && isSafeHttpUrl(youtubeLink) ? (
            <a
              href={youtubeLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-zinc-400 dark:text-zinc-600"
            >
              YouTube
            </a>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
