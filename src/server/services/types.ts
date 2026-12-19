import { sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import sanitizeHtml from "sanitize-html";
import type { db } from "@/server/db";

export type DbClient = Pick<typeof db, "select" | "insert" | "update" | "delete">;

export type ServiceErrorCode =
  | "BAD_REQUEST"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UPSTREAM_ERROR"
  | "SERVICE_UNAVAILABLE";

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: ServiceErrorCode; message: string };

export function ok<T>(data: T): ServiceResult<T> {
  return { ok: true, data };
}

export function err<T = never>(
  code: ServiceErrorCode,
  message: string,
): ServiceResult<T> {
  return { ok: false, code, message };
}

/**
 * Escapes LIKE/ILIKE metacharacters so user/agent search terms match literally.
 */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

/**
 * Treats nullable `is_published` columns as drafts so `NULL` rows match `draft` filters.
 */
export function isDraftCondition(column: PgColumn): SQL<boolean> {
  return sql<boolean>`coalesce(${column}, false) = false`;
}

export function htmlToPlainText(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/\s+/g, " ")
    .trim();
}

export function clampExcerpt(text: string, maxChars = 240): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}
