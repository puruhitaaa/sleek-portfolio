# Rust backend migration assessment

> This assessment and the CSV file map describe the original Go revision. See [runtime notes](runtime.md) for the implemented Rust layout and verification, and [implementation plan](implementation-plan.md) for the migration requirements.

Baseline [c1f9438](https://github.com/puruhitaaa/sleek-portfolio/tree/c1f94388ad2124028803b607f21db04f9208d9cb) · 259 tracked files · 50 Go files including 10 test files

**Recommendation** — Replace the Go HTTP application with one independently runnable Rust binary behind the existing site origin. Keep Next.js, Better Auth, MCP, Drizzle and PostgreSQL. This is the smallest scope that removes Go while preserving the existing web and agent interfaces. Hosting and proxy behavior are the biggest unresolved decisions.

| Artifact | What it answers |
|---|---|
| [File map](files.csv) | Which existing paths change? Filter by disposition for proposed Rust destinations, tests, supporting edits or retained callers. |
| [Route inventory](routes.csv) | Which 29 operations on 19 paths move? Includes handler, access, successful response, read limits and quotas. |
| [Behavior and data contracts](contracts.md) | Which wire formats, SQL semantics, external effects and failure cases matter? |
| [Stack and deployment decisions](decisions.md) | Why this Rust stack? Which alternatives and unresolved assumptions change scope? |

These are planning inputs. Proposed destinations describe responsibilities, with no work order or estimates. No new backend, schema, configuration or deployment was created.

## How the site works today

```mermaid
flowchart LR
  UI["React forms, lists and widgets"] -->|same origin| Next["Next.js App Router"]
  Agent["MCP clients"] --> Next
  Next -->|"/api/auth/*"| Auth["Better Auth + Google"]
  Next -->|"/api/mcp"| MCP["TypeScript tools and services"]
  Next -->|"home and post detail"| SSR["Server rendering"]
  Next -->|"remaining /api/*"| Go["route.go → router → handlers"]
  Auth --> DB[(PostgreSQL)]
  MCP --> DB
  SSR --> DB
  Go -->|pgx| DB
  Go --> Media["Cloudinary and CV site"]
  MCP --> Media
  Go --> External["Profanity check and ListenBrainz"]
  Go --> Chat["Turnstile and Gemini"]
```

- **Site entry.** Bun scripts run Next.js. `next.config.js` loads `src/env.js`, sets CSP and headers and enables `experimental.goRoutes`. The optional catch-all `src/app/api/[[...slug]]/route.go` exports seven verbs, declares `MaxDuration = 30` and shares a router across requests. There is no separate Go HTTP listener to swap in place. The Go module excludes `src/app` from normal package discovery.
- **Interactive reads and writes.** Seventeen files import `src/lib/api.ts`. React Query lists and forms consume its result wrapper. Browser requests use relative paths and same-origin credentials. `ChatPanel.tsx` has a separate fetch contract. `/api/health` has no tracked web caller. The Go router binds method and path to middleware, handler validation and SQL or an outbound request. State includes the pool, rate limits and music cache.
- **Login and authorization.** `src/lib/auth-client.ts` and the auth route use `src/lib/auth.ts` for Google sign-in and Drizzle-backed sessions. Go reads the signed cookie and joins the session to the user on protected or personalized requests. The role shown by the UI cannot authorize a write.
- **Server rendering.** `src/app/(app)/page.tsx` loads and sanitizes bio through Drizzle. `src/app/(app)/posts/[id]/page.tsx` checks the session for private posts, limits metadata to public posts and sanitizes HTML. These reads bypass the Go router. A successful REST response alone cannot establish rendering parity.
- **Agent writes.** `src/app/api/mcp/route.ts` delegates to `src/server/mcp/` with separate bearer authentication, origin handling and tool registration. Tools use `src/server/services/` and Drizzle directly, including portfolio reporting, users, media and outbox operations. A project edited through MCP can be read by Go and vice versa. Both implementations can retry the same sync records.
- **Independent work.** Seasonal UI, calendar importer, its Python tests and the sole tracked GitHub workflow are independent of Go. There is no tracked backend deployment manifest or general CI workflow establishing the production topology.

## Reading the file map

`Replace` means the Go responsibility belongs in Rust. `Port tests` identifies its regression evidence. `Revise` covers supporting files under the recommended hosting design. `Retain and verify` and `Verify` mark shared logic or consumers where compatible behavior should avoid a rewrite. `Conditional` and `Out of scope` describe files with no necessary change today. The map covers the baseline, excluding these new documents.

The proposed `backend/` Cargo package has a thin listener in `src/main.rs` and an importable router in `src/lib.rs` for tests. Feature modules combine each handler and its business rules. Shared state owns the pool, HTTP client and bounded caches. Chat keeps its own modules because it has distinct identity, quotas and provider behavior. Module declarations, Cargo metadata, lockfile, toolchain pin, deployment configuration and a separate backend checks workflow would be new files. Their precise shape depends on hosting. The existing Next.js `src/` tree keeps its current purpose.

## Evidence and limits

Pulled `origin/main` with fast-forward only using a command-local HTTPS transport after SSH host verification failed. No upstream changes were pending. Static review covered tracked paths, router registrations, callers, shared schema, middleware, integrations, tests and build configuration. `go test ./internal/...`, `go test -race ./internal/...` and `go vet ./internal/...` passed with Go 1.27.5 on Windows across ten packages. The README says Go 1.24+, while `go.mod` declares 1.27.5.

These checks exercise the internal packages. They do not exercise the compiled Next.js adapter, production routing, a live database, OAuth, provider credentials or deployed limits. No production data or live integrations were used. Cargo was absent from this shell. Rust choices are recommendations without a compiled prototype.
