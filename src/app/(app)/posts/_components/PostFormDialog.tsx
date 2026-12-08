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
import { MinimalTiptapEditor } from "@/components/minimal-tiptap";
import { api } from "@/lib/eden";

const formSchema = z.object({
  title: z.string().min(1, "Title is required"),
  content: z.string().min(1, "Content is required"),
});

type FormData = z.infer<typeof formSchema>;

interface PostItemData {
  id: string;
  title: string;
  content: string;
  isPinned?: boolean | null;
  isPublished?: boolean | null;
  createdAt?: Date | string;
  updatedAt?: Date | string | null;
}

interface PostFormDialogProps {
  mode: "create" | "edit";
  post?: PostItemData;
  trigger?: React.ReactNode;
}

export default function PostFormDialog({
  mode,
  post,
  trigger,
}: PostFormDialogProps) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: post?.title ?? "",
      content: post?.content ?? "",
    },
  });

  useEffect(() => {
    if (open) {
      form.reset({
        title: post?.title ?? "",
        content: post?.content ?? "",
      });
    }
  }, [open, post?.title, post?.content, form]);

  const createMutation = useMutation({
    mutationFn: async (values: FormData) => {
      const { data, error } = await api.posts.post(values);
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to create post",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Creating post...");
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success("Post created successfully");
      queryClient.invalidateQueries({ queryKey: ["posts", "list"] });
      form.reset();
      setOpen(false);
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error("Failed to create post");
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (values: FormData & { id: string }) => {
      const { id, ...body } = values;
      const { data, error } = await api.posts({ id }).put(body);
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to update post",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Updating post...");
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success("Post updated successfully");
      queryClient.invalidateQueries({ queryKey: ["posts", "list"] });
      form.reset();
      setOpen(false);
    },
    onError: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error("Failed to update post");
    },
  });

  const isSubmitting =
    createMutation.isPending ||
    updateMutation.isPending ||
    form.formState.isSubmitting;

  async function onSubmit(values: FormData) {
    if (mode === "create") {
      await createMutation.mutateAsync(values);
    } else if (post?.id) {
      await updateMutation.mutateAsync({ ...values, id: post.id });
    }
  }

  const defaultTrigger =
    mode === "create" ? (
      <Button
        type="button"
        size="icon"
        variant="outline"
        aria-label="Create new post"
        title="Create new post"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </Button>
    ) : (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Edit post"
        title="Edit post"
      >
        <Pencil className="h-4 w-4" aria-hidden="true" />
      </Button>
    );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? defaultTrigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[725px]">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Create New Post" : "Edit Post"}
          </DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Title</FormLabel>
                  <FormControl>
                    <Input placeholder="Enter post title" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="content"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Content</FormLabel>
                  <FormControl>
                    <MinimalTiptapEditor
                      value={field.value}
                      onChange={field.onChange}
                      editable={true}
                      className="min-h-[300px] bg-background sm:max-w-[725px]"
                      editorContentClassName="p-3 text-foreground"
                      immediatelyRender={false}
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
                  ? "Create Post"
                  : "Save Changes"}
            </Button>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
