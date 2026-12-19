import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import * as cloudinaryService from "@/server/services/cloudinary";
import {
  confirmDeleteSchema,
  errorToolResult,
  fromServiceResult,
  MAX_MCP_IMAGE_UPLOAD_BYTES,
  wrapToolHandler,
} from "../helpers";

export type MediaMcpService = Pick<
  typeof cloudinaryService,
  "uploadCloudinaryImage" | "deleteCloudinaryImage"
>;

export function registerMediaTools(
  server: McpServer,
  service: MediaMcpService = cloudinaryService,
): void {
  server.registerTool(
    "upload_image",
    {
      title: "Upload Image",
      description:
        "Upload a base64 data URL image (PNG, JPEG, WEBP, or GIF; max 2.5 MB decoded to fit Vercel HTTP payload limits) to Cloudinary under projects, posts, or profile.",
      inputSchema: z.object({
        image: z
          .string()
          .min(1)
          .max(4_000_000)
          .describe("data:image/<png|jpeg|jpg|webp|gif>;base64,... payload"),
        folder: z.enum(["projects", "posts", "profile"]),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    wrapToolHandler(async ({ image, folder }) => {
      const result = await service.uploadCloudinaryImage({
        image,
        folder,
        maxBytes: MAX_MCP_IMAGE_UPLOAD_BYTES,
      });

      if (
        !result.ok &&
        result.code === "BAD_REQUEST" &&
        result.message.includes("maximum allowed size")
      ) {
        return errorToolResult(
          "BAD_REQUEST",
          "Image exceeds maximum allowed MCP upload size of 2.5 MB (decoded)",
        );
      }

      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "delete_image",
    {
      title: "Delete Image",
      description:
        "Permanently delete a Cloudinary image by publicId (must match projects|posts|profile/<id>). Requires confirm: true.",
      inputSchema: z.object({
        publicId: z.string().min(1).max(200),
        confirm: confirmDeleteSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    wrapToolHandler(async ({ publicId }) => {
      const result = await service.deleteCloudinaryImage({ publicId });
      return fromServiceResult(result);
    }),
  );
}
