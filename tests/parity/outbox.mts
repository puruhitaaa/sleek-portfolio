// Isolated TypeScript writer using the same services as MCP.
import assert from "node:assert/strict";
assert.equal(process.env.NODE_ENV, "test");
assert.ok(process.env.CV_SITE_SYNC_URL?.startsWith("http://127.0.0.1:"));
assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL);
const { retryPendingCvSiteSyncs, syncProjectWithOutbox } =
  await import("../../src/server/cv-site-sync");
if (process.argv.includes("--retry")) await retryPendingCvSiteSyncs();
else
  await syncProjectWithOutbox("upsert", {
    id: "fromtypescript",
    name: "Demo",
    image: "https://example.com/image.jpg",
    description: "Shared outbox",
    websiteLink: null,
    githubLink: null,
    youtubeLink: null,
    isPinned: false,
    isPublished: true,
  });
process.exit(0);
