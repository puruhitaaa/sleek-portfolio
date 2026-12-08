import Link from "next/link";
import Header from "@/components/shared/Header";
import Footer from "@/components/shared/Footer";
import { Button } from "@/components/ui/button";

export default function GlobalNotFound() {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
      >
        Skip to content
      </a>
      <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-4 py-8 sm:px-6 sm:py-14 lg:max-w-3xl lg:py-20">
        <Header />
        <main id="main-content" className="flex flex-1 flex-col py-6 sm:py-8">
          <section className="space-y-4 rounded-lg border border-border bg-card p-6">
            <p className="font-mono text-xs text-brand">404</p>
            <h1 className="text-2xl font-medium tracking-tight text-foreground">
              Page not found ~
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              The page or post you are looking for does not exist or is no
              longer published.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Button asChild size="sm">
                <Link href="/">Back to Home</Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/posts">Browse Posts</Link>
              </Button>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    </div>
  );
}
