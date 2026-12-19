import { and, eq, ilike, or } from "drizzle-orm";
import { isSafeHttpUrl } from "@/lib/security";
import { syncProjectWithOutbox } from "@/server/cv-site-sync";
import { db as defaultDb } from "@/server/db";
import { projects } from "@/server/db/schema";
import { buildPinnedPagination } from "@/server/elysia/utils/pinned-pagination";
import { cleanupProjectCloudinaryImage } from "./cloudinary";
import type { PublishStatusFilter, SortOrder } from "./posts";
import {
  err,
  escapeLikePattern,
  isDraftCondition,
  ok,
  type DbClient,
  type ServiceResult,
} from "./types";

export type ProjectRow = typeof projects.$inferSelect;

export const ALLOWED_NEXT_IMAGE_HOSTS = [
  "res.cloudinary.com",
  "lh3.googleusercontent.com",
  "coverartarchive.org",
  "archive.org",
] as const;

export interface ProjectServiceHooks {
  syncProject?: typeof syncProjectWithOutbox;
  cleanupImage?: typeof cleanupProjectCloudinaryImage;
}

export function validateProjectUrls(input: {
  image?: string;
  websiteLink?: string | null;
  githubLink?: string | null;
  youtubeLink?: string | null;
}): string | null {
  if (input.image !== undefined && !isSafeHttpUrl(input.image)) {
    return "Image URL must use http or https protocol";
  }

  for (const [label, value] of [
    ["Website link", input.websiteLink],
    ["GitHub link", input.githubLink],
    ["YouTube link", input.youtubeLink],
  ] as const) {
    if (value !== undefined && value !== null && !isSafeHttpUrl(value)) {
      return `${label} must use http or https protocol`;
    }
  }

  return null;
}

export function getProjectImageWarnings(imageUrl: string): string[] {
  try {
    const parsed = new URL(imageUrl.trim());
    const hostname = parsed.hostname.toLowerCase();
    const isAllowedHost =
      hostname === "res.cloudinary.com" ||
      hostname === "lh3.googleusercontent.com" ||
      hostname === "coverartarchive.org" ||
      hostname === "archive.org" ||
      hostname.endsWith(".archive.org");

    if (parsed.protocol !== "https:" || !isAllowedHost) {
      return [
        `Image host "${hostname}" (${parsed.protocol}) is not in Next.js images.remotePatterns allowlist (HTTPS: res.cloudinary.com, lh3.googleusercontent.com, coverartarchive.org, archive.org, *.archive.org). Rendering via next/image on the portfolio site may fail unless uploaded to Cloudinary via upload_image.`,
      ];
    }
    return [];
  } catch {
    return ["Image URL could not be parsed as a valid URL."];
  }
}

export interface ListProjectsInput {
  limit?: number;
  cursor?: string;
  sort?: SortOrder;
  status?: PublishStatusFilter;
  pinned?: boolean;
  search?: string;
  includeUnpublished?: boolean;
}

export async function listProjects(
  input: ListProjectsInput,
  dbClient: DbClient = defaultDb,
): Promise<
  ServiceResult<{ items: ProjectRow[]; nextCursor: string | undefined }>
> {
  const limit = Math.min(Math.max(input.limit ?? 10, 1), 100);
  const sort: SortOrder = input.sort ?? "newest";
  const allowUnpublished = Boolean(input.includeUnpublished);
  const effectiveStatus: PublishStatusFilter = allowUnpublished
    ? (input.status ?? "all")
    : "published";

  const filters = [];

  if (effectiveStatus === "published") {
    filters.push(eq(projects.isPublished, true));
  } else if (effectiveStatus === "draft") {
    filters.push(isDraftCondition(projects.isPublished));
  }

  if (input.pinned !== undefined) {
    filters.push(eq(projects.isPinned, input.pinned));
  }

  const trimmedSearch = input.search?.trim();
  if (trimmedSearch) {
    const pattern = `%${escapeLikePattern(trimmedSearch)}%`;
    filters.push(
      or(ilike(projects.name, pattern), ilike(projects.description, pattern)),
    );
  }

  let cursorProject:
    | { id: string; createdAt: Date; isPinned: boolean | null }
    | undefined;

  if (input.cursor) {
    const cursorWhere = allowUnpublished
      ? eq(projects.id, input.cursor)
      : and(eq(projects.id, input.cursor), eq(projects.isPublished, true));

    cursorProject = await dbClient
      .select({
        id: projects.id,
        createdAt: projects.createdAt,
        isPinned: projects.isPinned,
      })
      .from(projects)
      .where(cursorWhere)
      .limit(1)
      .then((res) => res[0]);
  }

  const { sortOrder, cursorCondition } = buildPinnedPagination(
    {
      id: projects.id,
      createdAt: projects.createdAt,
      isPinned: projects.isPinned,
    },
    sort,
    cursorProject,
  );

  if (cursorCondition) {
    filters.push(cursorCondition);
  }

  const items = await dbClient
    .select()
    .from(projects)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(...sortOrder)
    .limit(limit + 1);

  let nextCursor: string | undefined;
  if (items.length > limit) {
    items.pop();
    nextCursor = items[items.length - 1]?.id;
  }

  return ok({ items, nextCursor });
}

export async function getProjectById(
  id: string,
  options: { includeUnpublished?: boolean } = {},
  dbClient: DbClient = defaultDb,
): Promise<ServiceResult<ProjectRow>> {
  const project = await dbClient
    .select()
    .from(projects)
    .where(eq(projects.id, id))
    .limit(1)
    .then((res) => res[0]);

  if (!project || (!project.isPublished && !options.includeUnpublished)) {
    return err("NOT_FOUND", "Project not found");
  }

  return ok(project);
}

