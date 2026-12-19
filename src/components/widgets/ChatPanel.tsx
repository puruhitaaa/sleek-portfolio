"use client";

import * as React from "react";
import Script from "next/script";
import { useTheme } from "next-themes";
import { Loader2, RotateCcw, SendHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const MAX_MESSAGE_CHARS = 500;
const TURNSTILE_SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TURNSTILE_ACTION = "chat";
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/;

const STARTER_PROMPTS = [
  "Tell me about yourself",
  "What projects have you built?",
  "What have you posted recently?",
  "What is in your recent logs?",
] as const;

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  links?: string[];
}

interface ChatApiResponse {
  reply?: string;
  refused?: boolean;
  reason?: "greeting" | "off_topic" | "policy" | "empty";
  links?: string[];
  conversationToken?: string;
  message?: string;
}

interface TurnstileRenderOptions {
  sitekey: string;
  action: string;
  appearance: "always" | "execute" | "interaction-only";
  theme: "light" | "dark" | "auto";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
}

interface TurnstileInstance {
  render: (
    container: HTMLElement,
    options: TurnstileRenderOptions,
  ) => string | undefined;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileInstance;
  }
}

function isSafeClientLinkUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || CONTROL_CHARS_REGEX.test(trimmed)) return false;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "mailto:" ||
      parsed.protocol === "tel:"
    );
  } catch {
    return false;
  }
}

function formatLinkLabel(url: string): string {
  if (url.startsWith("/")) {
    return url;
  }
  if (url.startsWith("mailto:")) {
    return url.slice(7);
  }
  if (url.startsWith("tel:")) {
    return url.slice(4);
  }
  try {
    const parsed = new URL(url);
    const path =
      parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
    return `${parsed.hostname}${path}`;
  } catch {
    return url;
  }
}

function parseRetryAfterSeconds(header: string | null): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;

  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.ceil(numeric);
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    const deltaSeconds = Math.ceil((parsedDate - Date.now()) / 1000);
    return deltaSeconds > 0 ? deltaSeconds : 1;
  }

  return null;
}

export interface ChatPanelProps {
  isOpen: boolean;
  onClose: (returnFocus: boolean) => void;
}

