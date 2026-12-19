import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import * as portfolioService from "@/server/services/portfolio";
import {
  confirmDeleteSchema,
  cursorSchema,
  fromServiceResult,
  idSchema,
  limitSchema,
  wrapToolHandler,
} from "../helpers";

export type PortfolioMcpService = Pick<
  typeof portfolioService,
  | "getPortfolioStats"
  | "listUsers"
  | "listCvSyncOutbox"
  | "retryCvSyncOutbox"
  | "deleteCvSyncOutboxEntry"
>;

export function registerPortfolioTools(
  server: McpServer,
  service: PortfolioMcpService = portfolioService,
): void {
  server.registerTool(
    "get_portfolio_stats",
    {
      title: "Get Portfolio Stats",
      description:
        "Return live database counts for posts, projects, logs (including per-category counts), guestbook comments, users, and cv-site sync outbox health.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async () => {
      const result = await service.getPortfolioStats();
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "list_users",
    {
      title: "List Users",
      description:
        "Read-only list of users with safe profile columns only (never exposes sessions, accounts, passwords, tokens, or verification codes).",
      inputSchema: z.object({
        limit: limitSchema,
        cursor: cursorSchema,
        role: z.enum(["user", "admin"]).optional().describe("Filter by role"),
        search: z
          .string()
          .max(200)
          .optional()
          .describe("Case-insensitive substring search across name and email"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async (args) => {
      const result = await service.listUsers({
        limit: args.limit ?? 20,
        cursor: args.cursor,
        role: args.role,
        search: args.search,
      });

      return fromServiceResult(result, (data) => ({
        items: data.items,
        nextCursor: data.nextCursor ?? null,
      }));
    }),
  );

  server.registerTool(
    "list_cv_sync_outbox",
    {
      title: "List CV Sync Outbox",
      description:
        "Inspect queued or failed cv_site_sync_outbox entries waiting to sync projects to cv-site.",
      inputSchema: z.object({
        limit: limitSchema,
        includeExhausted: z
          .boolean()
          .optional()
          .describe("Include rows with attempts >= 10 (default: true)"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async (args) => {
      const result = await service.listCvSyncOutbox({
        limit: args.limit ?? 20,
        includeExhausted: args.includeExhausted ?? true,
      });
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "retry_cv_sync_outbox",
    {
      title: "Retry CV Sync Outbox",
      description:
        "Optionally reset attempts on queued cv_site_sync_outbox rows (all or filtered by projectId) and retry pending cv-site sync deliveries.",
      inputSchema: z.object({
        projectId: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Optional project ID to scope attempt reset"),
        resetAttempts: z
          .boolean()
          .optional()
          .describe("Reset attempts to 0 before retrying (default: false)"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    wrapToolHandler(async (args) => {
      const result = await service.retryCvSyncOutbox({
        projectId: args.projectId,
        resetAttempts: args.resetAttempts ?? false,
      });
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "delete_cv_sync_outbox_entry",
    {
      title: "Delete CV Sync Outbox Entry",
      description:
        "Permanently remove a stuck or obsolete cv_site_sync_outbox entry by ID. Requires confirm: true.",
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
      const result = await service.deleteCvSyncOutboxEntry(id);
      return fromServiceResult(result);
    }),
  );
}
