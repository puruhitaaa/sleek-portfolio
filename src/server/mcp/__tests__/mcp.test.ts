import { beforeEach, describe, expect, test } from "bun:test";
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  PROTOCOL_VERSION_META_KEY,
} from "@modelcontextprotocol/server";
import { memoryRateLimiter } from "@/lib/ratelimit";
import { clearMcpAuthBlocklist, verifyBearerSecret } from "../auth";
import { createMcpRouteHandler } from "../handler";
import type { McpServerDeps } from "../server";
import { MAX_MCP_IMAGE_UPLOAD_BYTES } from "../helpers";
import {
  escapeLikePattern,
  err,
  ok,
} from "@/server/services/types";
import {
  createPost,
  type PostRow,
} from "@/server/services/posts";
import {
  createProject,
  deleteProject,
  getProjectImageWarnings,
  updateProject,
  type ProjectRow,
} from "@/server/services/projects";
import { updateBio } from "@/server/services/bio";
import type { LogRow } from "@/server/services/logs";
import type { BioRow } from "@/server/services/bio";
import type {
  CommentRow,
  CommentWithUser,
  SafeAdminUser,
} from "@/server/services/guestbook";
import type {
  CvSyncOutboxRow,
  PortfolioStats,
  SafeUserRow,
} from "@/server/services/portfolio";

const TEST_API_KEY = "mcp_test_secret_key_that_is_over_32_characters_long_12345";
const ALLOWED_ORIGIN = "https://site.example";
const MCP_URL = "https://site.example/api/mcp";

const EXPECTED_TOOL_NAMES = [
  "list_posts",
  "get_post",
  "create_post",
  "update_post",
  "delete_post",
  "list_projects",
  "get_project",
  "create_project",
  "update_project",
  "delete_project",
  "list_logs",
  "get_log",
  "create_log",
  "update_log",
  "delete_log",
  "get_bio",
  "update_bio",
  "list_guestbook_comments",
  "create_guestbook_comment",
  "update_guestbook_comment",
  "delete_guestbook_comment",
  "get_portfolio_stats",
  "list_users",
  "list_cv_sync_outbox",
  "retry_cv_sync_outbox",
  "delete_cv_sync_outbox_entry",
  "upload_image",
  "delete_image",
] as const;

const DESTRUCTIVE_TOOLS = [
  "delete_post",
  "delete_project",
  "delete_log",
  "delete_guestbook_comment",
  "delete_cv_sync_outbox_entry",
  "delete_image",
] as const;

