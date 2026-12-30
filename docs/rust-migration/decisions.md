# Rust stack and deployment decisions

**Preferred design** — One stable Rust application using Axum, Tokio and SQLx, reachable on the current site origin. Keep one repository, one PostgreSQL schema owner and the existing browser URLs. The reason to choose this design is the current workload of SQL, outbound calls and reusable state. No latency, cost or throughput gain has been measured.

## Hosting determines the integration files

| Design | Repository impact | Tradeoff |
|---|---|---|
| **Independent Rust process behind same-origin routing** | `backend/Cargo.toml`, `backend/Cargo.lock`, `backend/src/{main,lib,router,state}.rs`, toolchain pin and host-specific process/container definition. Remove `experimental.goRoutes`. Configure a trusted ingress or Next external rewrite. | One router and pool per process. Portable local startup and control of timeouts. Requires operating another process, protecting ingress and aligning preview environments. |
| Vercel Rust Functions | Root Cargo manifest and `api/*.rs` binaries with `vercel_runtime`, routing configuration and Rust library modules. Different destinations from the preferred file map. | May suit a single-platform requirement. Verify coexistence with the Next app, catch-all path preservation, concurrency, cold starts, upload ceilings and local development. Vercel documents its Rust runtime as beta and shows function binaries under `api/`. [Runtime documentation](https://vercel.com/docs/functions/runtimes/rust) |
| Browser calls a separate Rust origin | Changes `src/lib/api.ts`, `ChatPanel.tsx`, CSP connect-src, credential mode, cookie and cross-origin policies. | Highest integration cost for this site. Avoid unless a public independent origin is a requirement. |

**Routing contract.** Keep `/api/auth/*` and `/api/mcp` on Next. Route the remaining `/api` namespace to Rust, including unknown paths for JSON 404s. Preserve the prefix, query, percent-encoded IDs, cookies, Origin, Referer, Sec-Fetch-Site, preflights, response headers and optional DELETE bodies. Test slash handling, auth callbacks and MCP directly. A replacement named `route.rs` in the existing catch-all is not an established deployment interface.

Prefer a shared reverse proxy with private Rust access where the host allows it. For separately hosted Next.js, [external rewrites](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites) are a candidate for local and public routing. Confirm route priority, trusted identity, upstream authentication and header handling in that environment. A plain URL rewrite alone does not establish trust. If the ingress bypasses Next, it must cover the relevant headers currently set in `next.config.js`. Keep the origin server-only. A possible new name is `RUST_API_ORIGIN`. Its build-time versus runtime availability depends on the routing adapter.

**Upload compatibility.** A 5 MiB image requires 6,990,508 base64 characters plus the data URL and JSON. The editor allows this size. Vercel documents a 4.5 MB default function request limit. The larger-body beta described there covers other runtimes. A Rust function path could reject valid editor requests before any Rust validation. Measure the actual ingress including rewrites. A direct signed upload would change the client and signature interface and needs a separate decision. MCP already documents a smaller upload policy. [Vercel function limits](https://vercel.com/docs/functions/limitations)

## Recommended dependencies

| Responsibility | Choice and reason |
|---|---|
| Runtime and HTTP | Stable Rust, edition 2024, pinned supported toolchain and committed Cargo lock. [Axum](https://docs.rs/axum/latest/axum/) on Tokio with Tower and tower-http fits the existing composed middleware and shared state. Use explicit rejections, per-route body limits and method handling. Actix Web is also viable, but Tower makes it convenient to test dispatch without a listener. |
| SQL | [SQLx](https://docs.rs/sqlx/latest/sqlx/) with Postgres, Tokio, TLS, time and JSON support. Existing queries depend on keysets, RETURNING, nullable flags and atomic conflict updates. Explicit SQL preserves those decisions with less translation than a new ORM. Parameterize filters and whitelist sort direction. Drizzle remains the only migration authority. |
| Data and errors | Serde, serde_json, time and thiserror. Separate database rows from public DTOs. Use explicit renames for `songURL` and Cloudinary keys. Distinguish omitted optional values from nullable fields. Centralize safe error conversion. Validate a CUID2 generator against existing IDs. |
| Outbound HTTP | One [reqwest](https://docs.rs/reqwest/latest/reqwest/) client with rustls, JSON and form encoding. Keep provider-specific deadlines and response checks. Avoid blanket retries on writes and avoid forwarding secrets on redirects. Direct HTTP keeps Gemini Decisions and Interactions payloads visible. |
| Sessions and chat | RustCrypto hmac and sha2, base64, percent-encoding and cookie parsing. Keep verification and signing wire-compatible with the current libraries. Isolate Cloudinary's existing SHA-1 provider signature from session and chat code. Use synthetic interop fixtures. |
| Rich text and URLs | Evaluate ammonia with explicit policies, html5ever for extraction where needed, url, regex and unicode-normalization. A sanitizer's defaults cannot establish parity with bluemonday and sanitize-html. Verify safe output on the same fixtures. |
| State and operations | Tokio synchronization and scoped permits, bounded TTL maps or moka for music, tracing and tracing-subscriber with redacted fields. Keep persistent chat quotas in PostgreSQL. No separate Redis dependency justified by current behavior. |
| Verification | cargo test, fmt and clippy, Tower request tests, wiremock for providers and disposable Postgres seeded by Drizzle. Include concurrent counter and cancellation cases. Rust linting is not equivalent to exercising Go race tests. |

No crate versions are locked by this assessment. Confirm compatibility with the chosen host, TLS stack and toolchain. A single Cargo package avoids a workspace split unless there is a second deployable target.

## Configuration ownership

Compare `internal/config/env.go`, `src/env.js`, `.env.example` and `src/lib/auth.ts`. Keep actual secrets out of code, logs and public variables.

| Inputs | Ownership and constraint |
|---|---|
| `DATABASE_URL`, `PGX_SIMPLE_PROTOCOL` | Shared database URL. The switch and `pgbouncer=true` currently select pgx simple protocol. Confirm pooler mode and prepared statement support before choosing SQLx statement persistence. Do not assume identical semantics. |
| `NODE_ENV`, `VERCEL_ENV`, `VERCEL` | Go infers production for Vercel previews and production when NODE_ENV is invalid or absent. A standalone host needs explicit production mode to avoid development origin and hostname behavior. |
| `BETTER_AUTH_SECRET`, `ADMIN_EMAIL` | Shared by session policy. The secret also keys chat identity and history. Require a configured secret in production. Rotation affects existing visitors. |
| `NEXT_PUBLIC_FRONTEND_API_URL_{DEVELOPMENT,PRODUCTION}`, `NEXT_PUBLIC_BETTER_AUTH_URL_{DEVELOPMENT,PRODUCTION}`, `CORS_ALLOWED_ORIGINS` | Current origin inputs. Next owns public URLs. Rust needs equivalent allowed origins. A new internal upstream URL does not belong in the browser allowlist. |
| `TRUSTED_PROXY_PROVIDER` | vercel, cloudflare or none. Match the actual final trusted hop, including local and preview traffic. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CV_SITE_SYNC_URL`, `CV_SITE_SYNC_SECRET` | Shared by REST and TypeScript tools. Both writers need consistent account, destination and retry semantics. |
| `LISTENBRAINZ_USERNAME`, `LISTENBRAINZ_TOKEN` | Music adapter. Keep server-side. |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_DECISION_MODEL`, `TURNSTILE_SECRET`, `TURNSTILE_HOSTNAMES` | Rust chat. Go defaults to `gemini-3.5-flash-lite` and `gemini-decision-2`. These are repository strings, not a claim of provider availability. Browser retains `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. |
| `CHAT_ENDPOINT_IP_{RPM,RPD}`, `CHAT_IP_{RPM,RPD}`, `CHAT_GLOBAL_{RPM,RPD}` | Preserve defaults and range checks. Go falls back for invalid values while the Next schema can reject them. Decide which process validates backend-only configuration. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MCP_API_KEY` | Next only. No reason for Rust to receive them. |

## Decisions that affect scope

| Unresolved question | Recommended default and evidence needed |
|---|---|
| Must deployment stay entirely on Vercel? | Prefer the independent process if available. Confirm hosting, budget, preview isolation, private networking and request ceilings. No production project settings were inspected. |
| What is the connection budget? | Go uses 0–5 connections, 2 min idle and 15 min lifetime per process. Budget Rust replicas × pool maximum plus Next postgres.js instances, migrations and operational headroom against actual limits. Confirm TLS, pooler and UTC settings. |
| Is matching existing delivery reliability enough? | Preserve the shared outbox format. Stronger guarantees require agreement on downstream idempotency, ordering, retry ownership and the TypeScript writer. |
| Should agent and site mutations have a single owner? | Retain MCP in TypeScript for Go replacement. Moving business logic behind Rust would need an explicit agent authorization and attribution interface, including tools outside the 29 operations. |
| What counts as a compatible change? | Keep URLs, cookies, DTOs, visibility, quota keys and provider behavior. Treat runtime health fields, altered upload caps, globally shared ordinary limits and stricter JSON parsing as deliberate changes requiring review. |
| Which production signals matter? | Compare route status and duration, pool waits, CV backlog age, upload failures, chat refusal and provider error counts. Never record raw cookies, tokens, chat text, secrets or uploaded content. No production baseline is available here. |
