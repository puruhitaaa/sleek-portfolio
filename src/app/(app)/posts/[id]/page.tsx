import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { sanitizePostHtml } from "@/lib/security";
import { db } from "@/server/db";
import { posts } from "@/server/db/schema";
import { isUserAdmin } from "@/server/elysia/context";
import { siteConfig } from "@/site";
import { PostBreadcrumb } from "./_components/PostBreadcrumb";
import { PostDetail } from "./_components/PostDetail";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const params = await props.params;
  const post = await db
    .select({
      title: posts.title,
      isPublished: posts.isPublished,
    })
    .from(posts)
    .where(eq(posts.id, params.id))
    .limit(1)
    .then((res) => res[0])
    .catch(() => undefined);

  if (!post || !post.isPublished) {
    return {
      title: `Post - ${siteConfig.name}`,
      description: `${siteConfig.name}'s writing.`,
    };
  }

  return {
    title: `${post.title} - ${siteConfig.name}`,
    description: `${post.title} by ${siteConfig.name}.`,
  };
}

export default async function PostDetailPage(props: {
  params: Promise<{ id: string }>;
}) {
  const params = await props.params;

  const [post, session] = await Promise.all([
    db
      .select()
      .from(posts)
      .where(eq(posts.id, params.id))
      .limit(1)
      .then((res) => res[0]),
    auth.api.getSession({ headers: await headers() }).catch(() => null),
  ]);

  if (!post || (!post.isPublished && !isUserAdmin(session?.user))) {
    notFound();
  }

  const sanitizedContent = sanitizePostHtml(post.content);

  return (
    <div className="space-y-6">
      <PostBreadcrumb title={post.title} />
      <PostDetail
        title={post.title}
        contentHtml={sanitizedContent}
        createdAt={new Date(post.createdAt)}
      />
    </div>
  );
}
