// Read-only deployment check. No network interception or image fixtures.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const preview = process.env.TEST_PREVIEW_URL;
const baseURL = new URL(preview ?? process.argv[2]!).origin;
const browser = await chromium.launch({
  executablePath: process.env.TEST_BROWSER_PATH,
});
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      baseURL,
      viewport: { width, height: 900 },
    });
    page.setDefaultTimeout(15000);
    // Establish a preview cookie without passing credentials to image hosts.
    if (preview) await page.request.get(preview);
    const failures = new Set<string>();
    page.on("request", (req) => {
      if (new URL(req.url()).pathname === "/_next/image")
        failures.add("Unexpected Next optimizer request");
    });
    page.on("response", (res) => {
      if (res.request().resourceType() === "image" && res.status() >= 400)
        failures.add(res.status() + " " + res.url().split("?")[0]);
    });
    const projects = await page.request.get("/api/projects?limit=50");
    assert.equal(projects.status(), 200);
    assert.match(
      projects.headers()["content-type"] ?? "",
      /application\/json/,
      "Expected a public site or authenticated preview",
    );
    const { items } = await projects.json();
    assert.ok(items.length, "Expected published projects");
    const posts = await page.request.get("/api/posts?limit=50");
    assert.equal(posts.status(), 200);
    const articles = (await posts.json()).items.filter(
      (p: { content: string }) => /<img\b/i.test(p.content),
    );
    for (const path of [
      "/projects",
      "/guestbook",
      "/",
      ...articles.map((p: { id: string }) => "/posts/" + p.id),
    ]) {
      // Bio and post content can arrive in the server-rendered HTML.
      const loaded =
        path === "/projects" || path === "/guestbook"
          ? page.waitForResponse(
              (res) => new URL(res.url()).pathname === "/api" + path,
            )
          : null;
      const response = await page.goto(path);
      assert.equal(response?.status(), 200);
      if (loaded) assert.equal((await loaded).status(), 200);
      if (path === "/projects") {
        for (const [index, { name }] of items.entries()) {
          if (index && index % 10 === 0)
            await page.evaluate(() =>
              window.scrollTo(0, document.body.scrollHeight),
            );
          const cover = page
            .locator("img")
            .and(page.getByAltText(name, { exact: true }))
            .first();
          await cover.scrollIntoViewIfNeeded();
        }
      }
      await page.waitForLoadState("networkidle");
      const images = page.locator("img");
      const count = await images.count();
      assert.ok(count > 0, "No images on " + path);
      for (const img of await images.all()) {
        await img.scrollIntoViewIfNeeded();
        const broken = await img.evaluate(async (el: HTMLImageElement) => {
          try {
            await el.decode();
            if (el.naturalWidth && el.naturalHeight) return null;
          } catch {}
          return el.alt || el.src;
        });
        if (broken) failures.add("Cannot decode " + broken);
      }
      assert.deepEqual([...failures], [], path);
      console.log(width, path, count, "images decoded");
    }
    await page.close();
  }
} finally {
  await browser.close();
}
