import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <section className="space-y-4 rounded-lg border border-border bg-card p-6">
      <p className="font-mono text-xs text-brand">404</p>
      <h1 className="text-2xl font-medium tracking-tight text-foreground">
        Page not found ~
      </h1>
      <p className="text-sm leading-relaxed text-muted-foreground">
        The page or post you are looking for does not exist or is no longer
        published.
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
  );
}
