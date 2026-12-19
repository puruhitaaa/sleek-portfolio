import { and, asc, desc, eq, gt, ilike, lt, or } from "drizzle-orm";
import { env } from "@/env";
import { db as defaultDb } from "@/server/db";
import { comments, users } from "@/server/db/schema";
import type { SortOrder } from "./posts";
import {
  err,
  escapeLikePattern,
  ok,
  type DbClient,
  type ServiceResult,
} from "./types";

const PROFANITY_TIMEOUT_MS = 3_000;

export type CommentRow = typeof comments.$inferSelect;

export interface CommentWithUser {
  id: string;
  content: string;
  createdAt: Date;
  user: {
    id: string;
    name: string;
    image: string | null;
  } | null;
}

export interface SafeAdminUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: "user" | "admin";
}

export async function checkProfanity(
  content: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; isProfanity: boolean } | { ok: false }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROFANITY_TIMEOUT_MS);

  try {
    const response = await fetchImpl("https://vector.profanity.dev", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: content }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return { ok: false };
    }

    const data = (await response.json()) as { isProfanity?: boolean };
    return { ok: true, isProfanity: Boolean(data.isProfanity) };
  } catch (error) {
    console.error("Profanity check failed:", error);
    return { ok: false };
  } finally {
    clearTimeout(timeout);
  }
}

export interface ListCommentsInput {
  limit?: number;
  cursor?: string;
  sort?: SortOrder;
  search?: string;
  userId?: string;
}

export async function listComments(
  input: ListCommentsInput,
  dbClient: DbClient = defaultDb,
): Promise<
  ServiceResult<{ items: CommentWithUser[]; nextCursor: string | undefined }>
> {
  const limit = Math.min(Math.max(input.limit ?? 10, 1), 100);
  const sort: SortOrder = input.sort ?? "newest";
  const filters = [];

  if (input.userId) {
    filters.push(eq(comments.userId, input.userId));
  }

  const trimmedSearch = input.search?.trim();
  if (trimmedSearch) {
    filters.push(ilike(comments.content, `%${escapeLikePattern(trimmedSearch)}%`));
  }

  if (input.cursor) {
    const cursorComment = await dbClient
      .select({
        id: comments.id,
        createdAt: comments.createdAt,
      })
      .from(comments)
      .where(eq(comments.id, input.cursor))
      .limit(1)
      .then((res) => res[0]);

    if (cursorComment) {
      const { createdAt: cCreatedAt, id: cId } = cursorComment;
      if (sort === "oldest") {
        filters.push(
          or(
            gt(comments.createdAt, cCreatedAt),
            and(eq(comments.createdAt, cCreatedAt), gt(comments.id, cId)),
          ),
        );
      } else {
        filters.push(
          or(
            lt(comments.createdAt, cCreatedAt),
            and(eq(comments.createdAt, cCreatedAt), lt(comments.id, cId)),
          ),
        );
      }
    }
  }

  const sortOrder =
    sort === "oldest"
      ? [asc(comments.createdAt), asc(comments.id)]
      : [desc(comments.createdAt), desc(comments.id)];

  const items = await dbClient
    .select({
      id: comments.id,
      content: comments.content,
      createdAt: comments.createdAt,
      user: {
        id: users.id,
        name: users.name,
        image: users.image,
      },
    })
    .from(comments)
    .leftJoin(users, eq(comments.userId, users.id))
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

export async function resolveAdminUser(
  dbClient: DbClient = defaultDb,
  adminEmail: string | undefined = env.ADMIN_EMAIL,
): Promise<ServiceResult<SafeAdminUser>> {
  const admins = await dbClient
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      image: users.image,
      role: users.role,
    })
    .from(users)
    .where(eq(users.role, "admin"))
    .limit(10);

  const normalizedEmail = adminEmail?.trim().toLowerCase();
  const matched = normalizedEmail
    ? admins.filter((u) => u.email.toLowerCase() === normalizedEmail)
    : admins;

  if (matched.length === 0) {
    return err(
      "NOT_FOUND",
      normalizedEmail
        ? "No admin user matches ADMIN_EMAIL. Sign in with the configured admin account first."
        : "No admin user exists in the database yet.",
    );
  }

  if (matched.length > 1) {
    return err(
      "CONFLICT",
      "Multiple admin users found; set ADMIN_EMAIL to disambiguate guestbook attribution.",
    );
  }

  return ok(matched[0]!);
}

export async function createComment(
  input: { userId: string; content: string },
  dbClient: DbClient = defaultDb,
  fetchImpl: typeof fetch = fetch,
): Promise<ServiceResult<CommentRow>> {
  const profanity = await checkProfanity(input.content, fetchImpl);
  if (!profanity.ok) {
    return err(
      "SERVICE_UNAVAILABLE",
      "Unable to verify message right now. Please try again.",
    );
  }
  if (profanity.isProfanity) {
    return err("BAD_REQUEST", "Message contains profanity!");
  }

  const [comment] = await dbClient
    .insert(comments)
    .values({
      content: input.content,
      userId: input.userId,
    })
    .returning();

  if (!comment) {
    return err("UPSTREAM_ERROR", "Failed to create comment");
  }

  return ok(comment);
}

export async function updateComment(
  input: { id: string; userId: string; content: string },
  dbClient: DbClient = defaultDb,
  fetchImpl: typeof fetch = fetch,
): Promise<ServiceResult<CommentRow>> {
  const comment = await dbClient
    .select()
    .from(comments)
    .where(eq(comments.id, input.id))
    .limit(1)
    .then((rows) => rows[0]);

  if (!comment) {
    return err("NOT_FOUND", "Comment not found");
  }

  if (comment.userId !== input.userId) {
    return err(
      "FORBIDDEN",
      "Forbidden: You are not the author of this comment",
    );
  }

  const profanity = await checkProfanity(input.content, fetchImpl);
  if (!profanity.ok) {
    return err(
      "SERVICE_UNAVAILABLE",
      "Unable to verify message right now. Please try again.",
    );
  }
  if (profanity.isProfanity) {
    return err("BAD_REQUEST", "Message contains profanity!");
  }

  const [updatedComment] = await dbClient
    .update(comments)
    .set({ content: input.content })
    .where(eq(comments.id, input.id))
    .returning();

  if (!updatedComment) {
    return err("NOT_FOUND", "Comment not found");
  }

  return ok(updatedComment);
}

export async function deleteComment(
  input: { id: string; userId: string; isAdmin: boolean },
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<{ success: true }>> {
  const comment = await dbClient
    .select()
    .from(comments)
    .where(eq(comments.id, input.id))
    .limit(1)
    .then((rows) => rows[0]);

  if (!comment) {
    return err("NOT_FOUND", "Comment not found");
  }

  if (comment.userId !== input.userId && !input.isAdmin) {
    return err(
      "FORBIDDEN",
      "Forbidden: You are not authorized to delete this comment",
    );
  }

  await dbClient.delete(comments).where(eq(comments.id, input.id));
  return ok({ success: true });
}
