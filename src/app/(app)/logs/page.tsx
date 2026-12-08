import { type Metadata } from "next";
import { Suspense } from "react";
import { siteConfig } from "@/site";
import LogHeader from "./_components/LogHeader";
import LogList from "./_components/LogList";
import { LoadSkeleton } from "./_components/LoadSkeleton";

export const metadata: Metadata = {
  title: `Logs - ${siteConfig.name}`,
  description: `${siteConfig.name}'s engineering logs and updates.`,
  icons: [{ rel: "icon", url: "/favicon.ico" }],
};

export default function LogsPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-medium tracking-tight text-foreground">
        Logs ~
      </h1>
      <Suspense fallback={<LoadSkeleton />}>
        <LogHeader />
        <LogList />
      </Suspense>
    </div>
  );
}
