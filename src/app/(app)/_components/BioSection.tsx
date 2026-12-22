"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MinimalTiptapEditor } from "@/components/minimal-tiptap";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { QueryStateCard } from "@/components/shared/QueryStateCard";
import { useSession } from "@/lib/auth-client";
import { api } from "@/lib/api";
import { sanitizeBioHtml } from "@/lib/security";
import { siteConfig } from "@/site";
import { toast } from "sonner";
import { Eye, Edit3, Save, X, Loader2 } from "lucide-react";

type BioData = {
  id: string;
  name?: string;
  role?: string;
  avatar?: string;
  greeting: string;
  content: string;
  createdAt: Date | string;
  updatedAt: Date | string;
};

interface BioSectionProps {
  initialData?: BioData;
}

const DEFAULT_BIO_CONTENT = siteConfig.bio.paragraphs
  .map((p) => `<p>${p}</p>`)
  .join("");

export default function BioSection({ initialData }: BioSectionProps) {
  const { data: authData } = useSession();
  const queryClient = useQueryClient();

  const isAdmin = Boolean(
    authData?.session && authData?.user?.role === "admin",
  );

  const {
    data: bioData,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["bio"],
    queryFn: async () => {
      const { data, error } = await api.bio.get();
      if (error) {
        throw new Error("Failed to fetch bio");
      }
      return data;
    },
    initialData,
    retry: 1,
  });

  const [mode, setMode] = useState<"render" | "wysiwyg">("render");
  const [greetingDraft, setGreetingDraft] = useState(
    bioData?.greeting ?? siteConfig.bio.greeting,
  );
  const [contentDraft, setContentDraft] = useState(
    bioData?.content ?? DEFAULT_BIO_CONTENT,
  );

  useEffect(() => {
    if (bioData) {
      setGreetingDraft(bioData.greeting);
      setContentDraft(bioData.content);
    }
  }, [bioData]);

  const updateMutation = useMutation({
    mutationFn: async (values: { greeting: string; content: string }) => {
      const { data, error } = await api.bio.put(values);
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to update bio",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Saving bio changes...");
      return { toastLoading };
    },
    onSuccess: (data, _, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success("Bio updated successfully");
      queryClient.setQueryData(["bio"], data);
      queryClient.invalidateQueries({ queryKey: ["bio"] });
      setMode("render");
    },
    onError: (error: Error, _, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error(error.message || "Failed to update bio");
    },
  });

  const handleSave = async () => {
    if (!greetingDraft.trim()) {
      toast.error("Greeting cannot be empty");
      return;
    }
    if (!contentDraft.trim()) {
      toast.error("Bio content cannot be empty");
      return;
    }

    await updateMutation.mutateAsync({
      greeting: greetingDraft,
      content: contentDraft,
    });
  };

  const handleCancel = () => {
    if (bioData) {
      setGreetingDraft(bioData.greeting);
      setContentDraft(bioData.content);
    }
    setMode("render");
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {mode === "render" ? (
          <h1 className="text-2xl font-medium tracking-tight text-foreground">
            {bioData?.greeting ?? siteConfig.bio.greeting}
          </h1>
        ) : (
          <h1 className="font-mono text-xs font-medium text-muted-foreground">
            Editing bio
          </h1>
        )}

        {isAdmin && (
          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={(value) => {
              if (value === "render" || value === "wysiwyg") {
                setMode(value);
              }
            }}
            className="rounded-lg border border-border bg-card p-0.5 text-xs"
          >
            <ToggleGroupItem
              value="render"
              aria-label="Preview bio"
              size="sm"
              className="flex min-h-9 items-center gap-1.5 px-2.5 text-xs text-muted-foreground data-[state=on]:bg-background data-[state=on]:text-foreground sm:min-h-8"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Preview</span>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="wysiwyg"
              aria-label="Edit bio"
              size="sm"
              className="flex min-h-9 items-center gap-1.5 px-2.5 text-xs text-muted-foreground data-[state=on]:bg-background data-[state=on]:text-foreground sm:min-h-8"
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit</span>
            </ToggleGroupItem>
          </ToggleGroup>
        )}
      </div>

      {mode === "render" ? (
        <div className="space-y-4">
          {isLoading && !bioData ? (
            <div className="space-y-3" aria-label="Loading bio">
              <div className="h-4 w-full animate-pulse rounded bg-muted" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
              <div className="h-4 w-4/6 animate-pulse rounded bg-muted" />
            </div>
          ) : isError && !bioData ? (
            <QueryStateCard
              variant="error"
              title="Could not load bio"
              description="Showing the default bio failed because the server did not respond."
              actionLabel="Retry"
              onAction={() => void refetch()}
              isBusy={isFetching}
            />
          ) : (
            <div
              className="article-prose text-left"
              dangerouslySetInnerHTML={{
                __html: sanitizeBioHtml(
                  bioData?.content || DEFAULT_BIO_CONTENT,
                ),
              }}
            />
          )}
        </div>
      ) : (
        <div className="space-y-4 rounded-lg border border-border bg-card p-4">
          <div className="space-y-1.5">
            <label
              htmlFor="bio-greeting"
              className="block text-xs font-medium text-muted-foreground"
            >
              Greeting Title
            </label>
            <Input
              id="bio-greeting"
              value={greetingDraft}
              onChange={(e) => setGreetingDraft(e.target.value)}
              className="bg-background"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="bio-editor"
              className="block text-xs font-medium text-muted-foreground"
            >
              Bio Text
            </label>
            <div id="bio-editor">
              <MinimalTiptapEditor
                value={contentDraft}
                onChange={(value) =>
                  setContentDraft(
                    typeof value === "string" ? value : String(value),
                  )
                }
                editable={true}
                className="min-h-[260px] rounded-lg border-input bg-background"
                editorContentClassName="p-3 text-left text-foreground"
                immediatelyRender={false}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCancel}
              disabled={updateMutation.isPending}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cancel</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? (
                <>
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save Changes</span>
                </>
              )}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
