"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Pencil } from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import CustomImageUpload from "./CustomImageUploader";
import { api } from "@/lib/eden";
import { isSafeHttpUrl } from "@/lib/security";

const safeHttpUrlSchema = z
  .string()
  .url("Must be a valid URL")
  .refine(isSafeHttpUrl, "URL must use http or https protocol");

const formSchema = z.object({
  name: z.string().min(1, "Name is required").max(150),
  description: z.string().min(1, "Description is required").max(2000),
  image: safeHttpUrlSchema,
  websiteLink: safeHttpUrlSchema.nullish(),
  githubLink: safeHttpUrlSchema.nullish(),
  youtubeLink: safeHttpUrlSchema.nullish(),
});

type FormData = z.infer<typeof formSchema>;

interface ProjectItemData {
  id: string;
  name: string;
  description: string;
  image: string;
  websiteLink?: string | null;
  githubLink?: string | null;
  youtubeLink?: string | null;
  isPinned?: boolean | null;
  isPublished?: boolean | null;
  createdAt?: Date | string;
  updatedAt?: Date | string | null;
}

interface ProjectFormDialogProps {
  mode: "create" | "edit";
  project?: ProjectItemData;
  trigger?: React.ReactNode;
}

export default function ProjectFormDialog({
  mode,
  project,
  trigger,
}: ProjectFormDialogProps) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: project?.name ?? "",
      description: project?.description ?? "",
      image: project?.image ?? "",
      websiteLink: project?.websiteLink,
      githubLink: project?.githubLink,
      youtubeLink: project?.youtubeLink,
    },
  });

  useEffect(() => {
    if (open) {
      form.reset({
        name: project?.name ?? "",
        description: project?.description ?? "",
        image: project?.image ?? "",
        websiteLink: project?.websiteLink,
        githubLink: project?.githubLink,
        youtubeLink: project?.youtubeLink,
      });
    }
  }, [
    open,
    project?.name,
    project?.description,
    project?.image,
    project?.websiteLink,
    project?.githubLink,
    project?.youtubeLink,
    form,
  ]);

  const createMutation = useMutation({
    mutationFn: async (values: FormData) => {
      const { data, error } = await api.projects.post({
        name: values.name,
        description: values.description,
        image: values.image,
        websiteLink: values.websiteLink ?? null,
        githubLink: values.githubLink ?? null,
        youtubeLink: values.youtubeLink ?? null,
      });
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to create project",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Creating project...", {
        duration: 1500,
      });
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context.toastLoading);
      toast.success("Project created successfully", {
        duration: 1500,
      });
      queryClient.invalidateQueries({ queryKey: ["projects", "list"] });
      form.reset();
      setOpen(false);
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error("Failed to create project", {
        duration: 1500,
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (values: FormData & { id: string }) => {
      const { id, ...rest } = values;
      const { data, error } = await api.projects({ id }).put({
        name: rest.name,
        description: rest.description,
        image: rest.image,
        imageUrl: rest.image,
        websiteLink: rest.websiteLink ?? null,
        githubLink: rest.githubLink ?? null,
        youtubeLink: rest.youtubeLink ?? null,
      });
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to update project",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Updating project...", {
        duration: 1500,
      });
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context.toastLoading);
      toast.success("Project updated successfully", {
        duration: 1500,
      });
      queryClient.invalidateQueries({ queryKey: ["projects", "list"] });
      form.reset();
      setOpen(false);
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error("Failed to update project", {
        duration: 1500,
      });
    },
  });

  const isSubmitting =
    createMutation.isPending ||
    updateMutation.isPending ||
    form.formState.isSubmitting;

  async function onSubmit(values: FormData) {
    if (mode === "create") {
      await createMutation.mutateAsync(values);
    } else if (project?.id) {
      await updateMutation.mutateAsync({
        id: project.id,
        ...values,
      });
    }
  }

  const defaultTrigger =
    mode === "create" ? (
      <Button
        type="button"
        size="icon"
        variant="outline"
        aria-label="Create new project"
        title="Create new project"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </Button>
    ) : (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Edit project"
        title="Edit project"
      >
        <Pencil className="h-4 w-4" aria-hidden="true" />
      </Button>
    );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? defaultTrigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Create New Project" : "Edit Project"}
          </DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="Enter project name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Write project description..."
                      className="max-h-72 min-h-32"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="image"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Project Image</FormLabel>
                  <FormControl>
                    <CustomImageUpload
                      image={field.value}
                      onUpload={(url) => field.onChange(url)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="websiteLink"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Website Link (Optional)</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="https://example.com"
                      {...field}
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value || undefined)
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="githubLink"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>GitHub Link (Optional)</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="https://github.com/..."
                      {...field}
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value || undefined)
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="youtubeLink"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>YouTube Link (Optional)</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="https://youtube.com/..."
                      {...field}
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(e.target.value || undefined)
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button disabled={isSubmitting} type="submit" className="w-full">
              {isSubmitting
                ? mode === "create"
                  ? "Creating..."
                  : "Saving..."
                : mode === "create"
                  ? "Create Project"
                  : "Save Changes"}
            </Button>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