interface JsonRpcResponse {
  jsonrpc: string;
  id?: string | number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

interface ToolDef {
  name: string;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  inputSchema?: {
    required?: string[];
    properties?: Record<string, unknown>;
  };
}

interface ToolCallResultPayload {
  isError?: boolean;
  content: Array<{ type: string; text: string }>;
}

function makeFixtures() {
  const now = new Date("2026-12-19T00:00:00.000Z");
  const posts: PostRow[] = [];
  const projects: ProjectRow[] = [];
  const logs: LogRow[] = [];
  const comments: CommentRow[] = [];
  const outbox: CvSyncOutboxRow[] = [];
  const uploadedImages: Array<{ folder: string; byteLength: number }> = [];
  const deletedImages: string[] = [];
  const deletedProjects: string[] = [];
  let retryCalls = 0;

  let adminResolveResult: ReturnType<typeof ok<SafeAdminUser>> | ReturnType<typeof err<SafeAdminUser>> =
    ok({
      id: "admin-1",
      name: "Baiq",
      email: "admin@example.com",
      image: null,
      role: "admin",
    });

  let bioRow: BioRow = {
    id: "default",
    name: "Baiq",
    role: "Developer",
    avatar: "/assets/images/home-pic.webp",
    greeting: "Hello ~",
    content: "<p>Initial bio</p>",
    createdAt: now,
    updatedAt: now,
  };

  const safeUsers: SafeUserRow[] = [
    {
      id: "admin-1",
      name: "Baiq",
      email: "admin@example.com",
      emailVerified: true,
      image: null,
      role: "admin",
      createdAt: now,
      updatedAt: now,
    },
  ];

  const deps: McpServerDeps = {
    posts: {
      listPosts: async (input) => {
        const filtered = posts.filter((p) => {
          if (input.status === "published" && !p.isPublished) return false;
          if (input.status === "draft" && p.isPublished) return false;
          if (input.pinned !== undefined && p.isPinned !== input.pinned)
            return false;
          return true;
        });
        return ok({ items: filtered, nextCursor: undefined });
      },
      getPostById: async (id) => {
        const found = posts.find((p) => p.id === id);
        return found ? ok(found) : err("NOT_FOUND", "Post not found");
      },
      createPost: async (input) => {
        const created: PostRow = {
          id: `post-${posts.length + 1}`,
          title: input.title,
          content: input.content,
          isPublished: input.isPublished ?? false,
          isPinned: input.isPinned ?? false,
          publishedAt:
            input.publishedAt !== undefined
              ? input.publishedAt
              : input.isPublished
                ? now
                : null,
          createdAt: now,
          updatedAt: now,
        };
        posts.push(created);
        return ok(created);
      },
      updatePost: async (id, input) => {
        const target = posts.find((p) => p.id === id);
        if (!target) return err("NOT_FOUND", "Post not found");
        if (input.title !== undefined) target.title = input.title;
        if (input.content !== undefined) target.content = input.content;
        if (input.isPublished !== undefined) {
          target.isPublished = input.isPublished;
          if (input.isPublished && !target.publishedAt) target.publishedAt = now;
        }
        if (input.isPinned !== undefined) target.isPinned = input.isPinned;
        target.updatedAt = now;
        return ok(target);
      },
      deletePost: async (id) => {
        const idx = posts.findIndex((p) => p.id === id);
        if (idx === -1) return err("NOT_FOUND", "Post not found");
        posts.splice(idx, 1);
        return ok({ success: true });
      },
    },
    projects: {
      listProjects: async () => ok({ items: [...projects], nextCursor: undefined }),
      getProjectById: async (id) => {
        const found = projects.find((p) => p.id === id);
        return found ? ok(found) : err("NOT_FOUND", "Project not found");
      },
      createProject: async (input) => {
        const created: ProjectRow = {
          id: `proj-${projects.length + 1}`,
          name: input.name,
          description: input.description,
          image: input.image,
          websiteLink: input.websiteLink ?? null,
          githubLink: input.githubLink ?? null,
          youtubeLink: input.youtubeLink ?? null,
          isPublished: input.isPublished ?? false,
          isPinned: input.isPinned ?? false,
          createdAt: now,
          updatedAt: now,
        };
        projects.push(created);
        outbox.push({
          id: `ob-${outbox.length + 1}`,
          action: "upsert",
          projectId: created.id,
          project: created,
          attempts: 0,
          lastError: null,
          createdAt: now,
          updatedAt: now,
        });
        return ok(created);
      },
      updateProject: async (id, input) => {
        const target = projects.find((p) => p.id === id);
        if (!target) return err("NOT_FOUND", "Project not found");
        if (input.name !== undefined) target.name = input.name;
        if (input.description !== undefined) target.description = input.description;
        if (input.image !== undefined) target.image = input.image;
        if (input.websiteLink !== undefined) target.websiteLink = input.websiteLink;
        if (input.githubLink !== undefined) target.githubLink = input.githubLink;
        if (input.youtubeLink !== undefined) target.youtubeLink = input.youtubeLink;
        if (input.isPublished !== undefined) target.isPublished = input.isPublished;
        if (input.isPinned !== undefined) target.isPinned = input.isPinned;
        target.updatedAt = now;
        return ok(target);
      },
      deleteProject: async (id) => {
        const idx = projects.findIndex((p) => p.id === id);
        if (idx === -1) return err("NOT_FOUND", "Project not found");
        projects.splice(idx, 1);
        deletedProjects.push(id);
        return ok({ success: true });
      },
    },
    logs: {
      listLogs: async () => ok({ items: [...logs], nextCursor: undefined }),
      getLogById: async (id) => {
        const found = logs.find((l) => l.id === id);
        return found ? ok(found) : err("NOT_FOUND", "Log not found");
      },
      createLog: async (input) => {
        const created: LogRow = {
          id: `log-${logs.length + 1}`,
          title: input.title,
          content: input.content,
          category: input.category,
          isPublished: input.isPublished ?? false,
          createdAt: now,
          updatedAt: now,
        };
        logs.push(created);
        return ok(created);
      },
      updateLog: async (id, input) => {
        const target = logs.find((l) => l.id === id);
        if (!target) return err("NOT_FOUND", "Log not found");
        if (input.title !== undefined) target.title = input.title;
        if (input.content !== undefined) target.content = input.content;
        if (input.category !== undefined) target.category = input.category;
        if (input.isPublished !== undefined) target.isPublished = input.isPublished;
        target.updatedAt = now;
        return ok(target);
      },
      deleteLog: async (id) => {
        const idx = logs.findIndex((l) => l.id === id);
        if (idx === -1) return err("NOT_FOUND", "Log not found");
        logs.splice(idx, 1);
        return ok({ success: true });
      },
    },
    bio: {
      getBio: async () => bioRow,
      updateBio: async (input) => {
        bioRow = {
          ...bioRow,
          name: input.name ?? bioRow.name,
          role: input.role ?? bioRow.role,
          avatar: input.avatar ?? bioRow.avatar,
          greeting: input.greeting ?? bioRow.greeting,
          content: input.content ?? bioRow.content,
          updatedAt: now,
        };
        return ok(bioRow);
      },
    },
    guestbook: {
      listComments: async () => {
        const items: CommentWithUser[] = comments.map((c) => ({
          id: c.id,
          content: c.content,
          createdAt: c.createdAt,
          user: { id: c.userId, name: "Baiq", image: null },
        }));
        return ok({ items, nextCursor: undefined });
      },
      resolveAdminUser: async () => adminResolveResult,
      createComment: async (input) => {
        const created: CommentRow = {
          id: `comment-${comments.length + 1}`,
          userId: input.userId,
          content: input.content,
          createdAt: now,
        };
        comments.push(created);
        return ok(created);
      },
      updateComment: async (input) => {
        const found = comments.find((c) => c.id === input.id);
        if (!found) return err("NOT_FOUND", "Comment not found");
        if (found.userId !== input.userId) {
          return err("FORBIDDEN", "Forbidden: You are not the author of this comment");
        }
        found.content = input.content;
        return ok(found);
      },
      deleteComment: async (input) => {
        const idx = comments.findIndex((c) => c.id === input.id);
        if (idx === -1) return err("NOT_FOUND", "Comment not found");
        comments.splice(idx, 1);
        return ok({ success: true });
      },
    },
    portfolio: {
      getPortfolioStats: async () => {
        const stats: PortfolioStats = {
          posts: {
            total: posts.length,
            published: posts.filter((p) => p.isPublished).length,
            drafts: posts.filter((p) => !p.isPublished).length,
            pinned: posts.filter((p) => p.isPinned).length,
          },
          projects: {
            total: projects.length,
            published: projects.filter((p) => p.isPublished).length,
            drafts: projects.filter((p) => !p.isPublished).length,
            pinned: projects.filter((p) => p.isPinned).length,
          },
          logs: {
            total: logs.length,
            published: logs.filter((l) => l.isPublished).length,
            drafts: logs.filter((l) => !l.isPublished).length,
            byCategory: {},
          },
          comments: { total: comments.length },
          users: { total: safeUsers.length, admins: 1 },
          cvSiteSyncOutbox: {
            configured: true,
            total: outbox.length,
            pending: outbox.filter((o) => o.attempts < 10).length,
            exhausted: outbox.filter((o) => o.attempts >= 10).length,
          },
        };
        return ok(stats);
      },
      listUsers: async () => ok({ items: [...safeUsers], nextCursor: undefined }),
      listCvSyncOutbox: async () => ok({ configured: true, items: [...outbox] }),
      retryCvSyncOutbox: async () => {
        retryCalls += 1;
        return ok({ configured: true, retried: true, remaining: [...outbox] });
      },
      deleteCvSyncOutboxEntry: async (id) => {
        const idx = outbox.findIndex((o) => o.id === id);
        if (idx === -1) return err("NOT_FOUND", "CV sync outbox entry not found");
        outbox.splice(idx, 1);
        return ok({ success: true });
      },
    },
    media: {
      uploadCloudinaryImage: async ({ image, folder, maxBytes }) => {
        if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(image)) {
          return err(
            "BAD_REQUEST",
            "Image must be a base64-encoded PNG, JPEG, WEBP, or GIF data URL",
          );
        }
        const b64 = image.split(",")[1] ?? "";
        const byteLength = Math.floor((b64.length * 3) / 4);
        if (maxBytes && byteLength > maxBytes) {
          return err(
            "BAD_REQUEST",
            `Image exceeds maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))}MB`,
          );
        }
        uploadedImages.push({ folder, byteLength });
        return ok({
          secure_url: `https://res.cloudinary.com/demo/image/upload/v1/${folder}/sample.png`,
          public_id: `${folder}/sample`,
        });
      },
      deleteCloudinaryImage: async ({ publicId }) => {
        if (!/^(projects|posts|profile)\/[A-Za-z0-9_-]{1,128}$/.test(publicId)) {
          return err("BAD_REQUEST", "Invalid image publicId");
        }
        deletedImages.push(publicId);
        return ok({ success: true });
      },
    },
  };

