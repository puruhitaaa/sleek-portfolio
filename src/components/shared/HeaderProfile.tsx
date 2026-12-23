"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/lib/auth-client";
import { api } from "@/lib/api";
import { isSafeAvatarUrl } from "@/lib/security";
import { siteConfig } from "@/site";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fileToBase64 } from "@/components/minimal-tiptap/utils";
import { toast } from "sonner";
import { Edit3, Camera, Save, X, Loader2 } from "lucide-react";

const DEFAULT_AVATAR = "/assets/images/home-pic.webp";

export default function HeaderProfile() {
  const { data: authData } = useSession();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isAdmin = Boolean(
    authData?.session && authData?.user?.role === "admin",
  );

  const { data: bioData } = useQuery({
    queryKey: ["bio"],
    queryFn: async () => {
      const { data, error } = await api.bio.get();
      if (error) throw new Error("Failed to fetch profile");
      return data;
    },
  });

  const [isEditing, setIsEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(bioData?.name ?? siteConfig.name);
  const [roleDraft, setRoleDraft] = useState(bioData?.role ?? siteConfig.role);
  const [avatarDraft, setAvatarDraft] = useState(
    bioData?.avatar ?? DEFAULT_AVATAR,
  );
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  useEffect(() => {
    if (bioData) {
      setNameDraft(bioData.name ?? siteConfig.name);
      setRoleDraft(bioData.role ?? siteConfig.role);
      setAvatarDraft(bioData.avatar ?? DEFAULT_AVATAR);
    }
  }, [bioData]);

  const updateProfileMutation = useMutation({
    mutationFn: async (values: {
      name: string;
      role: string;
      avatar: string;
    }) => {
      const { data, error } = await api.bio.put(values);
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to update profile",
        );
      }
      return data;
    },
    onMutate: () => {
      const toastLoading = toast.loading("Saving profile changes...");
      return { toastLoading };
    },
    onSuccess: (data, _, context) => {
      toast.dismiss(context?.toastLoading);
      toast.success("Profile updated successfully");
      queryClient.setQueryData(["bio"], data);
      queryClient.invalidateQueries({ queryKey: ["bio"] });
      setIsEditing(false);
    },
    onError: (error: Error, _, context) => {
      toast.dismiss(context?.toastLoading);
      toast.error(error.message || "Failed to update profile");
    },
  });

  const handleImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingImage(true);
      const loadingToast = toast.loading("Uploading avatar image...");

      const base64Image = await fileToBase64(file);
      const { data, error } = await api.cloudinary.upload.post({
        image: base64Image,
        folder: "profile",
      });

      toast.dismiss(loadingToast);

      if (error || !data) {
        throw new Error("Failed to upload avatar image");
      }

      setAvatarDraft(data.secure_url);
      toast.success("Avatar image uploaded");
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to upload avatar";
      toast.error(message);
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleSave = async () => {
    if (!nameDraft.trim()) {
      toast.error("Name cannot be empty");
      return;
    }
    if (!roleDraft.trim()) {
      toast.error("Role cannot be empty");
      return;
    }

    await updateProfileMutation.mutateAsync({
      name: nameDraft,
      role: roleDraft,
      avatar: avatarDraft,
    });
  };

  const handleCancel = () => {
    if (bioData) {
      setNameDraft(bioData.name ?? siteConfig.name);
      setRoleDraft(bioData.role ?? siteConfig.role);
      setAvatarDraft(bioData.avatar ?? DEFAULT_AVATAR);
    }
    setIsEditing(false);
  };

  const displayName = bioData?.name ?? siteConfig.name;
  const displayRole = bioData?.role ?? siteConfig.role;
  const displayAvatar =
    bioData?.avatar && isSafeAvatarUrl(bioData.avatar)
      ? bioData.avatar
      : DEFAULT_AVATAR;

  if (isEditing) {
    return (
      <div className="space-y-4 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs font-medium text-muted-foreground">
            Edit profile
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCancel}
              disabled={updateProfileMutation.isPending || isUploadingImage}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cancel</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              disabled={updateProfileMutation.isPending || isUploadingImage}
            >
              {updateProfileMutation.isPending ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {updateProfileMutation.isPending ? "Saving..." : "Save"}
              </span>
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => !isUploadingImage && fileInputRef.current?.click()}
              disabled={isUploadingImage}
              aria-label="Upload profile photo"
              className="group relative h-14 w-14 overflow-hidden rounded-full border border-input bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              <Image
                src={avatarDraft || DEFAULT_AVATAR}
                alt={nameDraft || "Profile avatar"}
                fill
                sizes="56px"
                className="object-cover"
                unoptimized={avatarDraft.startsWith("http")}
              />
              <span className="absolute inset-0 flex items-center justify-center bg-background/60 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                {isUploadingImage ? (
                  <Loader2
                    className="h-5 w-5 animate-spin text-foreground"
                    aria-hidden="true"
                  />
                ) : (
                  <Camera
                    className="h-5 w-5 text-foreground"
                    aria-hidden="true"
                  />
                )}
              </span>
            </button>
            <input
              type="file"
              accept="image/*"
              ref={fileInputRef}
              className="hidden"
              onChange={handleImageFileChange}
              disabled={isUploadingImage}
              aria-label="Profile photo file input"
            />
          </div>

          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="profile-name"
                className="block text-xs font-medium text-muted-foreground"
              >
                Name
              </label>
              <Input
                id="profile-name"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="bg-background"
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="profile-role"
                className="block text-xs font-medium text-muted-foreground"
              >
                Role / Title
              </label>
              <Input
                id="profile-role"
                value={roleDraft}
                onChange={(e) => setRoleDraft(e.target.value)}
                className="bg-background"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex flex-wrap items-center gap-3">
      <div className="flex min-w-0 items-center gap-2 sm:gap-4">
        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-border bg-muted sm:h-16 sm:w-16">
          <Image
            src={displayAvatar}
            alt={displayName}
            fill
            sizes="(min-width: 640px) 64px, 40px"
            priority
            className="rounded-full object-cover transition-all duration-300 [@media(hover:hover)]:grayscale [@media(hover:hover)]:group-hover:grayscale-0"
            unoptimized={displayAvatar.startsWith("http")}
          />
        </div>
        <div className="min-w-0 break-words">
          <Link
            href="/"
            className="block text-2xl font-semibold tracking-tight text-foreground transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:text-3xl"
          >
            {displayName}
          </Link>
          <p className="mt-1 text-sm text-muted-foreground">{displayRole}</p>
        </div>
      </div>

      {isAdmin && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setIsEditing(true)}
          className="gap-1.5"
        >
          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Edit Profile</span>
        </Button>
      )}
    </div>
  );
}
