"use client";

import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface QueryStateCardProps {
  variant: "error" | "empty";
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  isBusy?: boolean;
  className?: string;
}

export function QueryStateCard({
  variant,
  title,
  description,
  actionLabel,
  onAction,
  isBusy = false,
  className,
}: QueryStateCardProps) {
  const isError = variant === "error";

  return (
    <div
      role={isError ? "alert" : "status"}
      className={cn(
        "flex flex-col items-start gap-3 rounded-lg border border-border bg-card p-5 text-left sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          {isError && (
            <AlertCircle
              className="h-4 w-4 shrink-0 text-destructive-text"
              aria-hidden="true"
            />
          )}
          <p className="text-sm font-medium text-foreground">{title}</p>
        </div>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>

      {actionLabel && onAction ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onAction}
          disabled={isBusy}
          className="shrink-0"
        >
          {isError && (
            <RefreshCw
              className={cn("h-3.5 w-3.5", isBusy && "animate-spin")}
              aria-hidden="true"
            />
          )}
          <span>{isBusy ? "Retrying..." : actionLabel}</span>
        </Button>
      ) : null}
    </div>
  );
}
