import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { scenes, selection } from "./calendar";
import SeasonEffects from "./SeasonEffects";

test("every holiday preview renders a distinct decorative motif with bounded default motion", () => {
  const artwork = new Set<string>();
  for (const id of Object.keys(scenes)) {
    if (id === "everyday") continue;
    const scene = selection(id);
    if (scene === "auto" || scene === "everyday") throw new Error(id);
    const html = renderToStaticMarkup(
      <SeasonEffects scene={scene} continuous={false} />,
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain(`data-season="${id}"`);
    expect(html).toContain('data-repeat="false"');
    const motif = html.match(/<svg[^>]*>(.*?)<\/svg>/)?.[1];
    if (!motif) throw new Error(`Missing artwork for ${id}`);
    expect(artwork.has(motif)).toBe(false);
    artwork.add(motif);
    const timings = [
      ...html.matchAll(
        /animation-delay:([\d.]+)s;animation-duration:([\d.]+)s/g,
      ),
    ];
    expect(timings.length).toBeGreaterThan(0);
    for (const [, delay, duration] of timings)
      expect(Number(delay) + Number(duration) < 5).toBe(true);
    const loop = renderToStaticMarkup(
      <SeasonEffects scene={scene} continuous />,
    );
    expect(loop).toContain('data-repeat="true"');
  }
});
