import { env } from "@/env";
import { parseOriginList } from "@/lib/security";

export function buildAllowedOrigins(): Set<string> {
  return new Set<string>([
    ...parseOriginList(env.NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT),
    ...parseOriginList(env.NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION),
    ...parseOriginList(env.NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT),
    ...parseOriginList(env.NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION),
    ...parseOriginList(env.CORS_ALLOWED_ORIGINS),
  ]);
}

export function getHeaderOrigin(value: string | null): string | null {
  if (!value || value === "null") return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export const allowedOrigins = buildAllowedOrigins();

export function isAllowedOrigin(origin: string): boolean {
  return allowedOrigins.has(origin);
}
