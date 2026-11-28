import { Elysia, status, t } from "elysia";
import { and, asc, desc, eq, gt, lt, or } from "drizzle-orm";
import { sanitizePostHtml } from "@/lib/security";
import { posts } from "@/server/db/schema";
import { authPlugin, isUserAdmin } from "../context";

export const postsRouter = new Elysia({ prefix: "/posts" })
  .use(authPlugin)
  .get(
    "/",
    async ({ db, query, user }) => {
      const limit = query.limit
        ? Math.min(Math.max(Number(query.limit), 1), 100)
        : 10;
      const { cursor, sort = "newest" } = query;

      const canViewUnpublished = isUserAdmin(user);
      const filters = [];

      if (!canViewUnpublished) {
        filters.push(eq(posts.isPublished, true));
      }

      if (cursor) {
        const cursorWhere = canViewUnpublished
          ? eq(posts.id, cursor)
          : and(eq(posts.id, cursor), eq(posts.isPublished, true));

        const cursorPost = await db
          .select({
            id: posts.id,
            createdAt: posts.createdAt,
            isPinned: posts.isPinned,
          })
          .from(posts)
          .where(cursorWhere)
          .limit(1)
          .then((res) => res[0]);

        if (cursorPost) {
          const {
            createdAt: cCreatedAt,
            isPinned: cPinned,
            id: cId,
          } = cursorPost;

          if (sort === "oldest") {
            const cursorCondition = cPinned
              ? or(
                  and(
                    eq(posts.isPinned, true),
                    or(
                      gt(posts.createdAt, cCreatedAt),
                      and(
                        eq(posts.createdAt, cCreatedAt),
                        gt(posts.id, cId),
                      ),
                    ),
                  ),
                  eq(posts.isPinned, false),
                )
              : and(
                  eq(posts.isPinned, false),
                  or(
                    gt(posts.createdAt, cCreatedAt),
                    and(eq(posts.createdAt, cCreatedAt), gt(posts.id, cId)),
                  ),
                );
            filters.push(cursorCondition);
          } else {
            const cursorCondition = cPinned
              ? or(
                  and(
                    eq(posts.isPinned, true),
                    or(
                      lt(posts.createdAt, cCreatedAt),
                      and(
                        eq(posts.createdAt, cCreatedAt),
                        lt(posts.id, cId),
                      ),
                    ),
                  ),
                  eq(posts.isPinned, false),
                )
              : and(
                  eq(posts.isPinned, false),
                  or(
                    lt(posts.createdAt, cCreatedAt),
                    and(eq(posts.createdAt, cCreatedAt), lt(posts.id, cId)),
                  ),
                );
            filters.push(cursorCondition);
          }
        }
      }

      const sortOrder =
        sort === "oldest"
          ? [desc(posts.isPinned), asc(posts.createdAt), asc(posts.id)]
          : [desc(posts.isPinned), desc(posts.createdAt), desc(posts.id)];

      const items = await db
        .select()
        .from(posts)
        .where(filters.length ? and(...filters) : undefined)
        .orderBy(...sortOrder)
        .limit(limit + 1);

      let nextCursor: string | undefined = undefined;
      if (items.length > limit) {
        items.pop();
        const lastItem = items[items.length - 1];
        nextCursor = lastItem?.id;
      }

      return { items, nextCursor };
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
    async ({ db, params, user }) => {
      const { id } = params;

      const post = await db
        .select()
        .from(posts)
        .where(eq(posts.id, id))
        .limit(1)
        .then((res) => res[0]);

      if (!post || (!post.isPublished && !isUserAdmin(user))) {
        return status(404, { message: "Post not found" });
      }

      return post;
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
      const sanitizedContent = sanitizePostHtml(body.content);
      if (!sanitizedContent.trim()) {
        return status(400, { message: "Content cannot be empty" });
      }

      const [post] = await db
        .insert(posts)
        .values({
          title: body.title,
          content: sanitizedContent,
          isPublished: true,
        })
        .returning();

      return post;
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
      const { id } = params;

      const existingPost = await db
        .select()
        .from(posts)
        .where(eq(posts.id, id))
        .limit(1)
        .then((res) => res[0]);

      if (!existingPost) {
        return status(404, { message: "Post not found" });
      }

      const sanitizedContent = sanitizePostHtml(body.content);
      if (!sanitizedContent.trim()) {
        return status(400, { message: "Content cannot be empty" });
      }

      const [updatedPost] = await db
        .update(posts)
        .set({
          title: body.title,
          content: sanitizedContent,
          updatedAt: new Date(),
        })
        .where(eq(posts.id, id))
        .returning();

      return updatedPost;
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
      const { id } = params;

      const post = await db
        .select({ isPinned: posts.isPinned })
        .from(posts)
        .where(eq(posts.id, id))
        .then((res) => res[0]);

      if (!post) {
        return status(404, { message: "Post not found" });
      }

      const [updatedPost] = await db
        .update(posts)
        .set({
          isPinned: !post.isPinned,
          updatedAt: new Date(),
        })
        .where(eq(posts.id, id))
        .returning();

      return updatedPost;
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
      const { id } = params;

      const [deletedPost] = await db
        .delete(posts)
        .where(eq(posts.id, id))
        .returning();

      if (!deletedPost) {
        return status(404, { message: "Post not found" });
      }

      return { success: true };
    },
    {
      isAdmin: true,
      rateLimit: { key: "posts:mutate", limit: 30, windowMs: 60_000 },
      params: t.Object({
        id: t.String({ minLength: 1, maxLength: 64 }),
      }),
    },
  );
