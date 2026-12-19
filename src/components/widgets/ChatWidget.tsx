"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { MessageSquare, X } from "lucide-react";
import { Button } from "@/components/ui/button";

const ChatPanel = dynamic(() => import("./ChatPanel"), { ssr: false });

export default function ChatWidget() {
  const [isOpen, setIsOpen] = React.useState(false);
  const [hasOpened, setHasOpened] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  const handleToggle = () => {
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        setHasOpened(true);
      }
      return next;
    });
  };

  const handleClose = React.useCallback((returnFocus: boolean) => {
    setIsOpen(false);
    if (returnFocus) {
      window.setTimeout(() => {
        triggerRef.current?.focus();
      }, 0);
    }
  }, []);

  return (
    <>
      {hasOpened ? <ChatPanel isOpen={isOpen} onClose={handleClose} /> : null}
      <Button
        ref={triggerRef}
        type="button"
        variant="default"
        onClick={handleToggle}
        aria-expanded={isOpen}
        aria-controls="portfolio-chat-panel"
        aria-label={isOpen ? "Close chat" : "Open chat"}
        className="fixed bottom-4 right-4 z-40 min-h-11 min-w-11 rounded-lg border border-input px-3.5 shadow-lg focus-visible:ring-offset-background sm:bottom-6 sm:right-6"
      >
        {isOpen ? (
          <X aria-hidden="true" />
        ) : (
          <MessageSquare aria-hidden="true" />
        )}
        <span>Ask</span>
      </Button>
    </>
  );
}
