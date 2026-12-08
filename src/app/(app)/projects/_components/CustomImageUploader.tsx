"use client";

import { useState, useRef, type ChangeEvent, useEffect } from "react";
import { TrashIcon } from "lucide-react";
import { toast } from "sonner";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fileToBase64 } from "@/components/minimal-tiptap/utils";
import { api } from "@/lib/eden";
import type { AllowedCloudinaryFolder } from "@/lib/security";

interface UploadedImage {
  url: string;
  public_id: string;
}

interface CustomImageUploadProps {
  image?: string;
  onUpload: (url: string) => void;
}

export default function CustomImageUpload({
  image,
  onUpload,
}: CustomImageUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadedImage, setUploadedImage] = useState<UploadedImage | null>();

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    fileInputRef.current?.click();
  };

  const uploadImageMutation = useMutation({
    mutationFn: async (input: {
      image: string;
      folder: AllowedCloudinaryFolder;
    }) => {
      const { data, error } = await api.cloudinary.upload.post(input);
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to upload image",
        );
      }
      return data;
    },
    onMutate: () => {
      const loadingToast = toast.loading("Uploading image...");
      return { loadingToast };
    },
    onError: (error: Error, _, context) => {
      toast.dismiss(context?.loadingToast);
      toast.error(error.message || "Failed to upload image");
    },
    onSuccess: (data, _, context) => {
      toast.dismiss(context?.loadingToast);
      toast.success("Image uploaded successfully");
      onUpload(data.secure_url);
      setUploadedImage({ ...data, url: data.secure_url });
    },
    onSettled: () => {
      setUploading(false);
    },
  });

  const deleteImageMutation = useMutation({
    mutationFn: async (input: { publicId: string }) => {
      const { data, error } = await api.cloudinary.delete.post(input);
      if (error) {
        throw new Error(
          typeof error.value === "object" &&
            error.value &&
            "message" in error.value
            ? String(error.value.message)
            : "Failed to delete image",
        );
      }
      return data;
    },
    onMutate: () => {
      const loadingToast = toast.loading("Deleting image...");
      return { loadingToast };
    },
    onError: (error: Error, _, context) => {
      toast.dismiss(context?.loadingToast);
      toast.error(error.message || "Failed to delete image");
    },
    onSuccess: (_, __, context) => {
      toast.dismiss(context?.loadingToast);
      toast.success("Image deleted successfully");
      onUpload("");
      setUploadedImage(null);
    },
  });

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);

    const base64Image = await fileToBase64(file);
    await uploadImageMutation.mutateAsync({
      image: base64Image,
      folder: "projects",
    });
  };

  const handleDelete = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (!uploadedImage) return;

    if (!uploadedImage.public_id) {
      onUpload("");
      setUploadedImage(null);
      return;
    }

    await deleteImageMutation.mutateAsync({
      publicId: uploadedImage.public_id,
    });
  };

  useEffect(() => {
    if (image) {
      setUploadedImage({ public_id: "", url: image });
    } else {
      setUploadedImage(null);
    }
  }, [image]);

  return (
    <div className="flex flex-col items-center gap-2">
      {uploadedImage ? (
        <div className="relative aspect-video w-full overflow-hidden rounded-md border border-border bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={uploadedImage.url}
            alt="Uploaded project preview"
            width={640}
            height={360}
            className="h-full w-full object-cover"
          />
          <Button
            type="button"
            variant="destructive"
            size="icon"
            className="absolute right-2 top-2"
            onClick={handleDelete}
            disabled={uploading || deleteImageMutation.isPending}
            aria-label="Remove uploaded image"
            title="Remove uploaded image"
          >
            <TrashIcon size={16} aria-hidden="true" />
          </Button>
        </div>
      ) : (
        <>
          <Button
            type="button"
            variant="outline"
            onClick={handleClick}
            disabled={uploading}
          >
            {uploading ? "Uploading..." : "Upload Image"}
          </Button>
          <Input
            type="file"
            accept="image/*"
            ref={fileInputRef}
            className="hidden"
            onChange={handleFileChange}
            aria-label="Upload project image file"
          />
        </>
      )}
    </div>
  );
}
