"use client";

import { siteConfig } from "@/site";
import RealTimeClock from "./RealtimeClock";

function Footer() {
  return (
    <footer className="mt-auto border-t border-border py-6 sm:py-8">
      <div className="flex flex-col gap-2 font-mono text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>{siteConfig.footer.credit}</p>
        <RealTimeClock />
      </div>
    </footer>
  );
}

export default Footer;
