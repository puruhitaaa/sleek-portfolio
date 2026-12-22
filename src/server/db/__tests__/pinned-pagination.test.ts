import { describe, expect, test } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import { projects } from "@/server/db/schema";
import { buildPinnedPagination } from "../pinned-pagination";

const dialect = new PgDialect();

describe("buildPinnedPagination", () => {
  const columns = {
    id: projects.id,
    createdAt: projects.createdAt,
    isPinned: projects.isPinned,
  };

  test("normalizes nullable is_pinned in sortOrder and omits cursorCondition without cursor", () => {
    const newest = buildPinnedPagination(columns, "newest");
    expect(newest.cursorCondition).toBe(undefined);
    const newestSql = newest.sortOrder
      .map((expr) => dialect.sqlToQuery(expr).sql)
      .join(", ");
    expect(newestSql).toContain('coalesce("projects"."is_pinned", false) desc');
    expect(newestSql).toContain('"projects"."createdAt" desc');

    const oldest = buildPinnedPagination(columns, "oldest");
    const oldestSql = oldest.sortOrder
      .map((expr) => dialect.sqlToQuery(expr).sql)
      .join(", ");
    expect(oldestSql).toContain('coalesce("projects"."is_pinned", false) desc');
    expect(oldestSql).toContain('"projects"."createdAt" asc');
  });

  test("handles pinned, unpinned, and null cursor rows cleanly", () => {
    const date = new Date("2026-08-15T00:00:00.000Z");

    const pinnedCursor = buildPinnedPagination(columns, "newest", {
      id: "p1",
      createdAt: date,
      isPinned: true,
    });
    const pinnedQuery = dialect.sqlToQuery(pinnedCursor.cursorCondition!);
    expect(pinnedQuery.sql).toContain(
      'coalesce("projects"."is_pinned", false) = $1',
    );
    expect(pinnedQuery.params).toContain(true);
    expect(pinnedQuery.params).toContain(false);

    const nullCursor = buildPinnedPagination(columns, "newest", {
      id: "p2",
      createdAt: date,
      isPinned: null,
    });
    const nullQuery = dialect.sqlToQuery(nullCursor.cursorCondition!);
    expect(nullQuery.sql).toContain(
      'coalesce("projects"."is_pinned", false) = $1',
    );
    expect(nullQuery.params[0]).toBe(false);
    expect(nullQuery.params).not.toContain(true);
  });
});
