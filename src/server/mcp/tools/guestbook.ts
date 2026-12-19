import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import * as guestbookService from "@/server/services/guestbook";
import {
  confirmDeleteSchema,
  cursorSchema,
  errorToolResult,
  fromServiceResult,
  idSchema,
  limitSchema,
  sortSchema,
  wrapToolHandler,
} from "../helpers";

export type GuestbookMcpService = Pick<
  typeof guestbookService,
  | "listComments"
  | "resolveAdminUser"
  | "createComment"
  | "updateComment"
  | "deleteComment"
>;

export function registerGuestbookTools(
  server: McpServer,
  service: GuestbookMcpService = guestbookService,
): void {
  server.registerTool(
    "list_guestbook_comments",
    {
      title: "List Guestbook Comments",
      description:
        "List guestbook comments with safe author profile details (id, name, image) and cursor pagination.",
      inputSchema: z.object({
        limit: limitSchema,
        cursor: cursorSchema,
        sort: sortSchema,
        search: z
          .string()
          .max(200)
          .optional()
          .describe("Case-insensitive substring search in comment content"),
        userId: z.string().min(1).max(128).optional().describe("Filter by author user ID"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async (args) => {
      const result = await service.listComments({
        limit: args.limit ?? 20,
        cursor: args.cursor,
        sort: args.sort ?? "newest",
        search: args.search,
        userId: args.userId,
      });

      return fromServiceResult(result, (data) => ({
        items: data.items,
        nextCursor: data.nextCursor ?? null,
      }));
    }),
  );

  server.registerTool(
    "create_guestbook_comment",
    {
      title: "Create Guestbook Comment",
      description:
        "Post a guestbook comment attributed to the single admin user (matching ADMIN_EMAIL when configured). Runs profanity verification.",
      inputSchema: z.object({
        content: z.string().min(1).max(1000),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    wrapToolHandler(async ({ content }) => {
      const adminResult = await service.resolveAdminUser();
      if (!adminResult.ok) {
        return errorToolResult(adminResult.code, adminResult.message);
      }

      const result = await service.createComment({
        userId: adminResult.data.id,
        content,
      });
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "update_guestbook_comment",
    {
      title: "Update Guestbook Comment",
      description:
        "Update a guestbook comment authored by the resolved admin user. Runs profanity verification.",
      inputSchema: z.object({
        id: idSchema,
        content: z.string().min(1).max(1000),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    wrapToolHandler(async ({ id, content }) => {
      const adminResult = await service.resolveAdminUser();
      if (!adminResult.ok) {
        return errorToolResult(adminResult.code, adminResult.message);
      }

      const result = await service.updateComment({
        id,
        userId: adminResult.data.id,
        content,
      });
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "delete_guestbook_comment",
    {
      title: "Delete Guestbook Comment",
      description:
        "Delete any guestbook comment (admin moderation). Requires confirm: true.",
      inputSchema: z.object({
        id: idSchema,
        confirm: confirmDeleteSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async ({ id }) => {
      const result = await service.deleteComment({
        id,
        userId: "mcp-admin",
        isAdmin: true,
      });
      return fromServiceResult(result);
    }),
  );
}
