import { Elysia, t } from "elysia";
import {
  createLog,
  deleteLog,
  listLogs,
  toggleLogPublish,
  updateLog,
} from "@/server/services/logs";
import { authPlugin, isUserAdmin } from "../context";
import { mapServiceError } from "../utils/service-error";

export const logsRouter = new Elysia({ prefix: "/logs" })
  .use(authPlugin)
  .get(
    "/",
    async ({ db, query, user, set }) => {
      set.headers["cache-control"] = "no-store";
      const canViewUnpublished = isUserAdmin(user);
      const published = query.published ?? "published";

      const result = await listLogs(
        {
          limit: query.limit ? Number(query.limit) : 6,
          cursor: query.cursor,
          category: query.category,
          status: canViewUnpublished && published === "all" ? "all" : "published",
          sort: query.sort ?? "newest",
          includeUnpublished: canViewUnpublished,
        },
        db,
      );

      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      query: t.Object({
        limit: t.Optional(t.Numeric({ default: 6, minimum: 1, maximum: 100 })),
        cursor: t.Optional(t.String({ maxLength: 64 })),
        category: t.Optional(t.String({ maxLength: 50 })),
        published: t.Optional(
          t.Union([t.Literal("all"), t.Literal("published")], {
            default: "published",
          }),
        ),
        sort: t.Optional(
          t.Union([t.Literal("newest"), t.Literal("oldest")], {
            default: "newest",
          }),
        ),
      }),
    },
  )
  .post(
    "/",
    async ({ db, body }) => {
      const result = await createLog(
        {
          title: body.title,
          content: body.content,
          category: body.category,
          isPublished: true,
        },
        db,
      );

      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "logs:mutate", limit: 30, windowMs: 60_000 },
      body: t.Object({
        title: t.String({ minLength: 1, maxLength: 200 }),
        content: t.String({ minLength: 1, maxLength: 10_000 }),
        category: t.String({ minLength: 1, maxLength: 50 }),
      }),
    },
  )
  .put(
    "/:id",
    async ({ db, params, body }) => {
      const result = await updateLog(params.id, body, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "logs:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
      body: t.Object({
        title: t.String({ minLength: 1, maxLength: 200 }),
        content: t.String({ minLength: 1, maxLength: 10_000 }),
        category: t.String({ minLength: 1, maxLength: 50 }),
      }),
    },
  )
  .patch(
    "/:id/publish",
    async ({ db, params }) => {
      const result = await toggleLogPublish(params.id, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "logs:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  )
  .delete(
    "/:id",
    async ({ db, params }) => {
      const result = await deleteLog(params.id, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "logs:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  );
