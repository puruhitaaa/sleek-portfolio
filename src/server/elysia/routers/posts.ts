import { Elysia, t } from "elysia";
import {
  createPost,
  deletePost,
  getPostById,
  listPosts,
  togglePostPin,
  togglePostPublish,
  updatePost,
} from "@/server/services/posts";
import { authPlugin, isUserAdmin } from "../context";
import { mapServiceError } from "../utils/service-error";

export const postsRouter = new Elysia({ prefix: "/posts" })
  .use(authPlugin)
  .get(
    "/",
    async ({ db, query, user, set }) => {
      set.headers["cache-control"] = "no-store";
      const canViewUnpublished = isUserAdmin(user);

      const result = await listPosts(
        {
          limit: query.limit ? Number(query.limit) : 10,
          cursor: query.cursor,
          sort: query.sort ?? "newest",
          status: canViewUnpublished ? "all" : "published",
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
        limit: t.Optional(t.Numeric({ default: 10, minimum: 1, maximum: 100 })),
        cursor: t.Optional(t.String({ maxLength: 64 })),
        sort: t.Optional(
          t.Union([t.Literal("newest"), t.Literal("oldest")], {
            default: "newest",
          }),
        ),
      }),
    },
  )
  .get(
    "/:id",
    async ({ db, params, user, set }) => {
      set.headers["cache-control"] = "no-store";

      const result = await getPostById(
        params.id,
        { includeUnpublished: isUserAdmin(user) },
        db,
      );

      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  )
  .post(
    "/",
    async ({ db, body }) => {
      const result = await createPost(
        {
          title: body.title,
          content: body.content,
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
      rateLimit: { key: "posts:mutate", limit: 30, windowMs: 60_000 },
      body: t.Object({
        title: t.String({ minLength: 1, maxLength: 200 }),
        content: t.String({ minLength: 1, maxLength: 100_000 }),
      }),
    },
  )
  .put(
    "/:id",
    async ({ db, params, body }) => {
      const result = await updatePost(
        params.id,
        {
          title: body.title,
          content: body.content,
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
      rateLimit: { key: "posts:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
      body: t.Object({
        title: t.String({ minLength: 1, maxLength: 200 }),
        content: t.String({ minLength: 1, maxLength: 100_000 }),
      }),
    },
  )
  .patch(
    "/:id/pin",
    async ({ db, params }) => {
      const result = await togglePostPin(params.id, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "posts:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  )
  .patch(
    "/:id/publish",
    async ({ db, params }) => {
      const result = await togglePostPublish(params.id, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "posts:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  )
  .delete(
    "/:id",
    async ({ db, params }) => {
      const result = await deletePost(params.id, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "posts:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  );
