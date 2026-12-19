import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import * as projectsService from "@/server/services/projects";
import {
  confirmDeleteSchema,
  cursorSchema,
  fromServiceResult,
  idSchema,
  limitSchema,
  publishStatusSchema,
  safeOptionalNullableUrlSchema,
  safeRequiredHttpUrlSchema,
  sortSchema,
  wrapToolHandler,
} from "../helpers";

export type ProjectsMcpService = Pick<
  typeof projectsService,
  | "listProjects"
  | "getProjectById"
  | "createProject"
  | "updateProject"
  | "deleteProject"
>;

export function registerProjectTools(
  server: McpServer,
  service: ProjectsMcpService = projectsService,
): void {
  server.registerTool(
    "list_projects",
    {
      title: "List Projects",
      description:
        "List portfolio projects with pinned-first cursor pagination. Includes drafts by default.",
      inputSchema: z.object({
        status: publishStatusSchema,
        pinned: z.boolean().optional().describe("Filter by pinned state"),
        search: z
          .string()
          .max(200)
          .optional()
          .describe("Case-insensitive substring search across name and description"),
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
      const result = await service.listProjects({
        status: args.status ?? "all",
        pinned: args.pinned,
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
    "get_project",
    {
      title: "Get Project",
      description: "Fetch a single portfolio project by ID, including drafts.",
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
      const result = await service.getProjectById(id, {
        includeUnpublished: true,
      });
      return fromServiceResult(result);
    }),
  );

  server.registerTool(
    "create_project",
    {
      title: "Create Project",
      description:
        "Create a portfolio project and trigger cv-site outbox sync when configured. Defaults to draft (isPublished: false). Prefer uploading cover images to Cloudinary folder 'projects' first.",
      inputSchema: z.object({
        name: z.string().min(1).max(150),
        description: z.string().min(1).max(2000),
        image: safeRequiredHttpUrlSchema.describe(
          "Cover image URL (HTTPS res.cloudinary.com recommended for next/image)",
        ),
        websiteLink: safeOptionalNullableUrlSchema,
        githubLink: safeOptionalNullableUrlSchema,
        youtubeLink: safeOptionalNullableUrlSchema,
        isPublished: z
          .boolean()
          .optional()
          .describe("Publish immediately when true; defaults to false (draft)"),
        isPinned: z
          .boolean()
          .optional()
          .describe("Pin project to top of lists (default: false)"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    wrapToolHandler(async (args) => {
      const warnings = projectsService.getProjectImageWarnings(args.image);
      const result = await service.createProject({
        name: args.name,
        description: args.description,
        image: args.image,
        websiteLink: args.websiteLink,
        githubLink: args.githubLink,
        youtubeLink: args.youtubeLink,
        isPublished: args.isPublished ?? false,
        isPinned: args.isPinned ?? false,
      });

      return fromServiceResult(result, (project) =>
        warnings.length > 0 ? { project, warnings } : { project },
      );
    }),
  );

  server.registerTool(
    "update_project",
    {
      title: "Update Project",
      description:
        "Partially update a portfolio project and trigger cv-site outbox sync when configured. Pass null on optional link fields to clear them.",
      inputSchema: z.object({
        id: idSchema,
        name: z.string().min(1).max(150).optional(),
        description: z.string().min(1).max(2000).optional(),
        image: safeRequiredHttpUrlSchema.optional(),
        websiteLink: safeOptionalNullableUrlSchema,
        githubLink: safeOptionalNullableUrlSchema,
        youtubeLink: safeOptionalNullableUrlSchema,
        isPublished: z.boolean().optional(),
        isPinned: z.boolean().optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    wrapToolHandler(async ({ id, ...patch }) => {
      const warnings = patch.image
        ? projectsService.getProjectImageWarnings(patch.image)
        : [];
      const result = await service.updateProject(id, patch);

      return fromServiceResult(result, (project) =>
        warnings.length > 0 ? { project, warnings } : { project },
      );
    }),
  );

  server.registerTool(
    "delete_project",
    {
      title: "Delete Project",
      description:
        "Permanently delete a portfolio project, sync deletion to cv-site outbox, and clean up its Cloudinary image if stored under projects/. Requires confirm: true.",
      inputSchema: z.object({
        id: idSchema,
        confirm: confirmDeleteSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    wrapToolHandler(async ({ id }) => {
      const result = await service.deleteProject(id);
      return fromServiceResult(result);
    }),
  );
}