  return {
    deps,
    posts,
    projects,
    logs,
    comments,
    outbox,
    uploadedImages,
    deletedImages,
    deletedProjects,
    getRetryCalls: () => retryCalls,
    setAdminResolveResult: (
      next:
        | ReturnType<typeof ok<SafeAdminUser>>
        | ReturnType<typeof err<SafeAdminUser>>,
    ) => {
      adminResolveResult = next;
    },
  };
}

function makeMcpRequest(
  body: unknown,
  options: {
    token?: string | null;
    origin?: string | null;
    headers?: Record<string, string>;
    method?: string;
    ip?: string;
  } = {},
): Request {
  const headers = new Headers({
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "x-vercel-forwarded-for": options.ip ?? "203.0.113.10",
    ...options.headers,
  });

  if (options.token !== null) {
    headers.set("Authorization", `Bearer ${options.token ?? TEST_API_KEY}`);
  }
  if (options.origin !== undefined && options.origin !== null) {
    headers.set("Origin", options.origin);
  }

  const method = options.method ?? "POST";
  return new Request(MCP_URL, {
    method,
    headers,
    body:
      method === "GET" || method === "DELETE" || method === "OPTIONS"
        ? undefined
        : typeof body === "string"
          ? body
          : JSON.stringify(body),
  });
}

