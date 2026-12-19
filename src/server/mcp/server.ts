import { McpServer } from "@modelcontextprotocol/server";
import * as bioService from "@/server/services/bio";
import { LOG_CATEGORIES } from "@/server/services/logs";
import * as portfolioService from "@/server/services/portfolio";
import { registerBioTools, type BioMcpService } from "./tools/bio";
import {
  registerGuestbookTools,
  type GuestbookMcpService,
} from "./tools/guestbook";
import { registerLogTools, type LogsMcpService } from "./tools/logs";
import { registerMediaTools, type MediaMcpService } from "./tools/media";
import {
  registerPortfolioTools,
  type PortfolioMcpService,
} from "./tools/portfolio";
import { registerPostTools, type PostsMcpService } from "./tools/posts";
import {
  registerProjectTools,
  type ProjectsMcpService,
} from "./tools/projects";

export interface McpServerDeps {
  posts?: PostsMcpService;
  projects?: ProjectsMcpService;
  logs?: LogsMcpService;
  bio?: BioMcpService;
  guestbook?: GuestbookMcpService;
  portfolio?: PortfolioMcpService;
  media?: MediaMcpService;
}

const SERVER_INSTRUCTIONS = [
  "Sleek Portfolio MCP server providing authenticated admin access to portfolio content and operational data.",
  "Key conventions:",
  "- Posts and bio `content` fields are HTML and are sanitized server-side. Posts allow <img> with HTTPS URLs; bio does not allow <img>.",
  "- Logs `content`, project `description`, and guestbook `content` are plain text.",
  `- Standard log categories: ${LOG_CATEGORIES.join(", ")}.`,
  "- Creating a post, project, or log defaults to draft (isPublished: false) unless isPublished: true is explicitly passed.",
  "- Prefer uploading images via upload_image (max 2.5 MB decoded base64) to Cloudinary before creating/updating projects or embedding images in posts.",
  "- Destructive delete_* tools require confirm: true.",
  "- Raw SQL, user role/account mutations, chat_rate_limits, and auth secret tables (session, account, verification) are intentionally excluded.",
  "- Read portfolio://conventions for full schema and HTML allowlist details.",
].join("\n");

const CONVENTIONS_MARKDOWN = `# Sleek Portfolio MCP Conventions

## Content Tables & Formats

| Table | Content Format | Defaults on Create | Notes |
| --- | --- | --- | --- |
| \`posts\` | HTML (\`sanitizePostHtml\`) | \`isPublished: false\`, \`isPinned: false\` | Allowed tags: p, br, strong, b, em, i, u, s, del, code, pre, blockquote, ul, ol, li, h1-h6, hr, a (http/https/mailto), span, img (https only). \`publishedAt\` auto-fills on publish if null. |
| \`projects\` | Plain text description | \`isPublished: false\`, \`isPinned: false\` | URLs must use \`http:\` or \`https:\`. Mutations trigger \`cv_site_sync_outbox\` sync when configured. Deletions clean up Cloudinary assets under \`projects/\`. |
| \`logs\` | Plain text content | \`isPublished: false\` | Standard UI categories: ${LOG_CATEGORIES.map((c) => `\`${c}\``).join(", ")}. |
| \`bio\` | HTML (\`sanitizeBioHtml\`) | Singleton \`id = "default"\` | Same tags as posts except no \`img\`. \`avatar\` must start with \`/assets/\` or use HTTPS on \`res.cloudinary.com\` / \`lh3.googleusercontent.com\`. |
| \`comments\` | Plain text (1-1000 chars) | Attributed to resolved admin user | Passed through \`vector.profanity.dev\`. \`update_guestbook_comment\` edits only admin-authored comments; \`delete_guestbook_comment\` moderates any comment. |
| \`cv_site_sync_outbox\` | Operational queue | Managed by project mutations | Inspect via \`list_cv_sync_outbox\`, retry via \`retry_cv_sync_outbox\`, or remove stuck entries via \`delete_cv_sync_outbox_entry\`. |

## Allowed \`next/image\` Project Cover Hosts

HTTPS URLs on: \`res.cloudinary.com\`, \`lh3.googleusercontent.com\`, \`coverartarchive.org\`, \`archive.org\`, \`*.archive.org\`.

## Image Upload Limits

- Tool: \`upload_image\` accepts base64 data URLs (\`png\`, \`jpeg\`, \`jpg\`, \`webp\`, \`gif\`) in folders \`projects\`, \`posts\`, or \`profile\`.
- Maximum decoded size via MCP: **2.5 MB** (~3.33 MB base64) to remain within Vercel's 4.5 MB request body ceiling.

## Safety & Exclusions

- All \`delete_*\` tools require \`confirm: true\`.
- \`list_users\` is read-only and returns safe profile columns only.
- Excluded: raw SQL, user role/account writes, \`session\`, \`account\`, \`verification\`, and \`chat_rate_limits\`.
`;

export function createPortfolioMcpServer(deps: McpServerDeps = {}): McpServer {
  const server = new McpServer(
    {
      name: "sleek-portfolio",
      version: "1.0.0",
    },
    {
      instructions: SERVER_INSTRUCTIONS,
    },
  );

  registerPostTools(server, deps.posts);
  registerProjectTools(server, deps.projects);
  registerLogTools(server, deps.logs);
  registerBioTools(server, deps.bio);
  registerGuestbookTools(server, deps.guestbook);
  registerPortfolioTools(server, deps.portfolio);
  registerMediaTools(server, deps.media);

  const bioTarget = deps.bio ?? bioService;
  const portfolioTarget = deps.portfolio ?? portfolioService;

  server.registerResource(
    "conventions",
    "portfolio://conventions",
    {
      title: "Portfolio Conventions",
      description:
        "Schema notes, HTML sanitization allowlists, log categories, next/image hosts, and MCP safety rules.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: CONVENTIONS_MARKDOWN,
        },
      ],
    }),
  );

  server.registerResource(
    "bio",
    "portfolio://bio",
    {
      title: "Portfolio Bio",
      description: "Live snapshot of the singleton portfolio bio record.",
      mimeType: "application/json",
    },
    async (uri) => {
      const data = await bioTarget.getBio();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(data, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    "stats",
    "portfolio://stats",
    {
      title: "Portfolio Stats",
      description:
        "Live counts across posts, projects, logs, guestbook comments, users, and cv-site sync outbox health.",
      mimeType: "application/json",
    },
    async (uri) => {
      const result = await portfolioTarget.getPortfolioStats();
      if (!result.ok) {
        throw new Error(result.message);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(result.data, null, 2),
          },
        ],
      };
    },
  );

  return server;
}