export default function ChatPanel({ isOpen, onClose }: ChatPanelProps) {
  const { resolvedTheme } = useTheme();
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [conversationToken, setConversationToken] = React.useState<
    string | undefined
  >(undefined);
  const [turnstileToken, setTurnstileToken] = React.useState<string | null>(
    null,
  );
  const [turnstileStatus, setTurnstileStatus] = React.useState<
    "verifying" | "ready" | "error" | "missing"
  >(SITE_KEY ? "verifying" : "missing");
  const [isPending, setIsPending] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [retryableMessage, setRetryableMessage] = React.useState<string | null>(
    null,
  );
  const [cooldownSeconds, setCooldownSeconds] = React.useState(0);

  const inputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const logEndRef = React.useRef<HTMLDivElement | null>(null);
  const turnstileContainerRef = React.useRef<HTMLDivElement | null>(null);
  const widgetIdRef = React.useRef<string | null>(null);
  const renderedThemeRef = React.useRef<"light" | "dark" | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const messageCounterRef = React.useRef(0);

  const turnstileTheme: "light" | "dark" =
    resolvedTheme === "dark" ? "dark" : "light";

  const removeTurnstileWidget = React.useCallback(() => {
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.remove(widgetIdRef.current);
      } catch {
        // Ignore teardown failures from third-party script.
      }
    }
    widgetIdRef.current = null;
    renderedThemeRef.current = null;
  }, []);

  const renderTurnstileWidget = React.useCallback(
    (forceRerender = false) => {
      if (!SITE_KEY) {
        setTurnstileStatus("missing");
        return;
      }
      const container = turnstileContainerRef.current;
      const api = window.turnstile;
      if (!container || !api) return;

      if (widgetIdRef.current && !forceRerender) {
        if (renderedThemeRef.current === turnstileTheme) {
          return;
        }
      }

      removeTurnstileWidget();
      setTurnstileToken(null);
      setTurnstileStatus("verifying");

      const widgetId = api.render(container, {
        sitekey: SITE_KEY,
        action: TURNSTILE_ACTION,
        appearance: "interaction-only",
        theme: turnstileTheme,
        callback: (token: string) => {
          setTurnstileToken(token);
          setTurnstileStatus("ready");
        },
        "expired-callback": () => {
          setTurnstileToken(null);
          setTurnstileStatus("verifying");
          if (widgetIdRef.current && window.turnstile) {
            try {
              window.turnstile.reset(widgetIdRef.current);
            } catch {
              setTurnstileStatus("error");
            }
          }
        },
        "error-callback": () => {
          setTurnstileToken(null);
          setTurnstileStatus("error");
        },
      });

      if (typeof widgetId === "string" && widgetId.length > 0) {
        widgetIdRef.current = widgetId;
        renderedThemeRef.current = turnstileTheme;
      } else {
        setTurnstileStatus("error");
      }
    },
    [removeTurnstileWidget, turnstileTheme],
  );

  const resetTurnstileWidget = React.useCallback(() => {
    setTurnstileToken(null);
    if (!SITE_KEY) {
      setTurnstileStatus("missing");
      return;
    }
    const widgetId = widgetIdRef.current;
    const api = window.turnstile;
    if (widgetId && api) {
      setTurnstileStatus("verifying");
      try {
        api.reset(widgetId);
      } catch {
        setTurnstileStatus("error");
      }
    } else if (api) {
      renderTurnstileWidget(true);
    } else {
      setTurnstileStatus("verifying");
    }
  }, [renderTurnstileWidget]);

  React.useEffect(() => {
    if (window.turnstile) {
      renderTurnstileWidget();
    }
  }, [renderTurnstileWidget]);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
      removeTurnstileWidget();
    };
  }, [removeTurnstileWidget]);

  React.useEffect(() => {
    if (!isOpen) return;
    const focusTimer = window.setTimeout(() => {
      if (inputRef.current && !inputRef.current.disabled) {
        inputRef.current.focus();
      } else {
        closeButtonRef.current?.focus();
      }
    }, 0);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  React.useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const interval = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [cooldownSeconds]);

  React.useEffect(() => {
    if (!isOpen) return;
    logEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages, isPending, isOpen]);

  const nextId = (prefix: string) => {
    messageCounterRef.current += 1;
    return `${prefix}-${messageCounterRef.current}`;
  };

  const canSend =
    !isPending &&
    cooldownSeconds === 0 &&
    turnstileStatus === "ready" &&
    Boolean(turnstileToken);

  const sendMessage = async (rawText: string, appendUserBubble = true) => {
    const trimmed = rawText.trim();
    if (!trimmed || trimmed.length > MAX_MESSAGE_CHARS) return;
    if (!canSend || !turnstileToken) return;

    setErrorMessage(null);
    setRetryableMessage(null);
    setIsPending(true);

    if (appendUserBubble) {
      setMessages((prev) => [
        ...prev,
        { id: nextId("u"), role: "user", content: trimmed },
      ]);
      setInput("");
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: trimmed,
          turnstileToken,
          conversationToken,
          website,
        }),
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => ({}))) as ChatApiResponse;

      if (response.status === 429) {
        const retrySeconds =
          parseRetryAfterSeconds(response.headers.get("retry-after")) ?? 60;
        setCooldownSeconds(retrySeconds);
        setRetryableMessage(trimmed);
        setErrorMessage(null);
        return;
      }

      if (response.status === 403) {
        setErrorMessage("Verification failed. Please try again.");
        setRetryableMessage(trimmed);
        return;
      }

      if (!response.ok) {
        setErrorMessage(
          data.message || "Chat is unavailable right now. Please try again.",
        );
        setRetryableMessage(trimmed);
        return;
      }

      if (typeof data.conversationToken === "string") {
        setConversationToken(data.conversationToken);
      }

      const safeLinks = Array.isArray(data.links)
        ? data.links.filter(
            (link): link is string =>
              typeof link === "string" && isSafeClientLinkUrl(link),
          )
        : undefined;

      setMessages((prev) => [
        ...prev,
        {
          id: nextId("a"),
          role: "assistant",
          content:
            typeof data.reply === "string" && data.reply.trim()
              ? data.reply
              : "I could not generate a reply just now.",
          links: safeLinks && safeLinks.length > 0 ? safeLinks : undefined,
        },
      ]);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setErrorMessage("Could not reach chat. Please check your connection.");
      setRetryableMessage(trimmed);
    } finally {
      abortRef.current = null;
      setIsPending(false);
      // Turnstile tokens are single-use; always reset after every POST attempt.
      resetTurnstileWidget();
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage(input, true);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (input.trim() && canSend) {
        void sendMessage(input, true);
      }
    }
  };

  const handleReset = () => {
    abortRef.current?.abort();
    setMessages([]);
    setConversationToken(undefined);
    setErrorMessage(null);
    setRetryableMessage(null);
    setIsPending(false);
    inputRef.current?.focus();
  };

  const handleRetry = () => {
    if (!retryableMessage) return;
    void sendMessage(retryableMessage, false);
  };

  const statusNotice =
    turnstileStatus === "missing"
      ? "Chat verification is not configured right now."
      : turnstileStatus === "error"
        ? "Verification check failed to load. Refresh the page or disable script blockers."
        : null;

  return (
    <section
      id="portfolio-chat-panel"
      aria-label="Portfolio chat"
      hidden={!isOpen}
      className={cn(
        "fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 max-h-[min(78dvh,36rem)] flex-col overflow-hidden rounded-lg border border-input bg-popover text-popover-foreground shadow-lg transition-opacity sm:inset-x-auto sm:bottom-20 sm:right-6 sm:max-h-[min(72dvh,34rem)] sm:w-[23.5rem] sm:max-w-[calc(100vw-3rem)]",
        isOpen ? "flex" : "hidden",
      )}
    >
      {SITE_KEY ? (
        <Script
          src={TURNSTILE_SCRIPT_SRC}
          strategy="afterInteractive"
          onReady={() => renderTurnstileWidget()}
          onError={() => {
            setTurnstileToken(null);
            setTurnstileStatus("error");
          }}
        />
      ) : null}

      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 className="text-sm font-medium tracking-tight text-foreground">
          Ask me ~
        </h2>
        <div className="flex items-center gap-1">
          {messages.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleReset}
              aria-label="Reset conversation"
              className="text-muted-foreground hover:text-foreground focus-visible:ring-offset-popover"
            >
              <RotateCcw aria-hidden="true" />
            </Button>
          ) : null}
          <Button
            ref={closeButtonRef}
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onClose(true)}
            aria-label="Close chat"
            className="text-muted-foreground hover:text-foreground focus-visible:ring-offset-popover"
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm"
      >
        {messages.length === 0 ? (
          <div className="space-y-3">
            <p className="leading-relaxed text-muted-foreground">
              Ask me about my bio, projects, posts, or logs.
            </p>
            <div className="grid gap-1.5">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={!canSend}
                  onClick={() => void sendMessage(prompt, true)}
                  className="min-h-11 rounded-md border border-border bg-background px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message) =>
            message.role === "user" ? (
              <div key={message.id} className="flex flex-col items-end gap-1">
                <span className="font-mono text-[11px] text-muted-foreground">
                  You
                </span>
                <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-md bg-secondary px-3 py-2 leading-relaxed text-foreground">
                  {message.content}
                </p>
              </div>
            ) : (
              <div
                key={message.id}
                className="space-y-1.5 border-b border-border pb-3 last:border-b-0 last:pb-0"
              >
                <span className="font-mono text-[11px] text-muted-foreground">
                  Reply
                </span>
                <p className="whitespace-pre-wrap break-words leading-relaxed text-foreground">
                  {message.content}
                </p>
                {message.links && message.links.length > 0 ? (
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
                    {message.links.map((link) => {
                      const external = /^https?:\/\//i.test(link);
                      return (
                        <li key={link}>
                          <a
                            href={link}
                            target={external ? "_blank" : undefined}
                            rel={external ? "noopener noreferrer" : undefined}
                            className="break-all font-mono text-xs text-foreground underline decoration-brand underline-offset-4 transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover"
                          >
                            {formatLinkLabel(link)}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            ),
          )
        )}

        {isPending ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            <span>Replying...</span>
          </div>
        ) : null}

        {statusNotice ? (
          <p
            role="alert"
            className="text-xs leading-relaxed text-destructive-text"
          >
            {statusNotice}
          </p>
        ) : null}

        {cooldownSeconds > 0 ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-destructive-text"
          >
            <span className="tabular-nums">
              Too many messages. Try again in {cooldownSeconds}s.
            </span>
          </div>
        ) : errorMessage ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-destructive-text"
          >
            <span className="leading-relaxed">{errorMessage}</span>
            {retryableMessage ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canSend}
                onClick={handleRetry}
                className="min-h-11 shrink-0 text-foreground focus-visible:ring-offset-popover sm:min-h-8"
              >
                Retry
              </Button>
            ) : null}
          </div>
        ) : retryableMessage && cooldownSeconds === 0 ? (
          <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-muted-foreground">
            <span>Ready to resend your last question.</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canSend}
              onClick={handleRetry}
              className="min-h-11 shrink-0 text-foreground focus-visible:ring-offset-popover sm:min-h-8"
            >
              Retry
            </Button>
          </div>
        ) : null}

        <div ref={logEndRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-2 border-t border-border px-4 py-3"
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="chat-question-input"
            className="text-xs font-medium text-muted-foreground"
          >
            Your question
          </label>
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
            {input.length}/{MAX_MESSAGE_CHARS}
          </span>
        </div>

        <input
          type="text"
          name="website"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="hidden"
        />

        <div className="flex items-end gap-2">
          <Textarea
            ref={inputRef}
            id="chat-question-input"
            rows={2}
            maxLength={MAX_MESSAGE_CHARS}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={(event) => {
              event.currentTarget.scrollIntoView({ block: "nearest" });
            }}
            placeholder="Ask about my projects or background..."
            disabled={isPending || turnstileStatus === "missing"}
            className="min-h-[3.25rem] resize-none text-base focus-visible:ring-offset-popover md:text-sm"
          />
          <Button
            type="submit"
            size="icon"
            disabled={!canSend || input.trim().length === 0}
            aria-label="Send question"
            className="shrink-0 focus-visible:ring-offset-popover"
          >
            <SendHorizontal aria-hidden="true" />
          </Button>
        </div>

        <div ref={turnstileContainerRef} className="empty:hidden" />

        <div className="space-y-0.5">
          {turnstileStatus === "verifying" && SITE_KEY ? (
            <p className="font-mono text-[11px] text-muted-foreground">
              Verifying...
            </p>
          ) : null}
          <p className="font-mono text-[11px] text-muted-foreground">
            Replies are generated with Gemini. Avoid sharing private info.
          </p>
        </div>
      </form>
    </section>
  );
}
