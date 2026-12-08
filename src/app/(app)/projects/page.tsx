import { type Metadata } from "next";
import { Suspense } from "react";
import { siteConfig } from "@/site";
import ProjectHeader from "./_components/ProjectHeader";
import ProjectList from "./_components/ProjectList";
import { LoadSkeleton } from "./_components/LoadSkeleton";

export const metadata: Metadata = {
  title: `Projects - ${siteConfig.name}`,
  description: `${siteConfig.name}'s selected software projects.`,
  icons: [{ rel: "icon", url: "/favicon.ico" }],
};

export default function ProjectsPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-medium tracking-tight text-foreground">
        Projects ~
      </h1>
      <Suspense fallback={<LoadSkeleton />}>
        <ProjectHeader />
        <ProjectList />
      </Suspense>
    </div>
  );
}
