import { Elysia, status, t } from "elysia";
import { createHash } from "crypto";
import { env } from "@/env";
import {
  isValidCloudinaryPublicId,
  validateBase64Image,
} from "@/lib/security";
import { authPlugin } from "../context";

interface CloudinaryDeleteResponse {
  result: string;
}

interface CloudinaryUploadResponse {
  secure_url: string;
  public_id: string;
}

const CLOUDINARY_TIMEOUT_MS = 15_000;

export const cloudinaryRouter = new Elysia({ prefix: "/cloudinary" })
  .use(authPlugin)
  .post(
    "/upload",
    async ({ body }) => {
      const validation = validateBase64Image(body.image);
      if (!validation.valid) {
        return status(400, { message: validation.error });
      }

      const timestamp = Math.floor(Date.now() / 1000).toString();

      const params: Record<string, string> = {
        timestamp,
        folder: body.folder,
      };

      const signatureString =
        Object.keys(params)
          .sort()
          .map((key) => `${key}=${params[key]}`)
          .join("&") + env.CLOUDINARY_API_SECRET;

      const signature = createHash("sha1")
        .update(signatureString)
        .digest("hex");

      const formData = new URLSearchParams();
      formData.append("file", body.image);
      formData.append("folder", body.folder);
      formData.append("api_key", env.CLOUDINARY_API_KEY);
      formData.append("timestamp", timestamp);
      formData.append("signature", signature);

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        CLOUDINARY_TIMEOUT_MS,
      );

      try {
        const response = await fetch(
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

        if (!response.ok) {
          console.error("Cloudinary upload failed:", data);
          return status(500, { message: "Failed to upload image" });
        }

        return data;
      } catch (err) {
        console.error("Error uploading image:", err);
        return status(500, { message: "Failed to upload image to Cloudinary" });
      } finally {
        clearTimeout(timeout);
      }
    },
    {
      isAdmin: true,
      rateLimit: { key: "cloudinary:upload", limit: 20, windowMs: 60_000 },
      body: t.Object({
        image: t.String({ minLength: 1, maxLength: 7_500_000 }),
        folder: t.Union([
          t.Literal("projects"),
          t.Literal("posts"),
          t.Literal("profile"),
        ]),
      }),
    },
  )
  .post(
    "/delete",
    async ({ body }) => {
      if (!isValidCloudinaryPublicId(body.publicId)) {
        return status(400, { message: "Invalid image publicId" });
      }

      const timestamp = Math.floor(Date.now() / 1000).toString();

      const signatureString = `public_id=${body.publicId}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`;
      const signature = createHash("sha1")
        .update(signatureString)
        .digest("hex");

      const formData = new URLSearchParams();
      formData.append("public_id", body.publicId);
      formData.append("signature", signature);
      formData.append("api_key", env.CLOUDINARY_API_KEY);
      formData.append("timestamp", timestamp);

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        CLOUDINARY_TIMEOUT_MS,
      );

      try {
        const response = await fetch(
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
          return status(500, { message: "Failed to delete image" });
        }

        return { success: true };
      } catch (err) {
        console.error("Error deleting image:", err);
        return status(500, {
          message: "Failed to delete image from Cloudinary",
        });
      } finally {
        clearTimeout(timeout);
      }
    },
    {
      isAdmin: true,
      rateLimit: { key: "cloudinary:delete", limit: 30, windowMs: 60_000 },
      body: t.Object({
        publicId: t.String({ minLength: 1, maxLength: 200 }),
      }),
    },
  );
