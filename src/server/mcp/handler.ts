import {
  createMcpHandler,
  isJsonContentType,
  isLegacyRequest,
  WebStandardStreamableHTTPServerTransport,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { env } from "@/env";
import type { TrustedProxyProvider } from "@/lib/ratelimit";
import { allowedOrigins as defaultAllowedOrigins } from "@/server/elysia/origin";
import {
  checkMcpRequestRateLimit,
  getMcpAuthLockoutRetryAfter,
  getMcpRateLimitIp,
  MIN_MCP_API_KEY_LENGTH,
  recordMcpAuthFailure,
  validateMcpOrigin,
  verifyBearerSecret,
} from "./auth";
import { createPortfolioMcpServer, type McpServerDeps } from "./server";

const MAX_MCP_REQUEST_BODY_BYTES = 4 * 1024 * 1024;
const ALLOWED_METHODS = "GET, POST, DELETE, OPTIONS";
const ALLOWED_CORS_HEADERS =
  "Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Accept, Last-Event-ID";
const EXPOSED_CORS_HEADERS = "Retry-After, Mcp-Session-Id";

export interface McpRouteHandlerDeps {
  getApiKey?: () => string | undefined;
  getAllowedOrigins?: () => Set<string>;
  getProxyProvider?: () => TrustedProxyProvider;
  serverDeps?: McpServerDeps;
}

function appendVary(headers: Headers, tokens: string[]): void {
  const existing = headers.get("vary");
  const values = new Set(
    existing
      ? existing
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean)
      : [],
  );
  for (const token of tokens) {
    values.add(token);
  }
  headers.set("Vary", Array.from(values).join(", "));
}

function applyCorsHeaders(headers: Headers, origin: string | null): void {
  if (!origin) return;
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
  headers.set("Access-Control-Allow-Headers", ALLOWED_CORS_HEADERS);
  headers.set("Access-Control-Expose-Headers", EXPOSED_CORS_HEADERS);
}

function jsonErrorResponse(
  status: number,
  message: string,
  options: {
    origin?: string | null;
    extraHeaders?: Record<string, string>;
    vary?: string[];
  } = {},
): Response {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    ...options.extraHeaders,
  });
  appendVary(headers, options.vary ?? ["Authorization", "Origin"]);
  applyCorsHeaders(headers, options.origin ?? null);
  return new Response(JSON.stringify({ error: message }), { status, headers });
}

function decorateMcpResponse(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  appendVary(headers, ["Authorization", "Origin"]);
  applyCorsHeaders(headers, origin);

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function createMcpRouteHandler(deps: McpRouteHandlerDeps = {}) {
  const getApiKey = deps.getApiKey ?? (() => env.MCP_API_KEY);
  const getAllowedOrigins =
    deps.getAllowedOrigins ?? (() => defaultAllowedOrigins);
  const getProxyProvider =
    deps.getProxyProvider ?? (() => env.TRUSTED_PROXY_PROVIDER);

  const modernHandler = createMcpHandler(
    () => createPortfolioMcpServer(deps.serverDeps),
    {
      legacy: "reject",
      responseMode: "auto",
      maxRequestBodySize: MAX_MCP_REQUEST_BODY_BYTES,
      onerror: (error) => {
        console.error("[mcp] handler error:", error.message);
      },
    },
  );

  async function handleLegacyRequest(
    request: Request,
    authInfo: AuthInfo,
  ): Promise<Response> {
    if (request.method.toUpperCase() !== "POST") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Method not allowed." },
          id: null,
        }),
        {
          status: 405,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    const server = createPortfolioMcpServer(deps.serverDeps);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      maxRequestBodySize: MAX_MCP_REQUEST_BODY_BYTES,
    });

    try {
      await server.connect(transport);
      return await transport.handleRequest(request, { authInfo });
    } finally {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  }

  return async function handleMcpRequest(request: Request): Promise<Response> {
    const originCheck = validateMcpOrigin(request, getAllowedOrigins());
    if (!originCheck.allowed) {
      return jsonErrorResponse(403, originCheck.reason, {
        vary: ["Origin"],
      });
    }

    if (request.method.toUpperCase() === "OPTIONS") {
      const headers = new Headers({
        "Cache-Control": "no-store",
        Allow: ALLOWED_METHODS,
      });
      appendVary(headers, ["Origin"]);
      if (originCheck.origin) {
        applyCorsHeaders(headers, originCheck.origin);
        headers.set("Access-Control-Max-Age", "86400");
      }
      return new Response(null, { status: 204, headers });
    }

    const expectedKey = getApiKey();
    if (!expectedKey || expectedKey.length < MIN_MCP_API_KEY_LENGTH) {
      return jsonErrorResponse(
        503,
        "MCP server is disabled because MCP_API_KEY is not configured.",
        { origin: originCheck.origin },
      );
    }

    const clientIp = getMcpRateLimitIp(request, getProxyProvider());
    const lockoutRetryAfter = getMcpAuthLockoutRetryAfter(clientIp);
    if (lockoutRetryAfter !== null) {
      return jsonErrorResponse(
        429,
        "Too many failed authentication attempts. Please try again later.",
        {
          origin: originCheck.origin,
          extraHeaders: { "Retry-After": String(lockoutRetryAfter) },
        },
      );
    }

    const authResult = verifyBearerSecret(
      request.headers.get("authorization"),
      expectedKey,
    );

    if (authResult === "unconfigured") {
      return jsonErrorResponse(
        503,
        "MCP server is disabled because MCP_API_KEY is not configured.",
        { origin: originCheck.origin },
      );
    }

    if (authResult === "invalid") {
      const failure = recordMcpAuthFailure(clientIp);
      if (failure.limited) {
        return jsonErrorResponse(
          429,
          "Too many failed authentication attempts. Please try again later.",
          {
            origin: originCheck.origin,
            extraHeaders: { "Retry-After": String(failure.retryAfterSeconds) },
          },
        );
      }
      return jsonErrorResponse(401, "Unauthorized", {
        origin: originCheck.origin,
        extraHeaders: {
          "WWW-Authenticate": 'Bearer realm="portfolio-mcp"',
        },
      });
    }

    const reqLimit = checkMcpRequestRateLimit(clientIp);
    if (!reqLimit.allowed) {
      return jsonErrorResponse(429, "Too many requests. Please try again later.", {
        origin: originCheck.origin,
        extraHeaders: { "Retry-After": String(reqLimit.retryAfterSeconds) },
      });
    }

    const authInfo: AuthInfo = {
      token: "mcp-admin",
      clientId: "portfolio-mcp-admin",
      scopes: ["admin"],
    };

    if (
      request.method.toUpperCase() === "POST" &&
      !isJsonContentType(request.headers.get("content-type"))
    ) {
      return jsonErrorResponse(
        415,
        "Unsupported Media Type: Content-Type must be application/json",
        { origin: originCheck.origin },
      );
    }

    const legacy = await isLegacyRequest(request, undefined, {
      maxRequestBodySize: MAX_MCP_REQUEST_BODY_BYTES,
    });
    const response = legacy
      ? await handleLegacyRequest(request, authInfo)
      : await modernHandler.fetch(request, { authInfo });

    return decorateMcpResponse(response, originCheck.origin);
  };
}
