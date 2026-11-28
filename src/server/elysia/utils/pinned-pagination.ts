import { and, asc, desc, eq, gt, lt, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

export interface PinnedPaginationColumns {
  id: PgColumn;
  createdAt: PgColumn;
  isPinned: PgColumn;
}

export interface PinnedCursorValues {
  id: string;
  createdAt: Date;
  isPinned: boolean | null;
}

/**
 * Normalizes nullable `is_pinned` columns to `false` so PostgreSQL `DESC`
 * ordering does not place `NULL` rows ahead of pinned items.
 */
export function pinnedFlagExpr(isPinnedColumn: PgColumn): SQL<boolean> {
  return sql<boolean>`coalesce(${isPinnedColumn}, false)`;
}

/**
 * Builds the cursor filter and `ORDER BY` clauses for pinned-first pagination.
 */
export function buildPinnedPagination(
  columns: PinnedPaginationColumns,
  sort: "newest" | "oldest",
  cursor?: PinnedCursorValues,
) {
  const pinnedExpr = pinnedFlagExpr(columns.isPinned);

  const sortOrder =
    sort === "oldest"
      ? [desc(pinnedExpr), asc(columns.createdAt), asc(columns.id)]
      : [desc(pinnedExpr), desc(columns.createdAt), desc(columns.id)];

  if (!cursor) {
    return { sortOrder, cursorCondition: undefined };
  }

  const compare = sort === "oldest" ? gt : lt;
  const dateCursorCondition = or(
    compare(columns.createdAt, cursor.createdAt),
    and(
      eq(columns.createdAt, cursor.createdAt),
      compare(columns.id, cursor.id),
    ),
  );

  const cursorCondition = cursor.isPinned
    ? or(
        and(eq(pinnedExpr, true), dateCursorCondition),
        eq(pinnedExpr, false),
      )
    : and(eq(pinnedExpr, false), dateCursorCondition);

  return { sortOrder, cursorCondition };
}
