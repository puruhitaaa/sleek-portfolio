"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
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
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/eden";

const formSchema = z.object({
  id: z.string().optional(),
  content: z.string().min(1, "Content is required"),
});

type FormData = z.infer<typeof formSchema>;

interface CommentFormDialogProps {
  mode?: "create" | "edit";
  comment?: {
    id: string;
    content: string;
  };
  trigger?: React.ReactNode;
}

export default function CommentFormDialog({
  mode = "create",
  comment,
  trigger,
}: CommentFormDialogProps) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      content: comment?.content ?? "",
    },
  });

  useEffect(() => {
    if (open) {
      form.reset({ content: comment?.content ?? "" });
    }
  }, [open, comment?.content, form]);

  const createMutation = useMutation({
    mutationFn: async (input: { content: string }) => {
      const { data, error } = await api.guestbook.post(input);
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to create comment",
        );
      }
      return data;
    },
    onMutate: () => {
      const loadingToast = toast.loading("Checking for profanity...");
      return { loadingToast };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.loadingToast);
      toast.success("Comment added successfully");
      queryClient.invalidateQueries({ queryKey: ["guestbook", "list"] });
      form.reset();
      setOpen(false);
    },
    onError: (error: Error, _, context) => {
      toast.dismiss(context?.loadingToast);
      toast.error(error.message);
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (input: { id: string; content: string }) => {
      const { data, error } = await api.guestbook({ id: input.id }).put({
        content: input.content,
      });
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to update comment",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Updating comment...");
      return { toastLoading };
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success("Comment updated successfully");
      queryClient.invalidateQueries({ queryKey: ["guestbook", "list"] });
      form.reset();
      setOpen(false);
    },
    onError: (error: Error, _, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error(error.message);
    },
  });

  const isSubmitting =
    createMutation.isPending ||
    updateMutation.isPending ||
    form.formState.isSubmitting;

  async function onSubmit(values: FormData) {
    if (mode === "create") {
      await createMutation.mutateAsync({ content: values.content });
    } else {
      await updateMutation.mutateAsync({
        id: comment?.id ?? "",
        content: values.content,
      });
    }
  }

  const defaultTrigger = (
    <Button
      type="button"
      size="icon"
      variant="outline"
      aria-label="Add guestbook comment"
      title="Add guestbook comment"
    >
      <Plus className="h-4 w-4" aria-hidden="true" />
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? defaultTrigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Add Comment" : "Edit Comment"}
          </DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="content"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Message</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Write your note..."
                      className="max-h-72 min-h-32"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting
                ? mode === "create"
                  ? "Posting..."
                  : "Saving..."
                : mode === "create"
                  ? "Post Comment"
                  : "Save Changes"}
            </Button>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
