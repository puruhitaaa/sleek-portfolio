import { and, desc, eq, ilike, lt, or, sql } from "drizzle-orm";
import { env } from "@/env";
import { retryPendingCvSiteSyncs } from "@/server/cv-site-sync";
import { db as defaultDb } from "@/server/db";
import {
  comments,
  cvSiteSyncOutbox,
  logs,
  posts,
  projects,
  users,
} from "@/server/db/schema";
import {
  err,
  escapeLikePattern,
  ok,
  type DbClient,
  type ServiceResult,
} from "./types";

const MAX_OUTBOX_ATTEMPTS = 10;

export interface SafeUserRow {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: "user" | "admin";
  createdAt: Date;
  updatedAt: Date;
}

export type CvSyncOutboxRow = typeof cvSiteSyncOutbox.$inferSelect;

export interface PortfolioStats {
  posts: {
    total: number;
    published: number;
    drafts: number;
    pinned: number;
  };
  projects: {
    total: number;
    published: number;
    drafts: number;
    pinned: number;
  };
  logs: {
    total: number;
    published: number;
    drafts: number;
    byCategory: Record<string, number>;
  };
  comments: {
    total: number;
  };
  users: {
    total: number;
    admins: number;
  };
  cvSiteSyncOutbox: {
    configured: boolean;
    total: number;
    pending: number;
    exhausted: number;
  };
}

export async function getPortfolioStats(
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<PortfolioStats>> {
  const [
    postStatsRows,
    projectStatsRows,
    logStatsRows,
    logCategoryRows,
    commentStatsRows,
    userStatsRows,
    outboxStatsRows,
  ] = await Promise.all([
    dbClient
      .select({
        total: sql<number>`count(*)::int`,
        published: sql<number>`count(*) filter (where ${posts.isPublished} = true)::int`,
        drafts: sql<number>`count(*) filter (where coalesce(${posts.isPublished}, false) = false)::int`,
        pinned: sql<number>`count(*) filter (where ${posts.isPinned} = true)::int`,
      })
      .from(posts),
    dbClient
      .select({
        total: sql<number>`count(*)::int`,
        published: sql<number>`count(*) filter (where ${projects.isPublished} = true)::int`,
        drafts: sql<number>`count(*) filter (where coalesce(${projects.isPublished}, false) = false)::int`,
        pinned: sql<number>`count(*) filter (where ${projects.isPinned} = true)::int`,
      })
      .from(projects),
    dbClient
      .select({
        total: sql<number>`count(*)::int`,
        published: sql<number>`count(*) filter (where ${logs.isPublished} = true)::int`,
        drafts: sql<number>`count(*) filter (where coalesce(${logs.isPublished}, false) = false)::int`,
      })
      .from(logs),
    dbClient
      .select({
        category: logs.category,
        count: sql<number>`count(*)::int`,
      })
      .from(logs)
      .groupBy(logs.category),
    dbClient
      .select({
        total: sql<number>`count(*)::int`,
      })
      .from(comments),
    dbClient
      .select({
        total: sql<number>`count(*)::int`,
        admins: sql<number>`count(*) filter (where ${users.role} = 'admin')::int`,
      })
      .from(users),
    dbClient
      .select({
        total: sql<number>`count(*)::int`,
        pending: sql<number>`count(*) filter (where ${cvSiteSyncOutbox.attempts} < ${MAX_OUTBOX_ATTEMPTS})::int`,
        exhausted: sql<number>`count(*) filter (where ${cvSiteSyncOutbox.attempts} >= ${MAX_OUTBOX_ATTEMPTS})::int`,
      })
      .from(cvSiteSyncOutbox),
  ]);

  const byCategory: Record<string, number> = {};
  for (const row of logCategoryRows) {
    byCategory[row.category] = row.count;
  }

  return ok({
    posts: postStatsRows[0] ?? { total: 0, published: 0, drafts: 0, pinned: 0 },
    projects: projectStatsRows[0] ?? {
      total: 0,
      published: 0,
      drafts: 0,
      pinned: 0,
    },
    logs: {
      ...(logStatsRows[0] ?? { total: 0, published: 0, drafts: 0 }),
      byCategory,
    },
    comments: commentStatsRows[0] ?? { total: 0 },
    users: userStatsRows[0] ?? { total: 0, admins: 0 },
    cvSiteSyncOutbox: {
      configured: Boolean(env.CV_SITE_SYNC_URL && env.CV_SITE_SYNC_SECRET),
      ...(outboxStatsRows[0] ?? { total: 0, pending: 0, exhausted: 0 }),
    },
  });
}

export interface ListUsersInput {
  limit?: number;
  cursor?: string;
  role?: "user" | "admin";
  search?: string;
}

export async function listUsers(
  input: ListUsersInput,
  dbClient: DbClient = defaultDb,
): Promise<
  ServiceResult<{ items: SafeUserRow[]; nextCursor: string | undefined }>
> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const filters = [];

  if (input.role) {
    filters.push(eq(users.role, input.role));
  }

  const trimmedSearch = input.search?.trim();
  if (trimmedSearch) {
    const pattern = `%${escapeLikePattern(trimmedSearch)}%`;
    filters.push(or(ilike(users.name, pattern), ilike(users.email, pattern)));
  }

  if (input.cursor) {
    const cursorUser = await dbClient
      .select({
        id: users.id,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, input.cursor))
      .limit(1)
      .then((res) => res[0]);

    if (cursorUser) {
      filters.push(
        or(
          lt(users.createdAt, cursorUser.createdAt),
          and(eq(users.createdAt, cursorUser.createdAt), lt(users.id, cursorUser.id)),
        ),
      );
    }
  }

  // Strictly project non-sensitive profile columns; never touch auth secret tables.
  const items = await dbClient
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailVerified: users.emailVerified,
      image: users.image,
      role: users.role,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(limit + 1);

  let nextCursor: string | undefined;
  if (items.length > limit) {
    items.pop();
    nextCursor = items[items.length - 1]?.id;
  }

  return ok({ items, nextCursor });
}

