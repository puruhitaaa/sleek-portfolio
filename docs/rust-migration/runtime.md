# Running the Rust portfolio API

The [root README](../../README.md) covers local setup. The [route inventory](routes.csv) describes the 29 public operations. The [implementation plan](implementation-plan.md) and original file map use Go revision `c1f9438` as their baseline. This checkout contains the Rust candidate. Removing Go from the checkout does not transfer production traffic.

## Request path and ownership

The [Vercel Services configuration](../../vercel.json) builds Next.js from the repository root and the Axum container from [backend](../../backend). One deployment serves both on the same origin. Ordered rewrites preserve the request path. Better Auth at `/api/auth/*` and MCP at `/api/mcp` go to Next before the other `/api/*` requests go to Rust. All other paths use Next. The database readiness probe `/_ready` stays internal. Server-side API calls can use the injected `PORTFOLIO_INTERNAL_URL` binding. Browsers always use the site origin for portfolio requests.

Outside Vercel the [Next fallback rewrite](../../next.config.js) reads `RUST_API_ORIGIN` at build time, defaulting to `http://127.0.0.1:3001`. Rebuild Next if the standalone destination changes.

| Location under [backend/src](../../backend/src) | Responsibility |
| --- | --- |
| `main.rs`, `lib.rs`, `config.rs` | Tokio runtime, SQLx pool, shared HTTP client, environment, shutdown |
| `http.rs`, `security.rs` | Methods, request limits, CORS, errors, session checks, sanitization, local throttling |
| `content.rs`, `bio.html` | PostgreSQL queries and response shapes for posts, projects, logs, guestbook and bio |
| `media.rs` | Cloudinary operations and CV sync using the existing shared outbox |
| `music.rs` | ListenBrainz requests and in-process cache |
| `chat.rs`, `chat/` | Turnstile, input checks, conversation tokens, public context, quotas and Gemini |

Drizzle remains the only migration owner. Rust and TypeScript share the existing tables. Keep `DATABASE_URL`, `BETTER_AUTH_SECRET` (at least 32 characters), admin settings, origins, Cloudinary and sync configuration consistent. Rotating the secret during migration can invalidate active sessions and chat tokens. See [.env.example](../../.env.example) for provider settings. Supply environment variables directly to the standalone binary. The Bun launcher loads local environment files.

## Hosting checklist

1. Use the existing Vercel project with its root at the repository root. [Services](https://vercel.com/docs/services) is in beta. Leave `RUST_API_ORIGIN`, `PORTFOLIO_INTERNAL_URL`, `RUST_BIND` and `PORT` unset in project settings. The container listens on all interfaces on port 80 by default and honors a platform port override. Check both service builds in the deployment log. For standalone hosting, use `bun run api:build` and set `NODE_ENV=production` or run `docker build -t portfolio-api backend` and map the container port to loopback.
2. Set the four site and auth URLs to trusted origins. Review all four even in production because Rust includes them all in its allowlist alongside `CORS_ALLOWED_ORIGINS`. Use production Turnstile hostnames. Set `TRUSTED_PROXY_PROVIDER` explicitly on both services. Use `none` without a trusted edge. With Vercel or Cloudflare, verify the edge overwrites caller-supplied client IP headers and prevent direct access around it.
3. Budget five PostgreSQL connections per Rust process in addition to Next and MCP. `PGX_SIMPLE_PROTOCOL=true` or `pgbouncer=true` disables SQLx statement caching. SQLx still uses bound parameters and the extended protocol. Check the actual pooler's prepared statement and UTC startup parameter support before routing traffic. Restarting a replica clears its music cache and local limits. PostgreSQL chat quotas and the sync outbox persist.
4. Forward cookies, origin, query strings, request bodies, response status and cache headers unchanged. See the upload flow below for Vercel's body limit. Rust limits body reads to 30 seconds. Check provider latency and retry paths against the host's total request timeout. Avoid automatic retries of writes.
5. Check private `GET /_ready` for 204 with working database access or 503 on failure. Public `GET /api/health` reports `runtime` as `rust` and `build` instead of `goVersion`. It does not probe PostgreSQL. Use `x-request-id` to correlate responses with JSON logs. Watch errors, latency, throttling and pending sync rows. Drain traffic before SIGTERM on Unix.
6. Keep the prior working Go deployment and its matching Next build available. Verify authenticated reads, uploads, OAuth callbacks, chat and sync on staging with real provider settings. Follow the [release checks](implementation-plan.md#release--traffic-transfer-and-rollback) before switching traffic. To roll back, restore the previous site and API together, then check session continuity and outstanding sync rows. Preserve database writes and avoid replaying mutations.

## Image uploads

Vercel Functions have a [default 4.5 MB request limit](https://vercel.com/docs/functions/limitations#request-body-size). The shared browser client sends data URLs of up to 4,000,000 characters to the existing `POST /api/cloudinary/upload` endpoint. The standalone endpoint still accepts an 8 MiB JSON envelope. MCP keeps its existing 2.5 MiB decoded cap.

For larger data URLs the browser validates the format and decoded length up to 5 MiB. It sends only the folder and size to `POST /api/cloudinary/sign`. The API checks origin, admin session, shared upload quota, folder and declared size. It signs fixed image formats, a generated public ID, overwrite protection and a timestamp. The browser posts the data URL directly to Cloudinary without site cookies and verifies the returned byte count, asset ID and URL. The API secret stays on the server.

The signed upload does not bind file bytes. For an account-level hard limit independent of the admin client, enforce size limits with Cloudinary as well. API consumers sending large images through Vercel must use the signing flow. The [browser suite](../../tests/parity/site.mts) checks signature fields, negative cases and a 5 MiB project image with a simulated Cloudinary response.

## Reproducing verification

Use the [workflow](../../.github/workflows/backend.yml) for exact commands and synthetic build settings. For parity, use a fresh local database ending in `_test`. Set `DATABASE_URL` and `TEST_DATABASE_URL` to that database, run `bun run db:migrate`, build Next for `http://localhost:3550` and run `bun run api:parity --site`. Install Playwright Chromium or set `TEST_BROWSER_PATH`. The suite writes records and leaves them for inspection. Use a new database for each run.

[The saved reference](../../tests/parity/reference.json) records normalized Go responses. Generated IDs, times, tokens and runtime metadata require separate checks. Review contract changes before changing this fixture. The ignored Rust parity server is started by the Bun runner, which supplies local provider doubles. The simulated CV sync 500 exercises retry handling.

Local verification on Windows used PostgreSQL 19, Rust 1.101.0 and Edge. The migration was tested without Go. Checks passed for the frozen install, six Drizzle migrations, web checks and build, 38 Bun tests, Rust formatting, Clippy, 20 Rust tests and a release build. The suite passed 179 HTTP checks across 29 operations with 43 server-side provider calls to test doubles. It also exercised concurrent reads and writes, two API processes, session revocation, quota rollover and outbox retries across Rust and MCP. Browser checks covered a seeded Better Auth session, SSR visibility, guestbook, rich-text post, log and project forms, upload and MCP access. A separate release preview checked readiness, health, posts, auth, unauthenticated MCP and unknown routes.

The local runs do not verify live OAuth or provider credentials, production proxy behavior or capacity. With Git integration enabled, merging to the production branch can publish both services automatically.
