import { ArrowUpRight } from "lucide-react";
import SpotifyWidget from "@/components/widgets/SpotifyWidget";
import { sanitizeBioHtml } from "@/lib/security";
import { siteConfig } from "@/site";
import BioSection from "./_components/BioSection";
import { db } from "@/server/db";
import { bio } from "@/server/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export default async function Home() {
  const rawBio = await db
    .select()
    .from(bio)
    .where(eq(bio.id, "default"))
    .limit(1)
    .then((res) => res[0])
    .catch(() => undefined);

  const initialBio = rawBio
    ? { ...rawBio, content: sanitizeBioHtml(rawBio.content) }
    : undefined;

  return (
    <div className="space-y-10">
      <BioSection initialData={initialBio} />

      <section aria-label="Listening activity">
        <SpotifyWidget />
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          Find me here ~
        </h2>
        <ul className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
          {siteConfig.socials.map((social) => (
            <li key={social.title}>
              <a
                href={social.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group grid min-h-11 grid-cols-[1fr_auto] items-center gap-y-1 border-t border-border py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <span className="text-sm font-medium">{social.title}</span>
                <ArrowUpRight
                  aria-hidden
                  size={16}
                  className="text-muted-foreground group-hover:text-brand"
                />
                <span className="col-span-2 break-words font-mono text-xs text-muted-foreground group-hover:text-brand">
                  {social.username}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