function modernParams(extra: Record<string, unknown> = {}) {
  return {
    ...extra,
    _meta: {
      [PROTOCOL_VERSION_META_KEY]: "2026-07-28",
      [CLIENT_INFO_META_KEY]: { name: "test-agent", version: "1.0.0" },
      [CLIENT_CAPABILITIES_META_KEY]: {},
    },
  };
}

function parseToolPayload(res: JsonRpcResponse): {
  isError: boolean;
  data: Record<string, unknown>;
} {
  const result = res.result as unknown as ToolCallResultPayload;
  const text = result.content[0]?.text ?? "{}";
  return {
    isError: Boolean(result.isError),
    data: JSON.parse(text) as Record<string, unknown>,
  };
}

function isToolFailure(res: JsonRpcResponse): boolean {
  if (res.error) return true;
  const result = res.result as unknown as Partial<ToolCallResultPayload> | undefined;
  return Boolean(result?.isError);
}

beforeEach(() => {
  memoryRateLimiter.clear();
  clearMcpAuthBlocklist();
});

describe("MCP auth, origin, CORS, and rate limiting", () => {
  test("verifyBearerSecret validates length, format, and exact secret", () => {
    expect(verifyBearerSecret(null, undefined)).toBe("unconfigured");
    expect(verifyBearerSecret("Bearer abc", "too-short")).toBe("unconfigured");
    expect(verifyBearerSecret(null, TEST_API_KEY)).toBe("invalid");
    expect(verifyBearerSecret(`Token ${TEST_API_KEY}`, TEST_API_KEY)).toBe("invalid");
    expect(verifyBearerSecret(`Bearer  ${TEST_API_KEY}`, TEST_API_KEY)).toBe("invalid");
    expect(verifyBearerSecret(`Bearer ${TEST_API_KEY} extra`, TEST_API_KEY)).toBe("invalid");
    expect(verifyBearerSecret(`Bearer ${TEST_API_KEY}_wrong`, TEST_API_KEY)).toBe("invalid");
    expect(verifyBearerSecret(`Bearer ${TEST_API_KEY}`, TEST_API_KEY)).toBe("valid");
    expect(verifyBearerSecret(`bearer ${TEST_API_KEY}`, TEST_API_KEY)).toBe("valid");
  });

  test("returns 503 when MCP_API_KEY is unset or shorter than 32 chars", async () => {
    const unsetHandler = createMcpRouteHandler({
      getApiKey: () => undefined,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: makeFixtures().deps,
    });
    const res1 = await unsetHandler(
      makeMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    );
    expect(res1.status).toBe(503);
    expect(res1.headers.get("cache-control")).toBe("no-store");

    const shortHandler = createMcpRouteHandler({
      getApiKey: () => "short_secret",
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: makeFixtures().deps,
    });
    const res2 = await shortHandler(
      makeMcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    );
    expect(res2.status).toBe(503);
  });

  test("returns 401 with WWW-Authenticate on missing or invalid Bearer token", async () => {
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: makeFixtures().deps,
    });

    const missingRes = await handler(
      makeMcpRequest(
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        { token: null },
      ),
    );
    expect(missingRes.status).toBe(401);
    expect(missingRes.headers.get("www-authenticate")).toBe(
      'Bearer realm="portfolio-mcp"',
    );
    expect(missingRes.headers.get("cache-control")).toBe("no-store");
    expect(missingRes.headers.get("vary")).toContain("Authorization");

    const wrongRes = await handler(
      makeMcpRequest(
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        { token: "wrong_token_value_12345678901234567890" },
      ),
    );
    expect(wrongRes.status).toBe(401);
  });

  test("blocks untrusted Origin, Origin: null, and Sec-Fetch-Site: cross-site", async () => {
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: makeFixtures().deps,
    });

    const evilOriginRes = await handler(
      makeMcpRequest(
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        { origin: "https://evil.example" },
      ),
    );
    expect(evilOriginRes.status).toBe(403);

    const nullOriginRes = await handler(
      makeMcpRequest(
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        { origin: "null" },
      ),
    );
    expect(nullOriginRes.status).toBe(403);

    const crossSiteRes = await handler(
      makeMcpRequest(
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        { headers: { "Sec-Fetch-Site": "cross-site" } },
      ),
    );
    expect(crossSiteRes.status).toBe(403);
  });

  test("handles CORS preflight for allowed origins and blocks disallowed origins", async () => {
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: makeFixtures().deps,
    });

    const allowedPreflight = await handler(
      makeMcpRequest(undefined, {
        method: "OPTIONS",
        token: null,
        origin: ALLOWED_ORIGIN,
      }),
    );
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers.get("access-control-allow-origin")).toBe(
      ALLOWED_ORIGIN,
    );
    expect(allowedPreflight.headers.get("access-control-allow-headers")).toContain(
      "Authorization",
    );

    const deniedPreflight = await handler(
      makeMcpRequest(undefined, {
        method: "OPTIONS",
        token: null,
        origin: "https://evil.example",
      }),
    );
    expect(deniedPreflight.status).toBe(403);
  });

  test("returns 429 with Retry-After after repeated failed auth attempts and locks out IP", async () => {
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: makeFixtures().deps,
    });

    let lastStatus = 0;
    let retryAfter: string | null = null;
    for (let i = 0; i < 21; i++) {
      const res = await handler(
        makeMcpRequest(
          { jsonrpc: "2.0", id: i, method: "tools/list" },
          { token: "bad_token", ip: "198.51.100.42" },
        ),
      );
      lastStatus = res.status;
      retryAfter = res.headers.get("retry-after");
    }

    expect(lastStatus).toBe(429);
    expect(Number(retryAfter)).toBeGreaterThan(0);

    // Locked-out IP is rejected even if it guesses the right token during cooldown.
    const lockedRes = await handler(
      makeMcpRequest(
        { jsonrpc: "2.0", id: 99, method: "tools/list" },
        { token: TEST_API_KEY, ip: "198.51.100.42" },
      ),
    );
    expect(lockedRes.status).toBe(429);
  });

  test("rejects POST bodies over 4 MiB with 413", async () => {
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: makeFixtures().deps,
    });

    const oversized = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "create_post", arguments: { title: "x", content: "a".repeat(4 * 1024 * 1024 + 100) } },
    });
    const res = await handler(makeMcpRequest(oversized));
    expect(res.status).toBe(413);

    const nonJsonRes = await handler(
      makeMcpRequest("plain text", {
        headers: { "Content-Type": "text/plain" },
      }),
    );
    expect(nonJsonRes.status).toBe(415);
  });
});

