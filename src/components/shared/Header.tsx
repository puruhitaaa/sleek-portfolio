"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogIn, LogOut, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { isSafeHttpUrl } from "@/lib/security";
import { siteConfig } from "@/site";
import { signIn, signOut, useSession } from "@/lib/auth-client";
import { Button } from "../ui/button";
import { ModeToggle } from "./ModeToggle";
import SeasonPicker from "../seasonal/SeasonPicker";
import ChatWidget from "../widgets/ChatWidget";
import HeaderProfile from "./HeaderProfile";

function Header() {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const isActive = (path: string) =>
    path === "/" ? pathname === "/" : pathname.startsWith(path);

  const { data: authData } = useSession();

  const resumeUrl = process.env.NEXT_PUBLIC_RESUME_URL;
  const hasResume = Boolean(resumeUrl && isSafeHttpUrl(resumeUrl));

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileMenuOpen]);

  const handleLogin = async () => {
    await signIn.social({ provider: "google", callbackURL: pathname });
  };

  const handleLogout = async () => {
    await signOut();
  };

  const activeNavTitle =
    siteConfig.nav.find((item) => isActive(item.href))?.title ?? "Navigate";

  return (
    <header className="space-y-5 pb-4 pt-2 sm:space-y-6 sm:pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-32 has-[input]:basis-full">
          <HeaderProfile />
        </div>
        <SeasonPicker />
      </div>

      <div className="relative">
        <nav
          aria-label="Primary navigation"
          className="border-b border-border pb-2"
        >
          {/* Desktop Navigation */}
          <div className="hidden items-center justify-between gap-2 pr-14 md:flex lg:pr-0">
            <ul className="flex flex-wrap items-center gap-2">
              {siteConfig.nav.map((item) => {
                const active = isActive(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative inline-flex min-h-9 items-center whitespace-nowrap rounded-sm px-2 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                        active
                          ? "font-semibold text-foreground"
                          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                      )}
                    >
                      <span>{item.title}</span>
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-2 -bottom-[9px] h-0.5 rounded-full bg-brand"
                        />
                      )}
                    </Link>
                  </li>
                );
              })}
              {hasResume && resumeUrl && (
                <li>
                  <Link
                    className="inline-flex min-h-9 items-center whitespace-nowrap rounded-sm px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                    href={resumeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Resume
                  </Link>
                </li>
              )}
            </ul>

            <div className="flex shrink-0 items-center gap-2">
              <ModeToggle />
              {authData?.session ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  title="Sign out"
                  className="text-destructive-text hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive-text"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleLogin}
                  aria-label="Sign in with Google"
                  title="Sign in with Google"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>

          {/* Mobile Navigation */}
          <div className="md:hidden">
            <div className="flex items-center justify-between gap-2 pr-14">
              <Button
                ref={menuButtonRef}
                type="button"
                variant="ghost"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-nav-menu"
                className="gap-2 px-3"
              >
                {mobileMenuOpen ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Menu className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Menu</span>
                <span className="hidden font-mono text-xs text-muted-foreground min-[420px]:inline">
                  ({activeNavTitle})
                </span>
              </Button>

              <div className="flex items-center gap-2">
                <ModeToggle />
                {authData?.session ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handleLogout}
                    aria-label="Sign out"
                    title="Sign out"
                    className="text-destructive-text hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive-text"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handleLogin}
                    aria-label="Sign in with Google"
                    title="Sign in with Google"
                  >
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>

            {mobileMenuOpen && (
              <ul
                id="mobile-nav-menu"
                className="mt-2 flex flex-col gap-1 border-t border-border pt-2"
              >
                {siteConfig.nav.map((item) => {
                  const active = isActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setMobileMenuOpen(false)}
                        className={cn(
                          "flex min-h-11 items-center justify-between rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "font-semibold text-foreground"
                            : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                        )}
                      >
                        <span>{item.title}</span>
                        {active && (
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full bg-brand"
                          />
                        )}
                      </Link>
                    </li>
                  );
                })}
                {hasResume && resumeUrl && (
                  <li>
                    <Link
                      href={resumeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex min-h-11 items-center rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Resume
                    </Link>
                  </li>
                )}
              </ul>
            )}
          </div>
        </nav>
        <ChatWidget />
      </div>
    </header>
  );
}

export default Header;
