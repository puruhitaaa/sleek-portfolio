import { Elysia, t } from "elysia";
import {
  deleteCloudinaryImage,
  uploadCloudinaryImage,
} from "@/server/services/cloudinary";
import { authPlugin } from "../context";
import { mapServiceError } from "../utils/service-error";

export const cloudinaryRouter = new Elysia({ prefix: "/cloudinary" })
  .use(authPlugin)
  .post(
    "/upload",
    async ({ body }) => {
      const result = await uploadCloudinaryImage({
        image: body.image,
        folder: body.folder,
      });

      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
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
      const result = await deleteCloudinaryImage({
        publicId: body.publicId,
      });

      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "cloudinary:delete", limit: 30, windowMs: 60_000 },
      body: t.Object({
        publicId: t.String({ minLength: 1, maxLength: 200 }),
      }),
    },
  );