describe("MCP dual-era protocol compatibility", () => {
  test("supports 2025-03-26 legacy stateless Streamable HTTP lifecycle", async () => {
    const fixtures = makeFixtures();
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: fixtures.deps,
    });

    const initRes = await handler(
      makeMcpRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "legacy-client", version: "1.0.0" },
        },
      }),
    );
    expect(initRes.status).toBe(200);
    expect(initRes.headers.get("cache-control")).toBe("no-store");
    const initJson = (await initRes.json()) as JsonRpcResponse;
    expect(
      (initJson.result?.serverInfo as { name?: string } | undefined)?.name,
    ).toBe("sleek-portfolio");

    const listToolsRes = await handler(
      makeMcpRequest({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: {},
      }),
    );
    expect(listToolsRes.status).toBe(200);
    const listToolsJson = (await listToolsRes.json()) as JsonRpcResponse;
    const tools = (listToolsJson.result?.tools ?? []) as ToolDef[];
    const toolNames = tools.map((t) => t.name).sort();
    expect(toolNames).toEqual([...EXPECTED_TOOL_NAMES].sort());

    // Confirm no raw SQL or auth-secret/role mutation tools exist.
    for (const forbidden of [
      "query_sql",
      "execute_sql",
      "list_sessions",
      "list_accounts",
      "list_verifications",
      "update_user_role",
      "delete_user",
    ]) {
      expect(toolNames).not.toContain(forbidden);
    }

    // All destructive tools declare destructiveHint and require confirm: true.
    for (const name of DESTRUCTIVE_TOOLS) {
      const def = tools.find((t) => t.name === name);
      expect(def?.annotations?.destructiveHint).toBe(true);
      expect(def?.inputSchema?.required ?? []).toContain("confirm");
    }

    const listResourcesRes = await handler(
      makeMcpRequest({
        jsonrpc: "2.0",
        id: 3,
        method: "resources/list",
        params: {},
      }),
    );
    expect(listResourcesRes.status).toBe(200);
    const listResourcesJson = (await listResourcesRes.json()) as JsonRpcResponse;
    const uris = ((listResourcesJson.result?.resources ?? []) as Array<{ uri: string }>)
      .map((r) => r.uri)
      .sort();
    expect(uris).toEqual([
      "portfolio://bio",
      "portfolio://conventions",
      "portfolio://stats",
    ]);

    const readRes = await handler(
      makeMcpRequest({
        jsonrpc: "2.0",
        id: 4,
        method: "resources/read",
        params: { uri: "portfolio://conventions" },
      }),
    );
    expect(readRes.status).toBe(200);
    const readJson = (await readRes.json()) as JsonRpcResponse;
    const contents = (readJson.result?.contents ?? []) as Array<{ text: string }>;
    expect(contents[0]?.text ?? "").toContain("sanitizePostHtml");

    // Legacy stateless GET / DELETE return 405.
    const getRes = await handler(makeMcpRequest(undefined, { method: "GET" }));
    expect(getRes.status).toBe(405);
    const delRes = await handler(makeMcpRequest(undefined, { method: "DELETE" }));
    expect(delRes.status).toBe(405);
  });

  test("supports 2026-07-28 modern stateless protocol envelope", async () => {
    const fixtures = makeFixtures();
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: fixtures.deps,
    });

    const discoverRes = await handler(
      makeMcpRequest(
        {
          jsonrpc: "2.0",
          id: 1,
          method: "server/discover",
          params: modernParams(),
        },
        {
          headers: {
            "MCP-Protocol-Version": "2026-07-28",
            "Mcp-Method": "server/discover",
          },
          origin: ALLOWED_ORIGIN,
        },
      ),
    );
    expect(discoverRes.status).toBe(200);
    expect(discoverRes.headers.get("access-control-allow-origin")).toBe(
      ALLOWED_ORIGIN,
    );
    const discoverJson = (await discoverRes.json()) as JsonRpcResponse;
    expect(discoverJson.error).toBe(undefined);

    const callRes = await handler(
      makeMcpRequest(
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: modernParams({
            name: "get_portfolio_stats",
            arguments: {},
          }),
        },
        {
          headers: {
            "MCP-Protocol-Version": "2026-07-28",
            "Mcp-Method": "tools/call",
            "Mcp-Name": "get_portfolio_stats",
          },
        },
      ),
    );
    expect(callRes.status).toBe(200);
    const callJson = (await callRes.json()) as JsonRpcResponse;
    const payload = parseToolPayload(callJson);
    expect(payload.isError).toBe(false);
    expect((payload.data.posts as { total: number }).total).toBe(0);
  });
});

