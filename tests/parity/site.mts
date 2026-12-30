import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright";

export async function checkSite(
  base: string,
  cookie: string,
  mcpKey: string,
  id: string,
) {
  const get = (path: string) => fetch(base + path, { headers: { cookie } });
  const session = await get("/api/auth/get-session");
  assert.equal(session.status, 200);
  assert.equal((await session.json()).user.role, "admin");
  assert.equal(
    (await fetch(base + "/api/mcp", { method: "OPTIONS" })).status,
    204,
  );
  assert.equal((await fetch(base + "/api/mcp")).status, 401);
  async function tool(name: string, args: Record<string, string>) {
    const r = await fetch(base + "/api/mcp", {
      method: "POST",
      headers: {
        authorization: "Bearer " + mcpKey,
        accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const text = await r.text();
    assert.equal(r.status, 200, text);
    const envelope = JSON.parse(
      text
        .split("\n")
        .find((line) => line.startsWith("data:"))
        ?.slice(5) ?? text,
    );
    assert.ok(!envelope.error && !envelope.result.isError, text);
    return text;
  }
  assert.match(await tool("get_post", { id }), /private post/);
  await tool("update_bio", { role: "Updated from MCP" });
  assert.equal((await (await get("/api/bio")).json()).role, "Updated from MCP");
  const upload = await fetch(base + "/api/cloudinary/upload", {
    method: "POST",
    headers: { cookie, origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({
      folder: "projects",
      image:
        "data:image/png;base64," +
        Buffer.alloc(5 * 1024 * 1024, 1).toString("base64"),
    }),
  });
  assert.equal(upload.status, 200, await upload.text());
  const size = 5 * 1024 * 1024;
  for (const [auth, folder, bytes, expected] of [
    ["", "projects", size, 401],
    [cookie, "other", size, 400],
    [cookie, "projects", size + 1, 400],
  ] as const) {
    const sign = await fetch(base + "/api/cloudinary/sign", {
      method: "POST",
      headers: {
        cookie: auth,
        origin: base,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ folder, bytes }),
    });
    assert.equal(sign.status, expected);
    assert.equal(sign.headers.get("cache-control"), "no-store");
  }
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.TEST_BROWSER_PATH,
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    const errors: string[] = [];
    const optimizerRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/_next/image")
        optimizerRequests.push(request.url());
    });
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvXAAAAAElFTkSuQmCC",
      "base64",
    );
    page.on("pageerror", (e) => errors.push(e.message));
    const large = Buffer.alloc(size);
    png.copy(large);
    let direct = false;
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url === "https://api.cloudinary.com/v1_1/test/image/upload") {
        return (async () => {
          const req = route.request();
          const form = await new Response(req.postDataBuffer(), {
            headers: req.headers(),
          }).formData();
          const { file, signature, api_key, ...fields } =
            Object.fromEntries(form);
          assert.equal(
            file,
            "data:image/png;base64," + large.toString("base64"),
          );
          assert.equal(api_key, "cloud-key");
          assert.equal(fields.folder, "projects");
          assert.equal(fields.overwrite, "false");
          assert.equal(fields.allowed_formats, "gif,jpg,jpeg,png,webp");
          assert.ok(!req.headers().cookie);
          const params = Object.keys(fields)
            .sort()
            .map((k) => k + "=" + fields[k])
            .join("&");
          assert.equal(
            signature,
            createHash("sha1")
              .update(params + "cloud-secret")
              .digest("hex"),
          );
          direct = true;
          return route.fulfill({
            headers: { "access-control-allow-origin": base },
            json: {
              bytes: size,
              public_id: "projects/" + fields.public_id,
              secure_url:
                "https://res.cloudinary.com/test/image/upload/projects/" +
                fields.public_id +
                ".png",
            },
          });
        })();
      }
      if (url.startsWith(base + "/api/")) {
        assert.ok(
          Number(route.request().headers()["content-length"] ?? 0) <= 4_500_000,
        );
      }
      // The fake provider has no CDN. Redirect only its synthetic originals
      // to an actual image served by the production Next build.
      if (
        url.startsWith("https://res.cloudinary.com/test/image/upload/projects/")
      )
        return route.fulfill({
          status: 302,
          headers: { location: base + "/assets/images/home-pic.webp" },
        });
      return url.startsWith(base + "/") ? route.continue() : route.abort();
    });
    await page.goto(base + "/posts/" + id);
    const avatar = page
      .locator('img[src="/assets/images/home-pic.webp"]')
      .first();
    await avatar.waitFor();
    await avatar.evaluate((img: HTMLImageElement) => img.decode());
    assert.ok(
      !(await page.locator("body").innerText()).includes("private post"),
    );
    assert.ok(!(await page.title()).includes("private post"));
    await page.context().addCookies([
      {
        name: cookie.split("=")[0],
        value: cookie.slice(cookie.indexOf("=") + 1),
        url: base,
      },
    ]);
    await page.goto(base + "/posts/" + id);
    await page
      .getByText("private post", { exact: true })
      .first()
      .waitFor({ timeout: 10000 });
    for (const section of ["posts", "logs", "projects", "guestbook"]) {
      const response = page.waitForResponse(
        (r) => r.url().startsWith(base + "/api/" + section),
        { timeout: 12000 },
      );
      await page.goto(base + "/" + section);
      assert.equal((await response).status(), 200);
      if (section === "posts") {
        await button("Create new post").click();
        await page.getByPlaceholder("Enter post title").fill("Browser post");
        const editor = page
          .getByRole("dialog")
          .locator('[contenteditable="true"]')
          .first();
        await editor.click();
        await page.keyboard.type("Rich text from the browser");
        await button("Create Post").click();
        await page.getByText("Browser post", { exact: true }).first().waitFor();
      }
      if (section === "logs") {
        await button("Create new log").click();
        await page.getByPlaceholder("Enter log title").fill("Browser log");
        await page.getByRole("dialog").getByRole("combobox").click();
        await page.getByRole("option").first().click();
        await page
          .getByPlaceholder("Write your log content...")
          .fill("Saved by a real form");
        await button("Create Log").click();
        await page.getByText("Browser log", { exact: true }).first().waitFor();
      }
      if (section === "projects") {
        await button("Create new project").click();
        await page
          .getByPlaceholder("Enter project name")
          .fill("Browser project");
        await page
          .getByPlaceholder("Write project description...")
          .fill("Uploaded through the editor");
        await page.locator("input[type=file]").first().setInputFiles({
          name: "project.png",
          mimeType: "image/png",
          buffer: large,
        });
        await button("Remove uploaded image").waitFor();
        assert.ok(direct);
        await button("Create Project").click();
        await page
          .getByText("Browser project", { exact: true })
          .first()
          .waitFor();
        const cover = page
          .getByAltText("Browser project", { exact: true })
          .first();
        await cover.scrollIntoViewIfNeeded();
        await cover.evaluate((img: HTMLImageElement) => img.decode());
      }
      if (section === "guestbook") {
        await button("Add guestbook comment").click();
        await page
          .getByPlaceholder("Write your note...")
          .fill("Browser comment");
        await button("Post Comment").click();
        await page
          .getByText("Browser comment", { exact: true })
          .first()
          .waitFor();
      }
    }
    await page.goto(base);
    await page
      .getByText("Updated from MCP", { exact: false })
      .first()
      .waitFor({ timeout: 8000 });
    await page.context().clearCookies();
    await page.goto(base + "/guestbook");
    await page
      .getByText("Sign in with Google to leave a note in the guestbook.")
      .waitFor();
    assert.equal(await button("Add guestbook comment").count(), 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(optimizerRequests, []);
    console.log(
      "Next production build: authenticated Better Auth session, MCP read/write, upload, SSR and browser navigation passed",
    );
  } finally {
    await browser.close();
  }
}
