import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  /**
   * Specify your server-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars.
   */
  server: {
    DATABASE_URL: z.string().url(),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    CLOUDINARY_CLOUD_NAME: z.string().min(1),
    CLOUDINARY_API_KEY: z.string().min(1),
    CLOUDINARY_API_SECRET: z.string().min(1),
    BETTER_AUTH_SECRET: z.string().min(32),
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    ADMIN_EMAIL: z.string().email().optional(),
    CORS_ALLOWED_ORIGINS: z.string().optional(),
    MCP_API_KEY: z.string().min(32).optional(),
    CV_SITE_SYNC_URL: z
      .string()
      .url()
      .refine(
        (url) =>
          process.env.NODE_ENV !== "production" || url.startsWith("https://"),
        "CV_SITE_SYNC_URL must use HTTPS in production",
      )
      .optional(),
    CV_SITE_SYNC_SECRET: z.string().min(1).optional(),
    TRUSTED_PROXY_PROVIDER: z
      .enum(["vercel", "cloudflare", "none"])
      .default("vercel"),
  },

  /**
   * Specify your client-side environment variables schema here. This way you can ensure the app
   * isn't built with invalid env vars. To expose them to the client, prefix them with
   * `NEXT_PUBLIC_`.
   */
  client: {
    NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT: z.string().url(),
    NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION: z.string().url(),
    NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT: z.string().url(),
    NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION: z.string().url(),
    NEXT_PUBLIC_RESUME_URL: z
      .string()
      .url()
      .refine((url) => /^https?:\/\//.test(url), "Must be an HTTP(S) URL")
      .optional(),
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().min(1).optional(),
  },

  /**
   * You can't destruct `process.env` as a regular object in the Next.js edge runtimes (e.g.
   * middlewares) or client-side so we need to destruct manually.
   */
  runtimeEnv: {
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: process.env.NODE_ENV,
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    ADMIN_EMAIL: process.env.ADMIN_EMAIL,
    CORS_ALLOWED_ORIGINS: process.env.CORS_ALLOWED_ORIGINS,
    MCP_API_KEY: process.env.MCP_API_KEY,
    CV_SITE_SYNC_URL: process.env.CV_SITE_SYNC_URL,
    CV_SITE_SYNC_SECRET: process.env.CV_SITE_SYNC_SECRET,
    TRUSTED_PROXY_PROVIDER: process.env.TRUSTED_PROXY_PROVIDER,
    NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT:
      process.env.NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT,
    NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION:
      process.env.NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION,
    NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT:
      process.env.NEXT_PUBLIC_BETTER_AUTH_URL_DEVELOPMENT,
    NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION:
      process.env.NEXT_PUBLIC_BETTER_AUTH_URL_PRODUCTION,
    NEXT_PUBLIC_RESUME_URL: process.env.NEXT_PUBLIC_RESUME_URL,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  },
  /**
   * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially
   * useful for Docker builds.
   */
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  /**
   * Makes it so that empty strings are treated as undefined. `SOME_VAR: z.string()` and
   * `SOME_VAR=''` will throw an error.
   */
  emptyStringAsUndefined: true,
});