describe("MCP tool behaviors and guards", () => {
  test("creates posts, projects, and logs as drafts by default and allows explicit publish", async () => {
    const fixtures = makeFixtures();
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: fixtures.deps,
    });

    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await handler(
        makeMcpRequest({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      );
      return (await res.json()) as JsonRpcResponse;
    };

    const draftPost = parseToolPayload(
      await call("create_post", {
        title: "Draft Post",
        content: "<p>Hello world</p>",
      }),
    );
    expect(draftPost.isError).toBe(false);
    expect(draftPost.data.isPublished).toBe(false);
    expect(draftPost.data.publishedAt).toBeNull();

    const listExcerpt = parseToolPayload(await call("list_posts", {}));
    const firstSummary = (listExcerpt.data.items as Array<Record<string, unknown>>)[0];
    expect(firstSummary?.excerpt).toBe("Hello world");
    expect(firstSummary?.content).toBe(undefined);

    const listFull = parseToolPayload(
      await call("list_posts", { includeContent: true }),
    );
    const firstFull = (listFull.data.items as Array<Record<string, unknown>>)[0];
    expect(firstFull?.content).toBe("<p>Hello world</p>");

    const publishedLog = parseToolPayload(
      await call("create_log", {
        title: "Shipped MCP",
        content: "Added remote MCP server",
        category: "backend",
        isPublished: true,
      }),
    );
    expect(publishedLog.isError).toBe(false);
    expect(publishedLog.data.isPublished).toBe(true);

    const draftLog = parseToolPayload(
      await call("create_log", {
        title: "Draft Log",
        content: "Work in progress",
        category: "development",
      }),
    );
    expect(draftLog.data.isPublished).toBe(false);

    // Non-allowlisted project image host succeeds with a warning.
    const warnedProj = parseToolPayload(
      await call("create_project", {
        name: "Demo",
        description: "Demo desc",
        image: "https://images.example.com/cover.png",
      }),
    );
    expect(warnedProj.isError).toBe(false);
    expect((warnedProj.data.project as { isPublished: boolean }).isPublished).toBe(
      false,
    );
    expect((warnedProj.data.warnings as string[]).length).toBeGreaterThan(0);
    expect(fixtures.outbox.length).toBe(1);

    // javascript: URL is rejected.
    const badUrlRes = await call("create_project", {
      name: "Bad",
      description: "Bad desc",
      image: "https://res.cloudinary.com/demo/image/upload/v1/projects/a.png",
      websiteLink: "javascript:alert(1)",
    });
    expect(isToolFailure(badUrlRes)).toBe(true);
  });

  test("enforces confirm: true on destructive tools and allows deletion when confirmed", async () => {
    const fixtures = makeFixtures();
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: fixtures.deps,
    });

    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await handler(
        makeMcpRequest({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      );
      return (await res.json()) as JsonRpcResponse;
    };

    const created = parseToolPayload(
      await call("create_post", { title: "Temp", content: "<p>Temp</p>" }),
    );
    const id = String(created.data.id);

    const missingConfirm = await call("delete_post", { id });
    expect(isToolFailure(missingConfirm)).toBe(true);
    expect(fixtures.posts.length).toBe(1);

    const falseConfirm = await call("delete_post", { id, confirm: false });
    expect(isToolFailure(falseConfirm)).toBe(true);
    expect(fixtures.posts.length).toBe(1);

    const okDelete = parseToolPayload(
      await call("delete_post", { id, confirm: true }),
    );
    expect(okDelete.isError).toBe(false);
    expect(fixtures.posts.length).toBe(0);
  });

  test("enforces upload_image type, folder, and 2.5 MB decoded size limit", async () => {
    const fixtures = makeFixtures();
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: fixtures.deps,
    });

    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await handler(
        makeMcpRequest({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      );
      return (await res.json()) as JsonRpcResponse;
    };

    const svgPayload = parseToolPayload(
      await call("upload_image", {
        image: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
        folder: "projects",
      }),
    );
    expect(svgPayload.isError).toBe(true);

    const badFolder = await call("upload_image", {
      image: "data:image/png;base64,AAAA",
      folder: "secrets",
    });
    expect(isToolFailure(badFolder)).toBe(true);

    // Build a valid base64 payload just over 2.5 MB decoded (~3.35 MB base64).
    const oversizedBytes = MAX_MCP_IMAGE_UPLOAD_BYTES + 16;
    const oversizedB64 = Buffer.alloc(oversizedBytes, 1).toString("base64");
    const tooLarge = parseToolPayload(
      await call("upload_image", {
        image: `data:image/png;base64,${oversizedB64}`,
        folder: "projects",
      }),
    );
    expect(tooLarge.isError).toBe(true);
    expect(String((tooLarge.data.error as { message: string }).message)).toContain(
      "2.5 MB",
    );

    const okUpload = parseToolPayload(
      await call("upload_image", {
        image: "data:image/png;base64,AAAA",
        folder: "projects",
      }),
    );
    expect(okUpload.isError).toBe(false);
    expect(fixtures.uploadedImages.length).toBe(1);
  });

  test("handles guestbook admin resolution conflicts and moderation safely", async () => {
    const fixtures = makeFixtures();
    const handler = createMcpRouteHandler({
      getApiKey: () => TEST_API_KEY,
      getAllowedOrigins: () => new Set([ALLOWED_ORIGIN]),
      getProxyProvider: () => "vercel",
      serverDeps: fixtures.deps,
    });

    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await handler(
        makeMcpRequest({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      );
      return (await res.json()) as JsonRpcResponse;
    };

    const created = parseToolPayload(
      await call("create_guestbook_comment", { content: "Hi from MCP!" }),
    );
    expect(created.isError).toBe(false);
    expect(created.data.userId).toBe("admin-1");

    fixtures.setAdminResolveResult(
      err("CONFLICT", "Multiple admin users found; set ADMIN_EMAIL"),
    );
    const conflict = parseToolPayload(
      await call("create_guestbook_comment", { content: "Blocked" }),
    );
    expect(conflict.isError).toBe(true);
    expect((conflict.data.error as { code: string }).code).toBe("CONFLICT");

    const usersPayload = parseToolPayload(await call("list_users", {}));
    const userItem = (usersPayload.data.items as Array<Record<string, unknown>>)[0];
    expect(userItem?.email).toBe("admin@example.com");
    expect(userItem?.password).toBe(undefined);
    expect(userItem?.accessToken).toBe(undefined);

    // Non-admin authored comment cannot be edited via update_guestbook_comment.
    fixtures.comments.push({
      id: "comment-other",
      userId: "visitor-1",
      content: "Visitor note",
      createdAt: new Date("2026-12-19T00:00:00.000Z"),
    });
    fixtures.setAdminResolveResult(
      ok({
        id: "admin-1",
        name: "Baiq",
        email: "admin@example.com",
        image: null,
        role: "admin",
      }),
    );
    const forbiddenEdit = parseToolPayload(
      await call("update_guestbook_comment", {
        id: "comment-other",
        content: "Edited by admin",
      }),
    );
    expect(forbiddenEdit.isError).toBe(true);
    expect((forbiddenEdit.data.error as { code: string }).code).toBe(
      "FORBIDDEN",
    );

    // Missing admin user surfaces NOT_FOUND cleanly.
    fixtures.setAdminResolveResult(
      err("NOT_FOUND", "No admin user exists in the database yet."),
    );
    const missingAdmin = parseToolPayload(
      await call("create_guestbook_comment", { content: "Hi" }),
    );
    expect(missingAdmin.isError).toBe(true);
    expect((missingAdmin.data.error as { code: string }).code).toBe(
      "NOT_FOUND",
    );
  });
});

