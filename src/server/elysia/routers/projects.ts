import { Elysia, t } from "elysia";
import {
  createProject,
  deleteProject,
  listProjects,
  toggleProjectPin,
  toggleProjectPublish,
  updateProject,
} from "@/server/services/projects";
import { authPlugin, isUserAdmin } from "../context";
import { mapServiceError } from "../utils/service-error";

export const projectsRouter = new Elysia({ prefix: "/projects" })
  .use(authPlugin)
  .get(
    "/",
    async ({ db, query, user, set }) => {
      set.headers["cache-control"] = "no-store";
      const canViewUnpublished = isUserAdmin(user);

      const result = await listProjects(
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
  .post(
    "/",
    async ({ db, body }) => {
      const result = await createProject(
        {
          ...body,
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
      rateLimit: { key: "projects:mutate", limit: 30, windowMs: 60_000 },
      body: t.Object({
        name: t.String({ minLength: 1, maxLength: 150 }),
        description: t.String({ minLength: 1, maxLength: 2000 }),
        image: t.String({ format: "uri", maxLength: 2048 }),
        websiteLink: t.Optional(
          t.Nullable(t.String({ format: "uri", maxLength: 2048 })),
        ),
        githubLink: t.Optional(
          t.Nullable(t.String({ format: "uri", maxLength: 2048 })),
        ),
        youtubeLink: t.Optional(
          t.Nullable(t.String({ format: "uri", maxLength: 2048 })),
        ),
      }),
    },
  )
  .put(
    "/:id",
    async ({ db, params, body }) => {
      const { imageUrl: _imageUrl, ...updateData } = body;
      const result = await updateProject(params.id, updateData, db);

      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "projects:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
      body: t.Object({
        name: t.String({ minLength: 1, maxLength: 150 }),
        description: t.String({ minLength: 1, maxLength: 2000 }),
        image: t.String({ format: "uri", maxLength: 2048 }),
        imageUrl: t.Optional(t.String({ format: "uri", maxLength: 2048 })),
        websiteLink: t.Optional(
          t.Nullable(t.String({ format: "uri", maxLength: 2048 })),
        ),
        githubLink: t.Optional(
          t.Nullable(t.String({ format: "uri", maxLength: 2048 })),
        ),
        youtubeLink: t.Optional(
          t.Nullable(t.String({ format: "uri", maxLength: 2048 })),
        ),
      }),
    },
  )
  .patch(
    "/:id/pin",
    async ({ db, params }) => {
      const result = await toggleProjectPin(params.id, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "projects:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  )
  .patch(
    "/:id/publish",
    async ({ db, params }) => {
      const result = await toggleProjectPublish(params.id, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "projects:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  )
  .delete(
    "/:id",
    async ({ db, params }) => {
      const result = await deleteProject(params.id, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "projects:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
      body: t.Optional(
        t.Object({
          imageUrl: t.Optional(t.String({ maxLength: 2048 })),
        }),
      ),
    },
  );
