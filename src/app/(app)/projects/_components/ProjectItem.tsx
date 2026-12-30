"use client";

import { useState } from "react";
import { format } from "date-fns";
import { PortfolioImage } from "@/components/shared/PortfolioImage";
import { Eye, EyeOff, MoreHorizontal, Pencil, Pin } from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteButton } from "@/components/shared/ConfirmDeleteButton";
import { cn } from "@/lib/utils";
import ProjectFormDialog from "./ProjectFormDialog";
import { useSession } from "@/lib/auth-client";
import { api } from "@/lib/api";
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
  priority?: boolean;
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
    priority = false,
  } = project;
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);

  const { data: authData } = useSession();
  const isAdmin = Boolean(
    authData?.session && authData?.user?.role === "admin",
  );

  const deleteMutation = useMutation({
    mutationFn: async (input: { id: string }) => {
      const { data, error } = await api.projects({ id: input.id }).delete();
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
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

  const isLongDescription = description.length > 220;

  return (
    <Card className="group overflow-hidden rounded-lg border-border bg-card text-card-foreground shadow-none">
      <div className="relative aspect-[2/1] w-full overflow-hidden border-b border-border bg-muted">
        <PortfolioImage
          src={image}
          alt={name}
          fill
          sizes="(max-width: 768px) 100vw, 720px"
          priority={priority}
          className="object-cover transition-all duration-300 [@media(hover:hover)]:grayscale [@media(hover:hover)]:group-hover:grayscale-0"
        />
      </div>

      <CardHeader className="space-y-1.5 p-5 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-medium tracking-tight text-foreground">
              {name}
            </h2>
            {isPinned && (
              <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-brand">
                <Pin className="h-3 w-3" aria-hidden="true" />
                <span>Pinned</span>
              </span>
            )}
            {isAdmin && !isPublished && (
              <span className="rounded border border-border bg-background px-2 py-0.5 font-mono text-xs text-muted-foreground">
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
                    aria-label={`Project actions for ${name}`}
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
                      onClick={() =>
                        void togglePinMutation.mutateAsync({ id: project.id })
                      }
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
                        void togglePublishMutation.mutateAsync({
                          id: project.id,
                        })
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
                    <ProjectFormDialog
                      mode="edit"
                      project={project}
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
                      itemLabel="project"
                      isPending={deleteMutation.isPending}
                      onConfirm={async () => {
                        await deleteMutation.mutateAsync({ id: project.id });
                      }}
                    />
                  </div>
                </PopoverContent>
              </Popover>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 p-5 pt-0">
        <div className="space-y-1.5">
          <p
            className={cn(
              "whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground",
              isLongDescription && !expanded && "line-clamp-3",
            )}
          >
            {description}
          </p>
          {isLongDescription && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="inline-flex min-h-9 items-center font-mono text-xs font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {expanded ? "Show less" : "Read full description"}
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-4 pt-1">
          {websiteLink && isSafeHttpUrl(websiteLink) ? (
            <a
              href={websiteLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:text-brand hover:decoration-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
            >
              Website
            </a>
          ) : null}
          {githubLink && isSafeHttpUrl(githubLink) ? (
            <a
              href={githubLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:text-brand hover:decoration-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
            >
              GitHub
            </a>
          ) : null}
          {youtubeLink && isSafeHttpUrl(youtubeLink) ? (
            <a
              href={youtubeLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:text-brand hover:decoration-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
            >
              YouTube
            </a>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
