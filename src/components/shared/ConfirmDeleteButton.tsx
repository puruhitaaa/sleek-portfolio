"use client";

import { useState } from "react";
import { Trash } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ConfirmDeleteButtonProps {
  onConfirm: () => Promise<void> | void;
  isPending?: boolean;
  itemLabel?: string;
}

export function ConfirmDeleteButton({
  onConfirm,
  isPending = false,
  itemLabel = "item",
}: ConfirmDeleteButtonProps) {
  const [confirming, setConfirming] = useState(false);

  if (confirming) {
    return (
      <div className="space-y-2 rounded-md border border-border bg-muted/60 p-2">
        <p className="text-xs font-medium text-foreground">
          Delete this {itemLabel}?
        </p>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => setConfirming(false)}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="flex-1"
            disabled={isPending}
            onClick={async () => {
              await onConfirm();
              setConfirming(false);
            }}
          >
            {isPending ? "Deleting..." : "Confirm"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={isPending}
      onClick={() => setConfirming(true)}
      className="w-full justify-start text-destructive-text hover:bg-destructive/10 hover:text-destructive-text"
    >
      <Trash className="h-4 w-4" aria-hidden="true" />
      <span>Delete</span>
    </Button>
  );
}
