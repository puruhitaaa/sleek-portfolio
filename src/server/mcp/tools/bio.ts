import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import * as bioService from "@/server/services/bio";
import { fromServiceResult, jsonToolResult, wrapToolHandler } from "../helpers";

export type BioMcpService = Pick<typeof bioService, "getBio" | "updateBio">;

export function registerBioTools(
  server: McpServer,
  service: BioMcpService = bioService,
): void {
  server.registerTool(
    "get_bio",
    {
      title: "Get Bio",
      description:
        "Read the singleton portfolio bio record (or siteConfig defaults if not yet persisted).",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async () => {
      const data = await service.getBio();
      return jsonToolResult(data);
    }),
  );

  server.registerTool(
    "update_bio",
    {
      title: "Update Bio",
      description:
        "Partially update the singleton portfolio bio. Content is HTML (sanitized via bio allowlist, no <img>). Avatar must be /assets/* or HTTPS on res.cloudinary.com / lh3.googleusercontent.com.",
      inputSchema: z.object({
        name: z.string().min(1).max(100).optional(),
        role: z.string().min(1).max(150).optional(),
        avatar: z.string().min(1).max(500).optional(),
        greeting: z.string().min(1).max(150).optional(),
        content: z.string().min(1).max(20_000).optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    wrapToolHandler(async (args) => {
      const result = await service.updateBio(args);
      return fromServiceResult(result);
    }),
  );
}
