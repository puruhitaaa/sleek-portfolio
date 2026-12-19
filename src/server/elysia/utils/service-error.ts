import { status } from "elysia";
import type { ServiceErrorCode } from "@/server/services/types";

const STATUS_BY_ERROR_CODE: Record<ServiceErrorCode, 400 | 403 | 404 | 409 | 500 | 503> = {
  BAD_REQUEST: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UPSTREAM_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
};

export function mapServiceError(code: ServiceErrorCode, message: string) {
  return status(STATUS_BY_ERROR_CODE[code], { message });
}
