"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <section
      role="alert"
      className="space-y-4 rounded-lg border border-border bg-card p-6"
    >
      <p className="font-mono text-xs text-destructive-text">Error</p>
      <h1 className="text-2xl font-medium tracking-tight text-foreground">
        Something went wrong ~
      </h1>
      <p className="text-sm leading-relaxed text-muted-foreground">
        An unexpected error occurred while loading this page. Try reloading the
        view.
      </p>
      <div className="pt-1">
        <Button type="button" size="sm" onClick={() => reset()}>
          Try again
        </Button>
      </div>
    </section>
  );
}
