import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/server/db";
import { posts } from "@/server/db/schema";
import { isUserAdmin } from "@/server/elysia/context";
import { PostBreadcrumb } from "./_components/PostBreadcrumb";
import { PostDetail } from "./_components/PostDetail";

export const dynamic = "force-dynamic";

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

  return (
    <div className="space-y-6">
      <PostBreadcrumb title={post.title} />
      <PostDetail
        title={post.title}
        content={post.content}
        createdAt={new Date(post.createdAt)}
      />
    </div>
  );
}
