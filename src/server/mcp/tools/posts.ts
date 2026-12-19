import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import * as postsService from "@/server/services/posts";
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

export type PostsMcpService = Pick<
  typeof postsService,
  "listPosts" | "getPostById" | "createPost" | "updatePost" | "deletePost"
>;

const publishedAtSchema = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .nullable()
  .optional()
  .describe("ISO-8601 publication timestamp (null to clear)");

export function registerPostTools(
  server: McpServer,
  service: PostsMcpService = postsService,
): void {
  server.registerTool(
    "list_posts",
    {
      title: "List Posts",
      description:
        "List blog posts with pinned-first cursor pagination. Includes drafts by default. Returns short excerpts unless includeContent is true.",
      inputSchema: z.object({
        status: publishStatusSchema,
        pinned: z.boolean().optional().describe("Filter by pinned state"),
        search: z
          .string()
          .max(200)
          .optional()
          .describe("Case-insensitive substring search across title and content"),
        sort: sortSchema,
        limit: limitSchema,
        cursor: cursorSchema,
        includeContent: z
          .boolean()
          .optional()
          .describe("Include full HTML content instead of excerpts (default: false)"),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async (args) => {
      const result = await service.listPosts({
        status: args.status ?? "all",
        pinned: args.pinned,
        search: args.search,
        sort: args.sort ?? "newest",
        limit: args.limit ?? 20,
        cursor: args.cursor,
        includeUnpublished: true,
      });

      return fromServiceResult(result, (data) => ({
        items: args.includeContent
          ? data.items
          : data.items.map(postsService.toPostSummary),
        nextCursor: data.nextCursor ?? null,
      }));
    }),
  );

  server.registerTool(
    "get_post",
    {
      title: "Get Post",
      description: "Fetch a single blog post by ID, including drafts.",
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
      const result = await service.getPostById(id, { includeUnpublished: true });
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "create_post",
    {
      title: "Create Post",
      description:
        "Create a new blog post. Content is HTML and sanitized server-side. Defaults to draft (isPublished: false) unless explicitly set to true.",
      inputSchema: z.object({
        title: z.string().min(1).max(200),
        content: z
          .string()
          .min(1)
          .max(100_000)
          .describe("Post body in HTML (sanitized via allowlist)"),
        isPublished: z
          .boolean()
          .optional()
          .describe("Publish immediately when true; defaults to false (draft)"),
        isPinned: z
          .boolean()
          .optional()
          .describe("Pin post to top of lists (default: false)"),
        publishedAt: publishedAtSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async (args) => {
      const result = await service.createPost({
        title: args.title,
        content: args.content,
        isPublished: args.isPublished ?? false,
        isPinned: args.isPinned ?? false,
        publishedAt: args.publishedAt,
      });
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "update_post",
    {
      title: "Update Post",
      description:
        "Partially update an existing blog post. HTML content is sanitized server-side. Automatically sets publishedAt when publishing a draft that has none.",
      inputSchema: z.object({
        id: idSchema,
        title: z.string().min(1).max(200).optional(),
        content: z.string().min(1).max(100_000).optional(),
        isPublished: z.boolean().optional(),
        isPinned: z.boolean().optional(),
        publishedAt: publishedAtSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async ({ id, ...patch }) => {
      const result = await service.updatePost(id, patch);
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "delete_post",
    {
      title: "Delete Post",
      description: "Permanently delete a blog post by ID. Requires confirm: true.",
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
      const result = await service.deletePost(id);
      return fromServiceResult(result);
    }),
  );
}