describe("Service helpers and sanitization", () => {
  test("escapeLikePattern escapes backslash, percent, and underscore", () => {
    expect(escapeLikePattern("100%_done\\now")).toBe("100\\%\\_done\\\\now");
  });

  test("getProjectImageWarnings flags untrusted hosts and allows next/image hosts", () => {
    expect(
      getProjectImageWarnings(
        "https://res.cloudinary.com/demo/image/upload/v1/projects/a.png",
      ),
    ).toEqual([]);
    expect(
      getProjectImageWarnings("https://ia800100.us.archive.org/item/cover.jpg"),
    ).toEqual([]);
    expect(
      getProjectImageWarnings("http://res.cloudinary.com/demo/image.png").length,
    ).toBeGreaterThan(0);
    expect(
      getProjectImageWarnings("https://example.com/cover.png").length,
    ).toBeGreaterThan(0);
  });

  test("createPost sanitizes HTML and rejects empty-after-sanitization content", async () => {
    const inserted: Array<Record<string, unknown>> = [];
    const fakeDb = {
      insert: () => ({
        values: (vals: Record<string, unknown>) => {
          inserted.push(vals);
          return {
            returning: async () => [
              {
                id: "post-1",
                ...vals,
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ],
          };
        },
      }),
    } as unknown as Parameters<typeof createPost>[1];

    const rejected = await createPost(
      { title: "XSS", content: "<script>alert(1)</script>" },
      fakeDb,
    );
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.code).toBe("BAD_REQUEST");
    }

    const okResult = await createPost(
      {
        title: "Clean",
        content: '<p>Hi</p><script>alert(1)</script><img src="http://bad.com/x.png">',
      },
      fakeDb,
    );
    expect(okResult.ok).toBe(true);
    const sanitized = String(inserted[0]?.content ?? "");
    expect(sanitized).toContain("<p>Hi</p>");
    expect(sanitized).not.toContain("<script");
    expect(sanitized).not.toContain("alert(1)");
    expect(sanitized).not.toContain("http://bad.com");
    expect(inserted[0]?.isPublished).toBe(false);
  });

  test("updateBio rejects invalid avatar URL and strips img tags from bio HTML", async () => {
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      }),
      insert: () => ({
        values: (vals: Record<string, unknown>) => ({
          onConflictDoUpdate: () => ({
            returning: async () => [
              { ...vals, createdAt: new Date(), updatedAt: new Date() },
            ],
          }),
        }),
      }),
    } as unknown as Parameters<typeof updateBio>[1];

    const badAvatar = await updateBio(
      { avatar: "https://evil.example/avatar.png" },
      fakeDb,
    );
    expect(badAvatar.ok).toBe(false);

    const sanitizedBio = await updateBio(
      { content: '<p>Hello</p><img src="https://res.cloudinary.com/x/y.png">' },
      fakeDb,
    );
    expect(sanitizedBio.ok).toBe(true);
    if (sanitizedBio.ok) {
      expect(sanitizedBio.data.content).toBe("<p>Hello</p>");
    }
  });

  test("project service invokes cv-site sync on create/update/delete and Cloudinary cleanup on delete", async () => {
    const syncCalls: Array<{ action: string; id: string }> = [];
    const cleanupCalls: Array<{ id: string; image: string }> = [];
    const baseRow: ProjectRow = {
      id: "proj-1",
      name: "Site",
      description: "Portfolio",
      image: "https://res.cloudinary.com/demo/image/upload/v1/projects/cover.png",
      websiteLink: null,
      githubLink: null,
      youtubeLink: null,
      isPinned: false,
      isPublished: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const fakeDb = {
      insert: () => ({
        values: () => ({
          returning: async () => [baseRow],
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ ...baseRow, name: "Site v2" }],
          }),
        }),
      }),
      delete: () => ({
        where: () => ({
          returning: async () => [baseRow],
        }),
      }),
    } as unknown as Parameters<typeof createProject>[1];

    const hooks = {
      syncProject: async (action: "upsert" | "delete", payload: unknown) => {
        syncCalls.push({
          action,
          id:
            typeof payload === "string"
              ? payload
              : (payload as { id: string }).id,
        });
      },
      cleanupImage: async (projectId: string, imageUrl: string) => {
        cleanupCalls.push({ id: projectId, image: imageUrl });
      },
    };

    const created = await createProject(
      { name: "Site", description: "Portfolio", image: baseRow.image },
      fakeDb,
      hooks,
    );
    expect(created.ok).toBe(true);

    const updated = await updateProject(
      "proj-1",
      { name: "Site v2" },
      fakeDb,
      hooks,
    );
    expect(updated.ok).toBe(true);

    const deleted = await deleteProject("proj-1", fakeDb, hooks);
    expect(deleted.ok).toBe(true);

    expect(syncCalls).toEqual([
      { action: "upsert", id: "proj-1" },
      { action: "upsert", id: "proj-1" },
      { action: "delete", id: "proj-1" },
    ]);
    expect(cleanupCalls).toEqual([{ id: "proj-1", image: baseRow.image }]);
  });
});
