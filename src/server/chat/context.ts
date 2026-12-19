import { desc, eq } from "drizzle-orm";
import sanitizeHtml from "sanitize-html";
import { isSafeLinkUrl } from "@/lib/security";
import { db } from "@/server/db";
import { bio, logs, posts, projects } from "@/server/db/schema";
import { MAX_CONTEXT_CHARS } from "./config";
import { escapePromptXml, extractDynamicKeywords } from "./guardrails";

export interface LivePortfolioContext {
  isEmpty: boolean;
  ownerName: string;
  contextText: string;
  dynamicKeywords: Set<string>;
  allowedLinks: string[];
}

function htmlToPlainText(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/\s+/g, " ")
    .trim();
}

function extractSafeHrefsFromHtml(html: string): string[] {
  const links: string[] = [];
  const hrefRegex = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  let match: RegExpExecArray | null;
  while ((match = hrefRegex.exec(html)) !== null) {
    const candidate = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (candidate && isSafeLinkUrl(candidate)) {
      links.push(candidate);
    }
  }
  return links;
}

function toIsoDate(value: Date | string | null | undefined): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

export function clampText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

/**
 * Strictly live PostgreSQL snapshot with zero caching and zero static fallbacks.
 * Explicitly excludes guestbook comments, auth tables, outbox, and unpublished rows.
 */
export async function loadLivePortfolioContext(): Promise<LivePortfolioContext> {
  const [bioRows, projectRows, postRows, logRows] = await Promise.all([
    db
      .select({
        name: bio.name,
        role: bio.role,
        greeting: bio.greeting,
        content: bio.content,
      })
      .from(bio)
      .where(eq(bio.id, "default"))
      .limit(1),
    db
      .select({
        name: projects.name,
        description: projects.description,
        websiteLink: projects.websiteLink,
        githubLink: projects.githubLink,
        youtubeLink: projects.youtubeLink,
      })
      .from(projects)
      .where(eq(projects.isPublished, true))
      .orderBy(desc(projects.isPinned), desc(projects.createdAt))
      .limit(20),
    db
      .select({
        id: posts.id,
        title: posts.title,
        content: posts.content,
        createdAt: posts.createdAt,
      })
      .from(posts)
      .where(eq(posts.isPublished, true))
      .orderBy(desc(posts.isPinned), desc(posts.createdAt))
      .limit(10),
    db
      .select({
        title: logs.title,
        category: logs.category,
        content: logs.content,
        createdAt: logs.createdAt,
      })
      .from(logs)
      .where(eq(logs.isPublished, true))
      .orderBy(desc(logs.createdAt))
      .limit(10),
  ]);

  const bioRow = bioRows[0] ?? null;
  const keywordSources: string[] = [];
  const allowedLinkSet = new Set<string>();
  const sections: string[] = [];

  let ownerName = "";
  let hasContent = false;

  if (bioRow) {
    const bioName = bioRow.name.trim();
    const bioRole = bioRow.role.trim();
    const bioGreeting = bioRow.greeting.trim();
    const bioPlain = htmlToPlainText(bioRow.content);

    ownerName = bioName;

    if (bioName || bioRole || bioGreeting || bioPlain) {
      hasContent = true;
      keywordSources.push(bioName, bioRole, bioGreeting, bioPlain);
      for (const href of extractSafeHrefsFromHtml(bioRow.content)) {
        allowedLinkSet.add(href);
      }

      const bioLines = [
        "BIO:",
        bioName ? `Name: ${escapePromptXml(bioName)}` : "",
        bioRole ? `Role: ${escapePromptXml(bioRole)}` : "",
        bioGreeting ? `Greeting: ${escapePromptXml(bioGreeting)}` : "",
        bioPlain ? `About: ${escapePromptXml(bioPlain)}` : "",
      ].filter(Boolean);
      sections.push(bioLines.join("\n"));
    }
  }

  if (projectRows.length > 0) {
    hasContent = true;
    const projectLines = projectRows.map((project) => {
      const name = project.name.trim();
      const description = htmlToPlainText(project.description);
      keywordSources.push(name, description);

      const links: string[] = [];
      for (const rawLink of [
        project.websiteLink,
        project.githubLink,
        project.youtubeLink,
      ]) {
        const trimmed = rawLink?.trim();
        if (trimmed && isSafeLinkUrl(trimmed)) {
          allowedLinkSet.add(trimmed);
          links.push(escapePromptXml(trimmed));
        }
      }

      const parts = [
        `- ${escapePromptXml(name)}`,
        description ? `: ${escapePromptXml(description)}` : "",
        links.length > 0 ? ` (Links: ${links.join(", ")})` : "",
      ];
      return parts.join("");
    });
    sections.push(["PROJECTS:", ...projectLines].join("\n"));
  }

  if (postRows.length > 0) {
    hasContent = true;
    const postLines = postRows.map((post) => {
      const title = post.title.trim();
      const excerpt = clampText(htmlToPlainText(post.content), 350);
      const path = `/posts/${post.id}`;
      const date = toIsoDate(post.createdAt);
      keywordSources.push(title, excerpt);
      if (isSafeLinkUrl(path)) {
        allowedLinkSet.add(path);
      }

      return `- ${escapePromptXml(title)}${date ? ` [${date}]` : ""} (${path}): ${escapePromptXml(excerpt)}`;
    });
    sections.push(["POSTS:", ...postLines].join("\n"));
  }

  if (logRows.length > 0) {
    hasContent = true;
    const logLines = logRows.map((log) => {
      const title = log.title.trim();
      const category = log.category.trim();
      const excerpt = clampText(htmlToPlainText(log.content), 200);
      const date = toIsoDate(log.createdAt);
      keywordSources.push(title, category, excerpt);

      return `- ${escapePromptXml(title)}${category ? ` (${escapePromptXml(category)})` : ""}${date ? ` [${date}]` : ""}: ${escapePromptXml(excerpt)}`;
    });
    sections.push(["LOGS:", ...logLines].join("\n"));
  }

  const contextText = clampText(sections.join("\n\n"), MAX_CONTEXT_CHARS);

  return {
    isEmpty: !hasContent,
    ownerName,
    contextText,
    dynamicKeywords: extractDynamicKeywords(keywordSources),
    allowedLinks: Array.from(allowedLinkSet),
  };
}
