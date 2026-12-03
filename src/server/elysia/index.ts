import { Elysia } from "elysia";
import { swagger } from "@elysiajs/swagger";
import { cors } from "@elysiajs/cors";
import { env } from "@/env";
import { parseOriginList } from "@/lib/security";
import { guestbookRouter } from "./routers/guestbook";
import { logsRouter } from "./routers/logs";
import { postsRouter } from "./routers/posts";
import { projectsRouter } from "./routers/projects";
import { spotifyRouter } from "./routers/spotify";
import { cloudinaryRouter } from "./routers/cloudinary";
import { bioRouter } from "./routers/bio";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function buildAllowedOrigins(): Set<string> {
  return new Set<string>([
    ...parseOriginList(env.NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT),
    ...parseOriginList(env.NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION),
    ...parseOriginList(env.NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT),
    ...parseOriginList(env.NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION),
    ...parseOriginList(env.CORS_ALLOWED_ORIGINS),
  ]);
}

function getHeaderOrigin(value: string | null): string | null {
  if (!value || value === "null") return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

const allowedOrigins = buildAllowedOrigins();

const swaggerPlugin =
  env.NODE_ENV !== "production"
    ? swagger({
        path: "/swagger",
        documentation: {
          info: {
            title: "Personal Portfolio API",
            version: "1.0.0",
            description:
              "ElysiaJS Backend API for Portfolio, Blog, Guestbook, and Projects",
          },
          tags: [
            {
              name: "Guestbook",
              description: "Guestbook comments and reactions",
            },
            { name: "Posts", description: "Blog posts and articles" },
            { name: "Projects", description: "Portfolio projects showcase" },
            { name: "Logs", description: "Development and activity logs" },
            {
              name: "Spotify",
              description: "Now playing music widget (ListenBrainz)",
            },
            {
              name: "Cloudinary",
              description: "Image upload and management",
            },
            {
              name: "Bio",
              description: "Biography and introduction content",
            },
          ],
        },
      })
    : new Elysia({ name: "swagger-disabled" });

function forbiddenResponse(message: string): Response {
  return new Response(JSON.stringify({ message }), {
    status: 403,
    headers: { "Content-Type": "application/json" },
  });
}

export const app = new Elysia({ prefix: "/api" })
  .use(
    cors({
      origin: (request) => {
        const origin = request.headers.get("origin");
        return Boolean(origin && allowedOrigins.has(origin));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  )
  .onRequest(({ request }) => {
    if (!STATE_CHANGING_METHODS.has(request.method.toUpperCase())) {
      return;
    }

    const originHeader = request.headers.get("origin");
    if (originHeader !== null) {
      const origin = getHeaderOrigin(originHeader);
      if (!origin || !allowedOrigins.has(origin)) {
        return forbiddenResponse("Forbidden: Untrusted origin");
      }
      return;
    }

    const fetchSite = request.headers.get("sec-fetch-site");
    if (fetchSite === "cross-site") {
      return forbiddenResponse("Forbidden: Cross-site request blocked");
    }

    const refererHeader = request.headers.get("referer");
    if (refererHeader !== null) {
      const refererOrigin = getHeaderOrigin(refererHeader);
      if (!refererOrigin || !allowedOrigins.has(refererOrigin)) {
        return forbiddenResponse("Forbidden: Untrusted referer");
      }
    }
  })
  .use(swaggerPlugin)
  .use(guestbookRouter)
  .use(logsRouter)
  .use(postsRouter)
  .use(projectsRouter)
  .use(spotifyRouter)
  .use(cloudinaryRouter)
  .use(bioRouter);

export type App = typeof app;
