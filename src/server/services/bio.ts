import { eq } from "drizzle-orm";
import { isSafeAvatarUrl, sanitizeBioHtml } from "@/lib/security";
import { db as defaultDb } from "@/server/db";
import { bio } from "@/server/db/schema";
import { siteConfig } from "@/site";
import { err, ok, type DbClient, type ServiceResult } from "./types";

export type BioRow = typeof bio.$inferSelect;

const DEFAULT_BIO_CONTENT = sanitizeBioHtml(
  siteConfig.bio.paragraphs
    .map((paragraph) => `<p>${paragraph}</p>`)
    .join(""),
);

export async function getBio(dbClient: DbClient = defaultDb): Promise<BioRow> {
  const existing = await dbClient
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
}

export interface UpdateBioInput {
  name?: string;
  role?: string;
  avatar?: string;
  greeting?: string;
  content?: string;
}

export async function updateBio(
  input: UpdateBioInput,
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<BioRow>> {
  if (input.avatar !== undefined && !isSafeAvatarUrl(input.avatar)) {
    return err("BAD_REQUEST", "Invalid avatar URL");
  }

  let sanitizedContent: string | undefined;
  if (input.content !== undefined) {
    sanitizedContent = sanitizeBioHtml(input.content);
    if (!sanitizedContent.trim()) {
      return err("BAD_REQUEST", "Bio content cannot be empty");
    }
  }

  const existing = await dbClient
    .select()
    .from(bio)
    .where(eq(bio.id, "default"))
    .limit(1)
    .then((res) => res[0]);

  const valuesToInsert = {
    id: "default",
    name: input.name ?? existing?.name ?? siteConfig.name,
    role: input.role ?? existing?.role ?? siteConfig.role,
    avatar: input.avatar ?? existing?.avatar ?? "/assets/images/home-pic.webp",
    greeting: input.greeting ?? existing?.greeting ?? siteConfig.bio.greeting,
    content:
      sanitizedContent ??
      (existing ? sanitizeBioHtml(existing.content) : DEFAULT_BIO_CONTENT),
    updatedAt: new Date(),
  };

  const [updated] = await dbClient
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

  if (!updated) {
    return err("UPSTREAM_ERROR", "Failed to update bio");
  }

  return ok(updated);
}
