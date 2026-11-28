import { Elysia, status } from "elysia";
import { env } from "@/env";
import { auth } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/redis/ratelimit";
import { db } from "@/server/db";

export function isUserAdmin(
  user: { role?: string | null; email?: string | null } | null | undefined,
): boolean {
  if (!user || user.role !== "admin") {
    return false;
  }
  if (
    env.ADMIN_EMAIL &&
    user.email?.toLowerCase() !== env.ADMIN_EMAIL.toLowerCase()
  ) {
    return false;
  }
  return true;
}

export const authPlugin = new Elysia({ name: "auth" })
  .derive({ as: "scoped" }, async ({ request }) => {
    const authData = await auth.api.getSession({
      headers: request.headers,
    });

    return {
      db,
      session: authData?.session ?? null,
      user: authData?.user ?? null,
    };
  })
  .macro({
    isAuth(enabled: boolean) {
      if (!enabled) return;

      return {
        beforeHandle({ session, user }) {
          if (!session || !user) {
            return status(401, { message: "Unauthorized" });
          }
        },
      };
    },
    isAdmin(enabled: boolean) {
      if (!enabled) return;

      return {
        beforeHandle({ session, user }) {
          if (!session || !user) {
            return status(401, { message: "Unauthorized" });
          }
          if (!isUserAdmin(user)) {
            return status(403, { message: "Forbidden" });
          }
        },
      };
    },
    rateLimit(config: { key: string; limit: number; windowMs: number }) {
      return {
        async beforeHandle({ request, user, set }) {
          const identifier = user?.id
            ? `user:${user.id}`
            : `ip:${getClientIp(request)}`;
          const result = await checkRateLimit(
            `${config.key}:${identifier}`,
            {
              limit: config.limit,
              windowMs: config.windowMs,
            },
          );

          if (!result.success) {
            const retryAfterSeconds = Math.max(
              1,
              Math.ceil((result.reset - Date.now()) / 1000),
            );
            set.headers["retry-after"] = String(retryAfterSeconds);
            return status(429, {
              message: "Too many requests. Please try again later.",
            });
          }
        },
      };
    },
  });
