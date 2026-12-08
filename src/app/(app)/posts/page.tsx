import { type Metadata } from "next";
import { Suspense } from "react";
import { siteConfig } from "@/site";
import PostHeader from "./_components/PostHeader";
import PostList from "./_components/PostList";
import { LoadSkeleton } from "./_components/LoadSkeleton";

export const metadata: Metadata = {
  title: `Posts - ${siteConfig.name}`,
  description: `${siteConfig.name}'s articles and writing.`,
  icons: [{ rel: "icon", url: "/favicon.ico" }],
};

export default function PostsPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-medium tracking-tight text-foreground">
        Posts ~
      </h1>
      <Suspense fallback={<LoadSkeleton />}>
        <PostHeader />
        <PostList />
      </Suspense>
    </div>
  );
}
