import { and, asc, desc, eq, gt, ilike, lt, or } from "drizzle-orm";
import { db as defaultDb } from "@/server/db";
import { logs } from "@/server/db/schema";
import type { PublishStatusFilter, SortOrder } from "./posts";
import {
  err,
  escapeLikePattern,
  isDraftCondition,
  ok,
  type DbClient,
  type ServiceResult,
} from "./types";

export const LOG_CATEGORIES = [
  "development",
  "database",
  "security",
  "frontend",
  "backend",
  "optimization",
  "testing",
  "devops",
  "documentation",
  "analytics",
  "other",
] as const;

export type LogRow = typeof logs.$inferSelect;

export interface ListLogsInput {
  limit?: number;
  cursor?: string;
  category?: string;
  status?: PublishStatusFilter;
  search?: string;
  sort?: SortOrder;
  includeUnpublished?: boolean;
}

export async function listLogs(
  input: ListLogsInput,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<{ items: LogRow[]; nextCursor: string | undefined }>> {
  const limit = Math.min(Math.max(input.limit ?? 6, 1), 100);
  const sort: SortOrder = input.sort ?? "newest";
  const allowUnpublished = Boolean(input.includeUnpublished);
  const effectiveStatus: PublishStatusFilter = allowUnpublished
    ? (input.status ?? "published")
    : "published";

  const filters = [];

  if (input.category && input.category !== "all") {
    filters.push(eq(logs.category, input.category));
  }

  if (effectiveStatus === "published") {
    filters.push(eq(logs.isPublished, true));
  } else if (effectiveStatus === "draft") {
    filters.push(isDraftCondition(logs.isPublished));
  }

  const trimmedSearch = input.search?.trim();
  if (trimmedSearch) {
    const pattern = `%${escapeLikePattern(trimmedSearch)}%`;
    filters.push(or(ilike(logs.title, pattern), ilike(logs.content, pattern)));
  }

  if (input.cursor) {
    const cursorWhere = allowUnpublished
      ? eq(logs.id, input.cursor)
      : and(eq(logs.id, input.cursor), eq(logs.isPublished, true));

    const cursorLog = await dbClient
      .select({
        id: logs.id,
        createdAt: logs.createdAt,
      })
      .from(logs)
      .where(cursorWhere)
      .limit(1)
      .then((res) => res[0]);

    if (cursorLog) {
      const { createdAt: cCreatedAt, id: cId } = cursorLog;
      if (sort === "oldest") {
        filters.push(
          or(
            gt(logs.createdAt, cCreatedAt),
            and(eq(logs.createdAt, cCreatedAt), gt(logs.id, cId)),
          ),
        );
      } else {
        filters.push(
          or(
            lt(logs.createdAt, cCreatedAt),
            and(eq(logs.createdAt, cCreatedAt), lt(logs.id, cId)),
          ),
        );
      }
    }
  }

  const sortOrder =
    sort === "oldest"
      ? [asc(logs.createdAt), asc(logs.id)]
      : [desc(logs.createdAt), desc(logs.id)];

  const items = await dbClient
    .select()
    .from(logs)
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

export async function getLogById(
  id: string,
  options: { includeUnpublished?: boolean } = {},
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<LogRow>> {
  const log = await dbClient
    .select()
    .from(logs)
    .where(eq(logs.id, id))
    .limit(1)
    .then((res) => res[0]);

  if (!log || (!log.isPublished && !options.includeUnpublished)) {
    return err("NOT_FOUND", "Log not found");
  }

  return ok(log);
}

export interface CreateLogInput {
  title: string;
  content: string;
  category: string;
  isPublished?: boolean;
}

export async function createLog(
  input: CreateLogInput,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<LogRow>> {
  const [log] = await dbClient
    .insert(logs)
    .values({
      title: input.title,
      content: input.content,
      category: input.category,
      isPublished: input.isPublished ?? false,
    })
    .returning();

  if (!log) {
    return err("UPSTREAM_ERROR", "Failed to create log");
  }

  return ok(log);
}

export interface UpdateLogInput {
  title?: string;
  content?: string;
  category?: string;
  isPublished?: boolean;
}

export async function updateLog(
  id: string,
  input: UpdateLogInput,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<LogRow>> {
  if (
    input.title === undefined &&
    input.content === undefined &&
    input.category === undefined &&
    input.isPublished === undefined
  ) {
    return err("BAD_REQUEST", "At least one field must be provided to update");
  }

  const existingLog = await dbClient
    .select()
    .from(logs)
    .where(eq(logs.id, id))
    .limit(1)
    .then((rows) => rows[0]);

  if (!existingLog) {
    return err("NOT_FOUND", "Log not found");
  }

  const updateSet: Partial<typeof logs.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.title !== undefined) updateSet.title = input.title;
  if (input.content !== undefined) updateSet.content = input.content;
  if (input.category !== undefined) updateSet.category = input.category;
  if (input.isPublished !== undefined)
    updateSet.isPublished = input.isPublished;

  const [updatedLog] = await dbClient
    .update(logs)
    .set(updateSet)
    .where(eq(logs.id, id))
    .returning();

  if (!updatedLog) {
    return err("NOT_FOUND", "Log not found");
  }

  return ok(updatedLog);
}

export async function toggleLogPublish(
  id: string,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<LogRow>> {
  const log = await dbClient
    .select({ isPublished: logs.isPublished })
    .from(logs)
    .where(eq(logs.id, id))
    .then((res) => res[0]);

  if (!log) {
    return err("NOT_FOUND", "Log not found");
  }

  const [updatedLog] = await dbClient
    .update(logs)
    .set({
      isPublished: !log.isPublished,
      updatedAt: new Date(),
    })
    .where(eq(logs.id, id))
    .returning();

  if (!updatedLog) {
    return err("NOT_FOUND", "Log not found");
  }

  return ok(updatedLog);
}

export async function deleteLog(
  id: string,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<{ success: true }>> {
  const [deleted] = await dbClient
    .delete(logs)
    .where(eq(logs.id, id))
    .returning();

  if (!deleted) {
    return err("NOT_FOUND", "Log not found");
  }

  return ok({ success: true });
}