export interface CreateProjectInput {
  name: string;
  description: string;
  image: string;
  websiteLink?: string | null;
  githubLink?: string | null;
  youtubeLink?: string | null;
  isPublished?: boolean;
  isPinned?: boolean;
}

export async function createProject(
  input: CreateProjectInput,
  dbClient: DbClient = defaultDb,
  hooks: ProjectServiceHooks = {},
): Promise<ServiceResult<ProjectRow>> {
  const urlError = validateProjectUrls(input);
  if (urlError) {
    return err("BAD_REQUEST", urlError);
  }

  const [project] = await dbClient
    .insert(projects)
    .values({
      name: input.name,
      description: input.description,
      image: input.image,
      websiteLink: input.websiteLink,
      githubLink: input.githubLink,
      youtubeLink: input.youtubeLink,
      isPublished: input.isPublished ?? false,
      isPinned: input.isPinned ?? false,
    })
    .returning();

  if (!project) {
    return err("UPSTREAM_ERROR", "Failed to create project");
  }

  const syncProject = hooks.syncProject ?? syncProjectWithOutbox;
  await syncProject("upsert", project);

  return ok(project);
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  image?: string;
  websiteLink?: string | null;
  githubLink?: string | null;
  youtubeLink?: string | null;
  isPublished?: boolean;
  isPinned?: boolean;
}

export async function updateProject(
  id: string,
  input: UpdateProjectInput,
  dbClient: DbClient = defaultDb,
  hooks: ProjectServiceHooks = {},
): Promise<ServiceResult<ProjectRow>> {
  if (
    input.name === undefined &&
    input.description === undefined &&
    input.image === undefined &&
    input.websiteLink === undefined &&
    input.githubLink === undefined &&
    input.youtubeLink === undefined &&
    input.isPublished === undefined &&
    input.isPinned === undefined
  ) {
    return err("BAD_REQUEST", "At least one field must be provided to update");
  }

  const urlError = validateProjectUrls(input);
  if (urlError) {
    return err("BAD_REQUEST", urlError);
  }

  const updateSet: Partial<typeof projects.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.name !== undefined) updateSet.name = input.name;
  if (input.description !== undefined)
    updateSet.description = input.description;
  if (input.image !== undefined) updateSet.image = input.image;
  if (input.websiteLink !== undefined)
    updateSet.websiteLink = input.websiteLink;
  if (input.githubLink !== undefined) updateSet.githubLink = input.githubLink;
  if (input.youtubeLink !== undefined)
    updateSet.youtubeLink = input.youtubeLink;
  if (input.isPublished !== undefined)
    updateSet.isPublished = input.isPublished;
  if (input.isPinned !== undefined) updateSet.isPinned = input.isPinned;

  const [updatedProject] = await dbClient
    .update(projects)
    .set(updateSet)
    .where(eq(projects.id, id))
    .returning();

  if (!updatedProject) {
    return err("NOT_FOUND", "Project not found");
  }

  const syncProject = hooks.syncProject ?? syncProjectWithOutbox;
  await syncProject("upsert", updatedProject);

  return ok(updatedProject);
}

export async function toggleProjectPin(
  id: string,
  dbClient: DbClient = defaultDb,
  hooks: ProjectServiceHooks = {},
): Promise<ServiceResult<ProjectRow>> {
  const project = await dbClient
    .select({ isPinned: projects.isPinned })
    .from(projects)
    .where(eq(projects.id, id))
    .then((res) => res[0]);

  if (!project) {
    return err("NOT_FOUND", "Project not found");
  }

  const [updatedProject] = await dbClient
    .update(projects)
    .set({
      isPinned: !project.isPinned,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, id))
    .returning();

  if (!updatedProject) {
    return err("NOT_FOUND", "Project not found");
  }

  const syncProject = hooks.syncProject ?? syncProjectWithOutbox;
  await syncProject("upsert", updatedProject);

  return ok(updatedProject);
}

export async function toggleProjectPublish(
  id: string,
  dbClient: DbClient = defaultDb,
  hooks: ProjectServiceHooks = {},
): Promise<ServiceResult<ProjectRow>> {
  const project = await dbClient
    .select({ isPublished: projects.isPublished })
    .from(projects)
    .where(eq(projects.id, id))
    .then((res) => res[0]);

  if (!project) {
    return err("NOT_FOUND", "Project not found");
  }

  const [updatedProject] = await dbClient
    .update(projects)
    .set({
      isPublished: !project.isPublished,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, id))
    .returning();

  if (!updatedProject) {
    return err("NOT_FOUND", "Project not found");
  }

  const syncProject = hooks.syncProject ?? syncProjectWithOutbox;
  await syncProject("upsert", updatedProject);

  return ok(updatedProject);
}

export async function deleteProject(
  id: string,
  dbClient: DbClient = defaultDb,
  hooks: ProjectServiceHooks = {},
): Promise<ServiceResult<{ success: true }>> {
  const [deletedProject] = await dbClient
    .delete(projects)
    .where(eq(projects.id, id))
    .returning();

  if (!deletedProject) {
    return err("NOT_FOUND", "Project not found");
  }

  const syncProject = hooks.syncProject ?? syncProjectWithOutbox;
  await syncProject("delete", id);

  const cleanupImage = hooks.cleanupImage ?? cleanupProjectCloudinaryImage;
  await cleanupImage(id, deletedProject.image);

  return ok({ success: true });
}
