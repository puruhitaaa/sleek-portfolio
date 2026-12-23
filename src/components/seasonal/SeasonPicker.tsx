"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import {
  scenes,
  scenesOn,
  selection,
  type Selection,
  type Scene,
} from "./calendar";
import SeasonEffects from "./SeasonEffects";
import Stamp from "./Stamp";
import styles from "./season.module.css";

export default function SeasonPicker() {
  const pathname = usePathname();
  const [today, setToday] = useState<Scene[]>(["everyday"]);
  const [choice, setChoice] = useState<Selection>("auto");
  const [motion, setMotion] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [continuous, setContinuous] = useState(false);
  const [replay, setReplay] = useState(0);

  useEffect(() => {
    const updateDay = () => setToday(scenesOn(new Date()));
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReduced(media.matches);
    updateDay();
    updateMotion();
    try {
      setMotion(localStorage.getItem("season-motion") !== "off");
    } catch {
      setMotion(true);
    }
    const timer = window.setInterval(updateDay, 60000);
    document.addEventListener("visibilitychange", updateDay);
    media.addEventListener("change", updateMotion);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", updateDay);
      media.removeEventListener("change", updateMotion);
    };
  }, []);

  useEffect(() => {
    const readUrl = () =>
      setChoice(selection(new URLSearchParams(location.search).get("season")));
    readUrl();
    window.addEventListener("popstate", readUrl);
    return () => window.removeEventListener("popstate", readUrl);
  }, []);

  // Keep a manual preview shareable as the shared header survives client navigation.
  useEffect(() => {
    if (choice === "auto") return;
    const url = new URL(location.href);
    if (!url.searchParams.has("season")) {
      url.searchParams.set("season", choice);
      window.history.replaceState(null, "", url);
    }
  }, [choice, pathname]);

  function choose(value: string) {
    const next = selection(value);
    const url = new URL(location.href);
    if (next === "auto") url.searchParams.delete("season");
    else url.searchParams.set("season", next);
    window.history.replaceState(null, "", url);
    setChoice(next);
    setContinuous(false);
  }

  const [primary = "everyday", secondary] = today;
  const scene = choice === "auto" ? primary : choice;
  const article = pathname.startsWith("/posts/");
  const animate = motion && !reduced && !article;
  const captions = {
    imlek: "Imlek",
    ramadan: "Ramadan",
    idulfitri: "Idulfitri",
    nyepi: "Nyepi",
    waisak: "Waisak",
    independence: "17 Agu · Merdeka",
    everyday: "Seasons",
    christmas: "25 Des · Natal",
    harkitnas: "20 Mei · Harkitnas",
  };
  const caption =
    choice === "auto" && secondary
      ? `${primary === "harkitnas" ? "Harkitnas" : scenes[primary]} · ${scenes[secondary]}`
      : captions[scene];

  return (
    <div
      className={styles.widget}
      data-motion={
        animate
          ? continuous && scene === "christmas"
            ? "repeat"
            : "once"
          : "off"
      }
    >
      {scene !== "everyday" && animate && (
        <SeasonEffects
          key={`${pathname}-${scene}-${replay}`}
          scene={scene}
          continuous={continuous}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Preview seasons, current scene: ${scenes[scene]}${choice === "auto" && secondary ? ", also " + scenes[secondary] : ""}`}
            className="group flex w-full flex-col items-center gap-1.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
          >
            <Stamp scene={scene} key={`${scene}-${replay}`} />
            <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-brand">
              {caption}
              <ChevronDown aria-hidden size={13} />
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          collisionPadding={8}
          className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-64 overflow-y-auto"
        >
          <DropdownMenuLabel>Preview seasons</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={choice} onValueChange={choose}>
            <DropdownMenuRadioItem value="auto">
              Automatic · Jakarta time
            </DropdownMenuRadioItem>
            {Object.entries(scenes).map(([id, label]) => (
              <DropdownMenuRadioItem
                key={id}
                value={id}
                onSelect={() => setReplay((n) => n + 1)}
              >
                {label}
                {today.includes(id as Scene) && id !== "everyday" && (
                  <span className="ml-auto pl-1 text-xs text-brand">Today</span>
                )}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={animate}
            disabled={reduced || article}
            onCheckedChange={(enabled) => {
              setMotion(enabled);
              setContinuous(false);
              try {
                localStorage.setItem("season-motion", enabled ? "on" : "off");
              } catch {
                /* Storage is optional. */
              }
            }}
          >
            {article
              ? "Still while reading"
              : reduced
                ? "Reduced motion enabled"
                : "Seasonal motion"}
          </DropdownMenuCheckboxItem>
          {scene !== "everyday" && animate && (
            <DropdownMenuCheckboxItem
              checked={continuous}
              onCheckedChange={setContinuous}
            >
              {scene === "christmas" ? "Continuous snow" : "Continuous effects"}
            </DropdownMenuCheckboxItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