export async function listCvSyncOutbox(
  input: { limit?: number; includeExhausted?: boolean },
  dbClient: DbClient = defaultDb,
): Promise<
  ServiceResult<{
    configured: boolean;
    items: CvSyncOutboxRow[];
  }>
> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
  const includeExhausted = input.includeExhausted ?? true;

  const items = await dbClient
    .select()
    .from(cvSiteSyncOutbox)
    .where(
      includeExhausted
        ? undefined
        : lt(cvSiteSyncOutbox.attempts, MAX_OUTBOX_ATTEMPTS),
    )
    .orderBy(desc(cvSiteSyncOutbox.updatedAt))
    .limit(limit);

  return ok({
    configured: Boolean(env.CV_SITE_SYNC_URL && env.CV_SITE_SYNC_SECRET),
    items,
  });
}

export async function retryCvSyncOutbox(
  input: { projectId?: string; resetAttempts?: boolean },
  dbClient: DbClient = defaultDb,
  hooks: {
    retryPending?: typeof retryPendingCvSiteSyncs;
    isConfigured?: boolean;
  } = {},
): Promise<
  ServiceResult<{
    configured: boolean;
    retried: boolean;
    remaining: CvSyncOutboxRow[];
  }>
> {
  const configured =
    hooks.isConfigured ??
    Boolean(env.CV_SITE_SYNC_URL && env.CV_SITE_SYNC_SECRET);

  if (!configured) {
    const remaining = await dbClient
      .select()
      .from(cvSiteSyncOutbox)
      .orderBy(desc(cvSiteSyncOutbox.updatedAt))
      .limit(50);

    return ok({
      configured: false,
      retried: false,
      remaining,
    });
  }

  if (input.resetAttempts) {
    await dbClient
      .update(cvSiteSyncOutbox)
      .set({
        attempts: 0,
        lastError: null,
        updatedAt: new Date(),
      })
      .where(
        input.projectId
          ? eq(cvSiteSyncOutbox.projectId, input.projectId)
          : undefined,
      );
  }

  const retryPending = hooks.retryPending ?? retryPendingCvSiteSyncs;
  await retryPending();

  const remaining = await dbClient
    .select()
    .from(cvSiteSyncOutbox)
    .where(
      input.projectId
        ? eq(cvSiteSyncOutbox.projectId, input.projectId)
        : undefined,
    )
    .orderBy(desc(cvSiteSyncOutbox.updatedAt))
    .limit(50);

  return ok({
    configured: true,
    retried: true,
    remaining,
  });
}

export async function deleteCvSyncOutboxEntry(
  id: string,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<{ success: true }>> {
  const [deleted] = await dbClient
    .delete(cvSiteSyncOutbox)
    .where(eq(cvSiteSyncOutbox.id, id))
    .returning();

  if (!deleted) {
    return err("NOT_FOUND", "CV sync outbox entry not found");
  }

  return ok({ success: true });
}
