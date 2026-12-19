import { Elysia } from "elysia";
import { swagger } from "@elysiajs/swagger";
import { cors } from "@elysiajs/cors";
import { env } from "@/env";
import { MAX_RAW_BODY_BYTES } from "@/server/chat/config";
import { guestbookRouter } from "./routers/guestbook";
import { logsRouter } from "./routers/logs";
import { postsRouter } from "./routers/posts";
import { projectsRouter } from "./routers/projects";
import { spotifyRouter } from "./routers/spotify";
import { cloudinaryRouter } from "./routers/cloudinary";
import { bioRouter } from "./routers/bio";
import { chatRouter } from "./routers/chat";
import {
  allowedOrigins,
  buildAllowedOrigins,
  getHeaderOrigin,
  isAllowedOrigin,
} from "./origin";

export { buildAllowedOrigins, isAllowedOrigin };

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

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
            {
              name: "Chat",
              description: "Portfolio owner Q&A chatbot",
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
      exposeHeaders: ["Retry-After"],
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

    const pathname = new URL(request.url).pathname;
    if (
      (pathname === "/api/chat" || pathname === "/api/chat/") &&
      request.method.toUpperCase() === "POST"
    ) {
      const rawLength = request.headers.get("content-length");
      if (rawLength) {
        const parsedLength = Number.parseInt(rawLength, 10);
        if (
          Number.isFinite(parsedLength) &&
          parsedLength > MAX_RAW_BODY_BYTES
        ) {
          return new Response(
            JSON.stringify({ message: "Request payload too large." }),
            {
              status: 413,
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
              },
            },
          );
        }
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
  .use(bioRouter)
  .use(chatRouter);

export type App = typeof app;
