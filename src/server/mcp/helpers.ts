import type { CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { isSafeHttpUrl } from "@/lib/security";
import type { ServiceErrorCode, ServiceResult } from "@/server/services/types";

export const MAX_MCP_IMAGE_UPLOAD_BYTES = Math.floor(2.5 * 1024 * 1024);

export const idSchema = z.string().min(1).max(64).describe("Record ID");
export const cursorSchema = z
  .string()
  .min(1)
  .max(64)
  .optional()
  .describe("Pagination cursor returned by a previous list call");
export const limitSchema = z
  .number()
  .int()
  .min(1)
  .max(100)
  .optional()
  .describe("Maximum number of records to return (1-100)");
export const sortSchema = z
  .enum(["newest", "oldest"])
  .optional()
  .describe("Sort order by creation time");
export const publishStatusSchema = z
  .enum(["all", "published", "draft"])
  .optional()
  .describe("Filter by publication status (default: all)");
export const confirmDeleteSchema = z
  .literal(true)
  .describe("Must be true to confirm permanent deletion");

export const safeRequiredHttpUrlSchema = z
  .string()
  .url()
  .max(2048)
  .refine(isSafeHttpUrl, "URL must use http or https protocol");

export const safeOptionalNullableUrlSchema = z
  .string()
  .url()
  .max(2048)
  .refine(isSafeHttpUrl, "URL must use http or https protocol")
  .nullable()
  .optional();

export function jsonToolResult(data: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function errorToolResult(
  code: ServiceErrorCode | "INTERNAL_ERROR",
  message: string,
): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({ error: { code, message } }),
      },
    ],
  };
}

export function fromServiceResult<T>(
  result: ServiceResult<T>,
  transform?: (data: T) => unknown,
): CallToolResult {
  if (!result.ok) {
    return errorToolResult(result.code, result.message);
  }
  return jsonToolResult(transform ? transform(result.data) : result.data);
}

export function wrapToolHandler<TArgs>(
  fn: (args: TArgs) => Promise<CallToolResult>,
): (args: TArgs) => Promise<CallToolResult> {
  return async (args: TArgs) => {
    try {
      return await fn(args);
    } catch (error) {
      console.error("[mcp] Unexpected tool execution error:", error);
      return errorToolResult(
        "INTERNAL_ERROR",
        "An unexpected internal error occurred.",
      );
    }
  };
}
