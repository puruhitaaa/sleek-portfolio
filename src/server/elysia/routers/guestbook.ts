import { Elysia, t } from "elysia";
import {
  createComment,
  deleteComment,
  listComments,
  updateComment,
} from "@/server/services/guestbook";
import { authPlugin, isUserAdmin } from "../context";
import { mapServiceError } from "../utils/service-error";

export const guestbookRouter = new Elysia({ prefix: "/guestbook" })
  .use(authPlugin)
  .get(
    "/",
    async ({ db, query }) => {
      const result = await listComments(
        {
          limit: query.limit ? Number(query.limit) : 10,
          cursor: query.cursor,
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
      }),
    },
  )
  .post(
    "/",
    async ({ db, user, body }) => {
      const result = await createComment(
        {
          userId: user!.id,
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
      isAuth: true,
      rateLimit: { key: "guestbook:create", limit: 5, windowMs: 60_000 },
      body: t.Object({
        content: t.String({ minLength: 1, maxLength: 1000 }),
      }),
    },
  )
  .put(
    "/:id",
    async ({ db, user, params, body }) => {
      const result = await updateComment(
        {
          id: params.id,
          userId: user!.id,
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
      isAuth: true,
      rateLimit: { key: "guestbook:update", limit: 10, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
      body: t.Object({
        content: t.String({ minLength: 1, maxLength: 1000 }),
      }),
    },
  )
  .delete(
    "/:id",
    async ({ db, user, params }) => {
      const result = await deleteComment(
        {
          id: params.id,
          userId: user!.id,
          isAdmin: isUserAdmin(user),
        },
        db,
      );

      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAuth: true,
      rateLimit: { key: "guestbook:delete", limit: 20, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  );
