import { env } from "@/env";
import { parseOriginList } from "@/lib/security";
import { db } from "@/server/db";
import { accounts, sessions, users, verifications } from "@/server/db/schema";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

const authBaseUrl =
  env.NODE_ENV === "development"
    ? env.NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT
    : env.NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION;

const trustedOrigins = Array.from(
  new Set([
    ...parseOriginList(authBaseUrl),
    ...parseOriginList(env.NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT),
    ...parseOriginList(env.NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION),
    ...parseOriginList(env.NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT),
    ...parseOriginList(env.NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION),
    ...parseOriginList(env.CORS_ALLOWED_ORIGINS),
  ]),
);

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
    },
  }),
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "user",
        input: false,
      },
    },
  },
  baseURL: authBaseUrl,
  trustedOrigins,
  secret: env.BETTER_AUTH_SECRET,
  socialProviders: {
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    },
  },
});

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

export type Auth = typeof auth;
export type Session = typeof auth.$Infer.Session;
