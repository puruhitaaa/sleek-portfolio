import { Elysia, status, t } from "elysia";
import { eq } from "drizzle-orm";
import { isSafeAvatarUrl, sanitizeBioHtml } from "@/lib/security";
import { bio } from "@/server/db/schema";
import { siteConfig } from "@/site";
import { authPlugin } from "../context";

const DEFAULT_BIO_CONTENT = sanitizeBioHtml(
  siteConfig.bio.paragraphs
    .map((paragraph) => `<p>${paragraph}</p>`)
    .join(""),
);

export const bioRouter = new Elysia({ prefix: "/bio" })
  .use(authPlugin)
  .get("/", async ({ db }) => {
    const existing = await db
      .select()
      .from(bio)
      .where(eq(bio.id, "default"))
      .limit(1)
      .then((res) => res[0]);

    if (!existing) {
      return {
        id: "default",
        name: siteConfig.name,
        role: siteConfig.role,
        avatar: "/assets/images/home-pic.webp",
        greeting: siteConfig.bio.greeting,
        content: DEFAULT_BIO_CONTENT,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    }

    return {
      ...existing,
      content: sanitizeBioHtml(existing.content),
    };
  })
  .put(
    "/",
    async ({ db, body }) => {
      if (body.avatar !== undefined && !isSafeAvatarUrl(body.avatar)) {
        return status(400, { message: "Invalid avatar URL" });
      }

      let sanitizedContent: string | undefined;
      if (body.content !== undefined) {
        sanitizedContent = sanitizeBioHtml(body.content);
        if (!sanitizedContent.trim()) {
          return status(400, { message: "Bio content cannot be empty" });
        }
      }

      const existing = await db
        .select()
        .from(bio)
        .where(eq(bio.id, "default"))
        .limit(1)
        .then((res) => res[0]);

      const valuesToInsert = {
        id: "default",
        name: body.name ?? existing?.name ?? siteConfig.name,
        role: body.role ?? existing?.role ?? siteConfig.role,
        avatar: body.avatar ?? existing?.avatar ?? "/assets/images/home-pic.webp",
        greeting: body.greeting ?? existing?.greeting ?? siteConfig.bio.greeting,
        content:
          sanitizedContent ??
          (existing ? sanitizeBioHtml(existing.content) : DEFAULT_BIO_CONTENT),
        updatedAt: new Date(),
      };

      const [updated] = await db
        .insert(bio)
        .values(valuesToInsert)
        .onConflictDoUpdate({
          target: bio.id,
          set: {
            name: valuesToInsert.name,
            role: valuesToInsert.role,
            avatar: valuesToInsert.avatar,
            greeting: valuesToInsert.greeting,
            content: valuesToInsert.content,
            updatedAt: new Date(),
          },
        })
        .returning();

      return updated;
    },
    {
      isAdmin: true,
      rateLimit: { key: "bio:update", limit: 20, windowMs: 60_000 },
      body: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
        role: t.Optional(t.String({ minLength: 1, maxLength: 150 })),
        avatar: t.Optional(t.String({ minLength: 1, maxLength: 500 })),
        greeting: t.Optional(t.String({ minLength: 1, maxLength: 150 })),
        content: t.Optional(t.String({ minLength: 1, maxLength: 20_000 })),
      }),
    },
  );
