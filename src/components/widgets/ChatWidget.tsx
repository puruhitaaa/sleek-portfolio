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
    setHasOpened(true);
    setIsOpen((prev) => !prev);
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
        className="absolute right-0 top-0 min-h-11 min-w-11 rounded-lg px-2 focus-visible:ring-offset-background sm:min-h-9 lg:fixed lg:bottom-6 lg:right-6 lg:top-auto lg:z-40 lg:px-3.5 lg:shadow-lg"
      >
        {isOpen ? (
          <X aria-hidden="true" />
        ) : (
          <MessageSquare aria-hidden="true" />
        )}
        <span className="hidden lg:inline">Ask</span>
      </Button>
    </>
  );
}
