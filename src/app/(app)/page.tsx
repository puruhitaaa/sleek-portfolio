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
        <h2 className="text-lg font-medium tracking-tight text-foreground">
          Find me here ~
        </h2>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
          {siteConfig.socials.map((social) => (
            <li key={social.title}>
              <a
                href={social.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex min-h-11 flex-col justify-center gap-0.5 rounded-md py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <span className="font-mono text-xs text-muted-foreground">
                  {social.title}
                </span>
                <span className="break-words text-sm text-foreground underline decoration-border underline-offset-4 transition-colors group-hover:text-brand group-hover:decoration-brand">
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
