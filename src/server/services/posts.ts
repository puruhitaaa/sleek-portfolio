import { and, eq, ilike, or } from "drizzle-orm";
import { sanitizePostHtml } from "@/lib/security";
import { db as defaultDb } from "@/server/db";
import { posts } from "@/server/db/schema";
import { buildPinnedPagination } from "@/server/elysia/utils/pinned-pagination";
import {
  clampExcerpt,
  err,
  escapeLikePattern,
  htmlToPlainText,
  isDraftCondition,
  ok,
  type DbClient,
  type ServiceResult,
} from "./types";

export type PublishStatusFilter = "all" | "published" | "draft";
export type SortOrder = "newest" | "oldest";

export type PostRow = typeof posts.$inferSelect;

export interface PostSummary extends Omit<PostRow, "content"> {
  excerpt: string;
}

export interface ListPostsInput {
  limit?: number;
  cursor?: string;
  sort?: SortOrder;
  status?: PublishStatusFilter;
  pinned?: boolean;
  search?: string;
  includeUnpublished?: boolean;
}

export async function listPosts(
  input: ListPostsInput,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<{ items: PostRow[]; nextCursor: string | undefined }>> {
  const limit = Math.min(Math.max(input.limit ?? 10, 1), 100);
  const sort: SortOrder = input.sort ?? "newest";
  const allowUnpublished = Boolean(input.includeUnpublished);
  const effectiveStatus: PublishStatusFilter = allowUnpublished
    ? (input.status ?? "all")
    : "published";

  const filters = [];

  if (effectiveStatus === "published") {
    filters.push(eq(posts.isPublished, true));
  } else if (effectiveStatus === "draft") {
    filters.push(isDraftCondition(posts.isPublished));
  }

  if (input.pinned !== undefined) {
    filters.push(eq(posts.isPinned, input.pinned));
  }

  const trimmedSearch = input.search?.trim();
  if (trimmedSearch) {
    const pattern = `%${escapeLikePattern(trimmedSearch)}%`;
    filters.push(or(ilike(posts.title, pattern), ilike(posts.content, pattern)));
  }

  let cursorPost:
    | { id: string; createdAt: Date; isPinned: boolean | null }
    | undefined;

  if (input.cursor) {
    const cursorWhere = allowUnpublished
      ? eq(posts.id, input.cursor)
      : and(eq(posts.id, input.cursor), eq(posts.isPublished, true));

    cursorPost = await dbClient
      .select({
        id: posts.id,
        createdAt: posts.createdAt,
        isPinned: posts.isPinned,
      })
      .from(posts)
      .where(cursorWhere)
      .limit(1)
      .then((res) => res[0]);
  }

  const { sortOrder, cursorCondition } = buildPinnedPagination(
    {
      id: posts.id,
      createdAt: posts.createdAt,
      isPinned: posts.isPinned,
    },
    sort,
    cursorPost,
  );

  if (cursorCondition) {
    filters.push(cursorCondition);
  }

  const items = await dbClient
    .select()
    .from(posts)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(...sortOrder)
    .limit(limit + 1);

  let nextCursor: string | undefined;
  if (items.length > limit) {
    items.pop();
    nextCursor = items[items.length - 1]?.id;
  }

  return ok({ items, nextCursor });
}

export function toPostSummary(post: PostRow): PostSummary {
  const { content, ...rest } = post;
  return {
    ...rest,
    excerpt: clampExcerpt(htmlToPlainText(content), 240),
  };
}

export async function getPostById(
  id: string,
  options: { includeUnpublished?: boolean } = {},
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<PostRow>> {
  const post = await dbClient
    .select()
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1)
    .then((res) => res[0]);

  if (!post || (!post.isPublished && !options.includeUnpublished)) {
    return err("NOT_FOUND", "Post not found");
  }

  return ok(post);
}

export interface CreatePostInput {
  title: string;
  content: string;
  isPublished?: boolean;
  isPinned?: boolean;
  publishedAt?: Date | null;
}

export async function createPost(
  input: CreatePostInput,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<PostRow>> {
  const sanitizedContent = sanitizePostHtml(input.content);
  if (!sanitizedContent.trim()) {
    return err("BAD_REQUEST", "Content cannot be empty");
  }

  const isPublished = input.isPublished ?? false;
  const publishedAt =
    input.publishedAt !== undefined
      ? input.publishedAt
      : isPublished
        ? new Date()
        : null;

  const [post] = await dbClient
    .insert(posts)
    .values({
      title: input.title,
      content: sanitizedContent,
      isPublished,
      isPinned: input.isPinned ?? false,
      publishedAt,
    })
    .returning();

  if (!post) {
    return err("UPSTREAM_ERROR", "Failed to create post");
  }

  return ok(post);
}

export interface UpdatePostInput {
  title?: string;
  content?: string;
  isPublished?: boolean;
  isPinned?: boolean;
  publishedAt?: Date | null;
}

export async function updatePost(
  id: string,
  input: UpdatePostInput,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<PostRow>> {
  if (
    input.title === undefined &&
    input.content === undefined &&
    input.isPublished === undefined &&
    input.isPinned === undefined &&
    input.publishedAt === undefined
  ) {
    return err("BAD_REQUEST", "At least one field must be provided to update");
  }

  const existingPost = await dbClient
    .select()
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1)
    .then((res) => res[0]);

  if (!existingPost) {
    return err("NOT_FOUND", "Post not found");
  }

  const updateSet: Partial<typeof posts.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.title !== undefined) {
    updateSet.title = input.title;
  }

  if (input.content !== undefined) {
    const sanitizedContent = sanitizePostHtml(input.content);
    if (!sanitizedContent.trim()) {
      return err("BAD_REQUEST", "Content cannot be empty");
    }
    updateSet.content = sanitizedContent;
  }

  if (input.isPinned !== undefined) {
    updateSet.isPinned = input.isPinned;
  }

  if (input.isPublished !== undefined) {
    updateSet.isPublished = input.isPublished;
    if (
      input.isPublished &&
      !existingPost.isPublished &&
      !existingPost.publishedAt &&
      input.publishedAt === undefined
    ) {
      updateSet.publishedAt = new Date();
    }
  }

  if (input.publishedAt !== undefined) {
    updateSet.publishedAt = input.publishedAt;
  }

  const [updatedPost] = await dbClient
    .update(posts)
    .set(updateSet)
    .where(eq(posts.id, id))
    .returning();

  if (!updatedPost) {
    return err("NOT_FOUND", "Post not found");
  }

  return ok(updatedPost);
}

export async function togglePostPin(
  id: string,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<PostRow>> {
  const post = await dbClient
    .select({ isPinned: posts.isPinned })
    .from(posts)
    .where(eq(posts.id, id))
    .then((res) => res[0]);

  if (!post) {
    return err("NOT_FOUND", "Post not found");
  }

  const [updatedPost] = await dbClient
    .update(posts)
    .set({
      isPinned: !post.isPinned,
      updatedAt: new Date(),
    })
    .where(eq(posts.id, id))
    .returning();

  if (!updatedPost) {
    return err("NOT_FOUND", "Post not found");
  }

  return ok(updatedPost);
}

export async function togglePostPublish(
  id: string,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<PostRow>> {
  const post = await dbClient
    .select({
      isPublished: posts.isPublished,
      publishedAt: posts.publishedAt,
    })
    .from(posts)
    .where(eq(posts.id, id))
    .then((res) => res[0]);

  if (!post) {
    return err("NOT_FOUND", "Post not found");
  }

  const nextPublished = !post.isPublished;
  const [updatedPost] = await dbClient
    .update(posts)
    .set({
      isPublished: nextPublished,
      publishedAt:
        nextPublished && !post.publishedAt ? new Date() : post.publishedAt,
      updatedAt: new Date(),
    })
    .where(eq(posts.id, id))
    .returning();

  if (!updatedPost) {
    return err("NOT_FOUND", "Post not found");
  }

  return ok(updatedPost);
}

export async function deletePost(
  id: string,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<{ success: true }>> {
  const [deletedPost] = await dbClient
    .delete(posts)
    .where(eq(posts.id, id))
    .returning();

  if (!deletedPost) {
    return err("NOT_FOUND", "Post not found");
  }

  return ok({ success: true });
}
