import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import * as logsService from "@/server/services/logs";
import {
  confirmDeleteSchema,
  cursorSchema,
  fromServiceResult,
  idSchema,
  limitSchema,
  publishStatusSchema,
  sortSchema,
  wrapToolHandler,
} from "../helpers";

export type LogsMcpService = Pick<
  typeof logsService,
  "listLogs" | "getLogById" | "createLog" | "updateLog" | "deleteLog"
>;

const categoryDescription = `Log category. Standard UI categories: ${logsService.LOG_CATEGORIES.join(", ")}`;

export function registerLogTools(
  server: McpServer,
  service: LogsMcpService = logsService,
): void {
  server.registerTool(
    "list_logs",
    {
      title: "List Logs",
      description:
        "List engineering/activity logs with cursor pagination. Includes drafts by default.",
      inputSchema: z.object({
        category: z
          .string()
          .max(50)
          .optional()
          .describe(`Filter by category (or 'all'). ${categoryDescription}`),
        status: publishStatusSchema,
        search: z
          .string()
          .max(200)
          .optional()
          .describe("Case-insensitive substring search across title and content"),
        sort: sortSchema,
        limit: limitSchema,
        cursor: cursorSchema,
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async (args) => {
      const result = await service.listLogs({
        category: args.category,
        status: args.status ?? "all",
        search: args.search,
        sort: args.sort ?? "newest",
        limit: args.limit ?? 20,
        cursor: args.cursor,
        includeUnpublished: true,
      });

      return fromServiceResult(result, (data) => ({
        items: data.items,
        nextCursor: data.nextCursor ?? null,
      }));
    }),
  );

  server.registerTool(
    "get_log",
    {
      title: "Get Log",
      description: "Fetch a single engineering log by ID, including drafts.",
      inputSchema: z.object({
        id: idSchema,
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async ({ id }) => {
      const result = await service.getLogById(id, { includeUnpublished: true });
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "create_log",
    {
      title: "Create Log",
      description:
        "Create a new engineering log (plain-text content). Defaults to draft (isPublished: false) unless explicitly set to true.",
      inputSchema: z.object({
        title: z.string().min(1).max(200),
        content: z.string().min(1).max(10_000).describe("Plain-text log entry"),
        category: z.string().min(1).max(50).describe(categoryDescription),
        isPublished: z
          .boolean()
          .optional()
          .describe("Publish immediately when true; defaults to false (draft)"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async (args) => {
      const result = await service.createLog({
        title: args.title,
        content: args.content,
        category: args.category,
        isPublished: args.isPublished ?? false,
      });
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "update_log",
    {
      title: "Update Log",
      description: "Partially update an existing engineering log.",
      inputSchema: z.object({
        id: idSchema,
        title: z.string().min(1).max(200).optional(),
        content: z.string().min(1).max(10_000).optional(),
        category: z.string().min(1).max(50).optional().describe(categoryDescription),
        isPublished: z.boolean().optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async ({ id, ...patch }) => {
      const result = await service.updateLog(id, patch);
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "delete_log",
    {
      title: "Delete Log",
      description: "Permanently delete a log entry by ID. Requires confirm: true.",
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
      const result = await service.deleteLog(id);
      return fromServiceResult(result);
    }),
  );
}
