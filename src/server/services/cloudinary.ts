import { createHash } from "node:crypto";
import { env } from "@/env";
import {
  extractCloudinaryPublicId,
  isValidCloudinaryPublicId,
  MAX_IMAGE_UPLOAD_BYTES,
  validateBase64Image,
  type AllowedCloudinaryFolder,
} from "@/lib/security";
import { err, ok, type ServiceResult } from "./types";

interface CloudinaryDeleteResponse {
  result?: string;
}

interface CloudinaryUploadResponse {
  secure_url?: string;
  public_id?: string;
  error?: { message?: string };
}

export interface UploadedImageResult {
  secure_url: string;
  public_id: string;
}

const DEFAULT_CLOUDINARY_TIMEOUT_MS = 15_000;
const PROJECT_CLEANUP_TIMEOUT_MS = 5_000;

export async function uploadCloudinaryImage(input: {
  image: string;
  folder: AllowedCloudinaryFolder;
  maxBytes?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<ServiceResult<UploadedImageResult>> {
  const maxBytes = input.maxBytes ?? MAX_IMAGE_UPLOAD_BYTES;
  const validation = validateBase64Image(input.image, maxBytes);
  if (!validation.valid) {
    return err("BAD_REQUEST", validation.error);
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const params: Record<string, string> = {
    timestamp,
    folder: input.folder,
  };

  const signatureString =
    Object.keys(params)
      .sort()
      .map((key) => `${key}=${params[key]}`)
      .join("&") + env.CLOUDINARY_API_SECRET;

  const signature = createHash("sha1").update(signatureString).digest("hex");

  const formData = new URLSearchParams();
  formData.append("file", input.image);
  formData.append("folder", input.folder);
  formData.append("api_key", env.CLOUDINARY_API_KEY);
  formData.append("timestamp", timestamp);
  formData.append("signature", signature);

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    input.timeoutMs ?? DEFAULT_CLOUDINARY_TIMEOUT_MS,
  );
  const fetchFn = input.fetchImpl ?? fetch;

  try {
    const response = await fetchFn(
      `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formData,
        signal: controller.signal,
      },
    );

    const data = (await response.json()) as CloudinaryUploadResponse;
    if (!response.ok || !data.secure_url || !data.public_id) {
      console.error("Cloudinary upload failed:", data);
      return err("UPSTREAM_ERROR", "Failed to upload image");
    }

    return ok({
      secure_url: data.secure_url,
      public_id: data.public_id,
    });
  } catch (error) {
    console.error("Error uploading image:", error);
    return err("UPSTREAM_ERROR", "Failed to upload image to Cloudinary");
  } finally {
    clearTimeout(timeout);
  }
}

export async function deleteCloudinaryImage(input: {
  publicId: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<ServiceResult<{ success: true }>> {
  if (!isValidCloudinaryPublicId(input.publicId)) {
    return err("BAD_REQUEST", "Invalid image publicId");
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signatureString = `public_id=${input.publicId}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`;
  const signature = createHash("sha1").update(signatureString).digest("hex");

  const formData = new URLSearchParams();
  formData.append("public_id", input.publicId);
  formData.append("signature", signature);
  formData.append("api_key", env.CLOUDINARY_API_KEY);
  formData.append("timestamp", timestamp);

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    input.timeoutMs ?? DEFAULT_CLOUDINARY_TIMEOUT_MS,
  );
  const fetchFn = input.fetchImpl ?? fetch;

  try {
    const response = await fetchFn(
      `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/destroy`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formData,
        signal: controller.signal,
      },
    );

    const data = (await response.json()) as CloudinaryDeleteResponse;
    if (!response.ok || data.result !== "ok") {
      console.error("Cloudinary deletion failed:", data);
      return err("UPSTREAM_ERROR", "Failed to delete image");
    }

    return ok({ success: true });
  } catch (error) {
    console.error("Error deleting image:", error);
    return err("UPSTREAM_ERROR", "Failed to delete image from Cloudinary");
  } finally {
    clearTimeout(timeout);
  }
}

export async function cleanupProjectCloudinaryImage(
  projectId: string,
  imageUrl: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const imageId = extractCloudinaryPublicId(imageUrl, "projects");
  if (!imageId) return;

  const result = await deleteCloudinaryImage({
    publicId: imageId,
    timeoutMs: PROJECT_CLEANUP_TIMEOUT_MS,
    fetchImpl,
  });

  if (!result.ok) {
    console.error(
      `Cloudinary cleanup failed after deleting project ${projectId}: ${result.message}`,
    );
  }
}
