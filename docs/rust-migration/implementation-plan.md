# Go to Rust implementation plan

**Target** — Replace the Next.js Go catch-all with one independently deployed Rust application behind the current site origin. Keep Next.js pages, Google sign-in through Better Auth, MCP, Drizzle migrations, PostgreSQL and all existing browser URLs. The final production build must work without Go.

**Status** — Proposed work only. Baseline `c1f9438`. No tasks below have been executed as part of this plan. Hosting, traffic, pooler settings and production credentials have not been verified.

| Planning input | How to use it |
|---|---|
| [Architecture assessment](README.md) | Current request flows and ownership outside Go |
| [File inventory](files.csv) | Baseline paths and proposed destinations for all 259 files |
| [Route inventory](routes.csv) | Method, path, access, body cap, successful DTO and rate limit |
| [Behavior contracts](contracts.md) | Required wire, data, provider and failure semantics |
| [Stack decisions](decisions.md) | Configuration, alternatives and hosting constraints |
| [Acceptance matrix](acceptance.csv) | One minimum scenario set per operation, R01–R29. Apply the common checks below to every relevant row. |

## Delivery model

Each package below should produce a reviewable change with tests in the same change. The package names also appear in the acceptance matrix. Keep unfinished routes private. No production traffic moves until the integrated candidate passes all release gates.

| Package | Depends on | Completion evidence |
|---|---|---|
| BASE | — | Frozen fixtures, baseline comparison report, release decisions |
| HOST | BASE | Working private ingress and rollback rehearsal on a disposable environment |
| CORE | BASE | Reproducible Rust build, process lifecycle and configuration tests |
| HTTP | CORE | R01 and routing, rejection and middleware tests |
| DATA | CORE | Disposable migrated database and SQL compatibility suite |
| ACCESS | HTTP, DATA | Cookie, origin, identity, quota and content-policy fixtures |
| BIO / LOG / POST | ACCESS | R02–03, R08–19 and rendering comparisons |
| GUEST / MEDIA / MUSIC | ACCESS | R04–07, R26–28 and provider recordings |
| PROJECT | MEDIA, ACCESS | R20–25 and two-way outbox compatibility |
| CHAT | ACCESS | R29 and complete branch, token and concurrency coverage |
| SITE | HOST, all feature packages | Full Next.js candidate, 29-route comparison and browser tests |
| RELEASE | SITE | Rehearsed rollback, monitored traffic transfer and soak |
| RETIRE | RELEASE | Go-free clean build and archived evidence |

HOST and CORE can proceed independently after BASE. HOST can use an isolated echo target until HTTP exists. DATA and HTTP can proceed independently. Features can share fixtures and run independently except for project image cleanup. Chat and project delivery carry the largest integration uncertainty. Start their provider fixtures in BASE. Avoid bundling a new schema, redesigned authentication, global rate limiter or queue redesign into the runtime switch.

## BASE · Capture a reproducible reference

- [ ] Record the actual implementation branch SHA, Next/Bun/Go versions and lockfile hashes. Diff against the baseline and refresh inventories for any subsequent changes. Confirm 19 route patterns, 29 explicit operations, implicit HEAD and OPTIONS, 40 production Go files and 10 test files. `go.mod` and `go.sum` are additional retirement items even though the inventory classifies them as supporting edits.
- [ ] Run the existing Go, Bun and Next checks listed below. Build the real Next deployment with Go enabled. Save a deployable, immutable copy and its compatible configuration. `go test ./internal/...` alone cannot validate the route adapter.
- [ ] Add a temporary Go test harness inside the module, using `router.New`, injectable handler and chat dependencies, a synthetic clock where supported, and an HTTP transport that routes known provider requests to fixtures and rejects unexpected egress. Exercise the compiled Next site separately for routing. Never expose provider override controls to public requests.
- [ ] Establish `tests/parity/` with a Bun runner, fixture manifests, seed data, expected HTTP responses, provider request expectations and DB assertions. Use separate disposable databases with identical seeds for Go and Rust. Reset rows, counters, caches and simulated time between cases. Refuse non-test DB destinations. Include member, second member, admin, email-mismatched admin, expired and revoked sessions, nullable flags, tied dates, draft content, unsafe HTML and pending syncs.
- [ ] Capture baseline failures as well as successes. Compare JSON values, field presence, status, selected headers, persisted diffs and outbound call order/count. Map generated IDs symbolically while checking format and references. Check timestamp order and precision independently. Verify signatures using synthetic keys. Never scrub away authorization, visibility, quota or persistence differences. Keep an exception ledger with exact delta, reason, approval and test.
- [ ] Map the 24 existing named Go tests to Rust cases under `backend/tests/` or adjacent unit tests for private helpers. Keep the Go suite running throughout coexistence. Missing behavior revealed during testing requires an explicit decision, especially if copying it would weaken access controls.

**Decisions to record before production integration**

| Question | Proposed default | Block release if |
|---|---|---|
| Who owns same-origin dispatch? | Trusted reverse proxy in front of Next and a private Rust process in the DB region | Public callers can bypass the proxy, forge identity headers, or lose cookies or request bodies |
| Is a separate process allowed? | Yes, with container or equivalent long-lived process support | Hosting mandates a function-only deployment. Reopen [the hosting comparison](decisions.md) and adjust entry points, limits and file map |
| Which changes are intentional? | Only health runtime metadata and deployment internals | Monitor owners require `goVersion` or any unapproved HTTP, data or UI differences remain |
| What are the operating limits? | Match measured Go behavior and existing provider budgets | Pool capacity, TLS, maximum payload, request deadlines or rollback route are unknown |
| What delivery guarantees apply? | Preserve current post-commit CV retries and best-effort cleanup | A stronger guarantee is required without a compatible design for MCP and REST |
| What is the release budget? | Establish per-route error, latency, pool and provider baselines from comparable traffic or controlled load | Thresholds, representative sample sizes, alert owner or rollback authority are missing |

## HOST · Establish the deployment path

- [ ] Use two independently selectable upstreams during migration. The existing Next deployment owns Go fallback. A candidate Next build will omit Go. Keep auth, MCP, pages, assets and SSR on Next. Match `/api/auth` and its path segments and `/api/mcp` with tested slash variants before routing remaining `/api` paths to Rust. Preserve unknown-path JSON errors. Check lookalike prefixes, query strings, encoded IDs and method preservation.
- [ ] Preserve request origin metadata and cookies only toward the intended backend. Strip untrusted forwarding headers and supply a verified identity through the selected proxy mode. If the proxy cannot supply either existing provider format safely, add an explicit trusted proxy adapter and tests. Do not silently trust arbitrary forwarded headers. Verify direct backend access is blocked.
- [ ] Replicate applicable security headers from `next.config.js` for requests bypassing Next. Disable caching of personalized responses and automatic retries of mutations. Test body streaming, bodyless PATCH, optional DELETE bodies, CORS, retry headers and client disconnects. Bind preview deployments to isolated data and provider accounts.
- [ ] Measure all hops with 5 MiB image data encoded in JSON, the 8 MiB request boundary and 8 KiB chat boundary. A 5 MiB image alone becomes 6,990,508 base64 characters. If the path cannot carry a valid upload, choose a capable ingress or separately approve a changed upload design. Do not silently reduce the editor limit.
- [ ] Set explicit request deadlines and drain timeouts. The old route declares 30 seconds. Up to five 5-second sync retries plus current delivery and image cleanup can exceed that. Measure this with stubs. Define behavior on cancellation before and after commit. Do not report a confirmed rollback when a write may already have committed.
- [ ] Rehearse routing the test namespace to the new target, draining and switching back without a build. If using Next rewrites instead, prove the compiled route order, build-time origin configuration and reversible deployment swap. A fallback rewrite can be masked by the existing Go catch-all.

## CORE · Build the Rust application and its checks

- [ ] Create a single `backend/` package with `Cargo.toml`, committed `Cargo.lock` and pinned `rust-toolchain.toml`. Select mutually compatible stable versions for edition 2024, record minimum toolchain and audit dependencies. Use `backend/src/main.rs` for process startup, `lib.rs` for testable construction, `router.rs` for dispatch and `state.rs` for dependencies.
- [ ] Use Tokio, Axum, Tower and tower-http. Own a shared SQLx Postgres pool, reqwest client with rustls, provider adapters, limits, caches and clock in application state. Use Serde, serde_json, time and thiserror. Bound outbound response reads, set provider-specific deadlines, restrict redirects and avoid holding DB connections across external calls.
- [ ] Implement `config/env.rs` from the [configuration table](decisions.md). Test present, absent, malformed and boundary values plus production previews. Require valid DB configuration and a Better Auth secret consistent with Next. Make production mode explicit outside Vercel. Preserve feature-specific unavailable responses for optional provider settings. Document startup-only configuration and restart requirements.
- [ ] Add structured tracing with generated request IDs, route templates, status, elapsed time, dependency outcome, pool wait, quota scope and build ID. Redact cookies, authorization, secrets, raw URLs with sensitive parameters, chat content, provider payloads and images. Keep metric labels bounded.
- [ ] Add private readiness with a bounded database check, startup configuration checks and graceful shutdown. Stop accepting work, drain active requests, release chat permits and close the pool. Public health stays independent of readiness. Build a non-root release image or equivalent host artifact with TLS roots and reproducible locked dependencies.
- [ ] Add `.github/workflows/backend.yml` with separate Rust, Go reference, Bun/Next and integration jobs. Exercise shared schema, client, config and proxy changes too. Pin build tools, use disposable Postgres and synthetic secrets, publish redacted diffs on failure. Keep the seasonal workflow independent.

## HTTP · Preserve the public interface

- [ ] Implement `httpx/json.rs`, `httpx/middleware.rs` and `features/errors.rs` with explicit JSON responses and status mapping. Inspect actual Go decoder behavior for absent content type, nulls, unknown fields, multiple JSON values, malformed encoding, duplicate query parameters and empty optional bodies. Match or document an intentional tightening.
- [ ] Register each feature's methods with its tests. Keep a route coverage assertion independent of production route construction. Match slash trimming, HEAD without response body, 204 preflight, sorted Allow, CORS and 404 versus 405. Test both direct Rust and public ingress. Return raw DTOs, with camelCase, explicit acronym and Cloudinary exceptions, nullable fields and omitted optionals. Keep success status 200.
- [ ] Enforce route-specific byte caps while reading chunks as well as declared sizes. Ensure framework defaults do not reject valid uploads or return plain text. Preserve authentication versus decode rejection order. Count Unicode scalar values for Go rune limits. Provide safe internal-error handling.
- [ ] R01 returns `ok`, `runtime: "rust"`, `env`, `sanitized` and an approved build identifier. Update monitors before dropping `goVersion`. Verify no-store and that DB failure affects readiness independently.

## DATA · Keep one database contract

- [ ] Provision an empty test database via `bun run db:migrate` with the six journaled migrations. Verify actual tables, indexes, nullability, roles enum and timestamp types against `src/server/db/schema.ts`. Inspect `drizzle.config.ts` because its `modern-portfolio_*` filter differs from application table names. Verify catalog state directly. Avoid using `db:push` to mask migration drift.
- [ ] Implement `db/pool.rs`, `db/cuid.rs` and `db/pagination.rs`. Begin with the Go pool profile of zero minimum, five maximum, two-minute idle and 15-minute lifetime. Recalculate for simultaneous Go, Next and Rust replicas plus migration and admin headroom. Test TLS, reconnect, pool exhaustion and actual pooler mode. Check prepared statement behavior explicitly when `PGX_SIMPLE_PROTOCOL` or `pgbouncer=true` was used.
- [ ] Use bound SQLx queries, whitelisted order choices and explicit row-to-DTO conversion. Verify quoted mixed-case names, snake_case columns, 24-character CUID2s, UTC interpretation of zone-less timestamps, timezone-aware chat windows, JSONB and nullable flags. Use no Rust migration runner. Any schema correction requires separate backward-compatible review.
- [ ] Build keyset tests for limit 1, defaults, 100, invalid limits, missing or hidden cursors, tied times, null pins, both directions, crossing the pinned boundary and end-of-list omissions. Verify list concatenation against a complete ordered query with the same visibility rules. Compare against TypeScript pinned pagination fixtures.

## ACCESS · Establish shared policy

- [ ] Port `auth/session.rs` with cookie parsing, percent decoding, standard padded Base64 and library HMAC-SHA256 verification. Exercise secure-cookie precedence, invalid secure plus valid plain cookie, special characters and expired or revoked sessions using real Better Auth test cookies. Join the current DB user on each lookup, enforce role and optional email lock and distinguish anonymous, 401 and 403 outcomes.
- [ ] Port `security/origin.rs` and `security/ip.rs`. Reproduce allowlist normalization, Origin priority, Referer and fetch metadata behavior, credentialed CORS and Vary. Test disallowed, absent and null origins, production chat exceptions, provider-specific headers, IPv4-mapped addresses, IPv6 /64 chat grouping and unknown addresses.
- [ ] Port `ratelimit/memory.rs` with the 10,000-key bound, eviction, user or IP identity, shared mutation keys per resource and ceiling-rounded Retry-After. Use deterministic time and concurrent requests. Document that process restarts and mixed fleets can reset or split local counters.
- [ ] Port `security/{html,url,base64}.rs`. Configure ammonia with explicit allowlists, html5ever extraction where needed, url and regex validators. Compare stored, returned and rendered output with Go and `src/lib/security.ts` using identical editor fixtures. Include classes, code blocks, links, image tags, invalid schemes, avatar hosts, malformed data URLs and empty sanitized content. Resolve unsafe differences before enabling writes.

## Feature packages

Use `backend/src/features/` for resource modules. Pair the Go handler and service paths identified in [files.csv](files.csv). Each package owns its input validation, parameterized SQL or provider calls, public DTO conversions, route registration and failure tests. Use the exact field lengths, quota keys and authorization rules in [contracts.md](contracts.md) and [routes.csv](routes.csv).

### BIO, LOG and POST · shared content

- [ ] **BIO · R02–03 · `bio.rs`.** Match the default bio when the row is absent without writing on GET. Merge a partial PUT with existing or default fields. Validate avatar and sanitize HTML both directions. Test omitted versus null values and createdAt retention. Compare the home page, BioSection and HeaderProfile after an edit.
- [ ] **LOG · R08–12 · `logs.rs`.** Support exact category, all categories, published-only default, explicit admin all and both sort directions. Create published rows, edit without disturbing visibility, toggle atomically with null treated as false and delete with correct missing-row errors. Verify LogFilters and infinite-list behavior.
- [ ] **POST · R13–19 · `posts.rs`.** Preserve public filtering, hidden-detail 404, admin drafts, pinned paging, sanitized content, creation defaults and first publication date. Keep pin and publish atomic. Test repeated toggles and simultaneous changes. Compare results with the Drizzle detail page and public metadata, including draft invisibility and rendered editor HTML.

### GUEST, MEDIA and MUSIC · external dependencies

- [ ] **GUEST · R04–07 · `guestbook.rs`.** Join only public user fields. Enforce author-only updates and author-or-admin deletes. Attribute writes to the session. Check ownership before moderation, use the 3 s moderation budget and fail closed on malformed, unavailable or negative results. Verify that failed moderation never saves content and moderation is never called on delete.
- [ ] **MEDIA · R26–27 · `cloudinary.rs`.** Match upload and destroy parameter serialization, timestamp, provider signature, form encoding, folder and public ID rules. Preserve 15 s direct timeouts, snake_case results and service errors. Test all allowed formats, size boundaries, missing provider fields and failed destroy. Separate project cleanup with a 5 s budget. Use mock credentials and a provider stub for destructive tests.
- [ ] **MUSIC · R28 · `listenbrainz.rs`.** Preserve Spotify URL and ListenBrainz request order. Distinguish active track, last listen, no metadata, cached degraded idle and hard 502. Implement shared in-flight work and bounded caches with the 15 s, 5 s and one-hour lifetimes. Test 100-entry metadata eviction, simultaneous widget polls, cancellation, lookup timeout and optional URL fields with a fake clock.

### PROJECT · R20–25 · `projects.rs` and `cvsync.rs`

- [ ] Validate image and nullable links. Match pinned lists, public visibility and admin actions. Capture committed returned rows for CV payloads. On DELETE accept optional JSON, retain the image from SQL RETURNING and extract only a valid projects-folder identifier for cleanup. An update must not invoke delete cleanup.
- [ ] Match upsert and delete envelopes, null-to-false flags, secret header, HTTPS rule, skipped configuration and 5 s timeout. Replay oldest eligible entries first, up to five with attempts below ten. Preserve success removal, failure increment, handling of malformed rows and transactionally replacing a failed current delivery with attempts one.
- [ ] Preserve post-commit order of retry, current delivery and delete cleanup. Release DB connections before network work. Test failure to queue, client disconnect, stale previous entries, simultaneous MCP and REST retries, delayed response after upstream success and interruption between commit and delivery. A failing hook must not cause the project mutation to be replayed.
- [ ] Exercise Go-written and MCP-written JSONB entries with Rust, then Rust-written entries with MCP and Go. Verify both actions, timestamps, attempts and error fields. Document known duplicate or stale delivery behavior and recovery. Do not deploy a second background worker. If guarantees must change, stop this package at the delivery decision and design a coordinated change for both writers.

### CHAT · R29 · `backend/src/chat/`

Keep the HTTP response format and gate order. Each row requires a positive fixture and an early-exit fixture that asserts which later calls and counter increments did **not** happen.

| Module | Work and acceptance evidence |
|---|---|
| `config.rs` and `handler.rs` | Reproduce origin rules, 8,192-byte declared and streamed cap, message and token lengths, missing configuration, honeypot and normalization in current order. Test browser errors, no-store, 429 Retry-After and all HTTP 200 reason codes. |
| `ratelimit.rs` | Use the existing IP hash format, unknown production caps, warm blocked keys capped at 5,000 and scoped permits of one per IP and five per process. Verify release after every return, timeout and cancellation. |
| `turnstile.rs` | Verify action, hostname, production localhost exclusion and remote IP. Test rejected and malformed replies and 5 s timeout. No DB quota or model call on failure. |
| `ratelimit.rs` persistence | Reproduce per-key atomic PostgreSQL upserts and sequential short-circuiting. Endpoint limits precede local responses. Generation limits follow the decision gate. Exercise two Rust processes plus Go on shared synthetic counters. Check minute/day rollover, partial consumption, DB failure and hourly cleanup with 500 ms budget for records expired over a day ago. |
| `guardrails.rs` | Match NFKC, control checks, local injection and greeting branches, keyword extraction, topic continuity and prompt escaping. Distinguish empty profile from DB outage. |
| `context.rs` | Read fresh default bio and only published projects, posts and logs with the existing ordering and 20/10/10 limits. Bound to 10,000 characters and collect safe links. Measure concurrent query fan-out against the five-connection pool. Do not hold one connection while waiting for another. |
| `token.rs` | Test Go-to-Rust and Rust-to-Go HMAC v1 tokens, IP binding, millisecond expiry, four-turn truncation, multibyte strings and invalid-history fallback. Verify after switching upstreams mid-conversation. |
| `gemini.rs` | Preserve the model allowlists, decision-off option, request shapes, score boundaries 0.7 and 0.3, missing score failure, generation parsing, store false, and 4 s and 12 s timeouts. Model throttling returns 429 with 60 s retry. Validate configured models in an isolated authorized environment before release. |
| `handler.rs` output | Test leak and canary filtering, 1,200-character ceiling, snapshot-only links, signed next history, omitted fields and unavailable responses. Inspect ChatPanel rendering and follow-up behavior. No live prompt mirroring. |

## SITE · Connect the complete candidate

- [ ] Create a candidate build where `src/app/api/[[...slug]]/route.go` is absent from the Next build and `experimental.goRoutes` is removed. Preserve the previous immutable Next+Go build for fallback. Keep `internal/` and Go test tooling until RETIRE. Do not rely on a runtime switch to recompile an absent Go route.
- [ ] Under the preferred proxy design, define dispatch in versioned ingress configuration. For local development provide one documented same-origin entry, with explicit Next and Rust ports and one command to start and stop both. If using local Next rewrites, keep the upstream server-only, preserve the full API path and ensure local settings cannot leak into production.
- [ ] Update `package.json` for Rust build, dev, format, lint, test, parity and combined preview commands. Retain existing DB commands and temporary Go checks. Update `.gitignore`, `.env.example`, `README.md` and `src/env.js`. Separate Rust-only validation from Next once the candidate no longer needs Go. Keep the public Turnstile key, shared origin variables, MCP proxy settings and TypeScript provider credentials intact. Change `bun.lock` only for actual dependency changes.
- [ ] Replace the stale Go-specific comment in `src/components/minimal-tiptap/hooks/use-minimal-tiptap.ts`. Check editor, project and avatar uploads against actual ingress. Keep `src/lib/api.ts` and direct chat fetch stable. Compare all 17 importers and ChatPanel with the inventory. Verify loading, empty state, errors, infinite paging, mutation invalidation, admin controls and logout.
- [ ] Run browser journeys for home, sign-in and callback, logged-out/author/other member/admin guestbook, log filters, post drafts and metadata, project editing and deletion, editor paste/drop, widget refresh and chat follow-ups. Test MCP bearer failures, preflight, protocol handling and authorized CRUD against isolated data. Verify TypeScript writes through Rust reads and Rust writes through MCP and server rendering.
- [ ] Package the exact release artifacts, configuration references and proxy rules together by immutable revision. Deploy the candidate to a matching preview. Use test-only provider accounts or stubs, production-like TLS and the same ingress and pooler mode.

### Required verification jobs

These are future commands and check definitions. Run Rust commands inside `backend/` so its pinned toolchain applies. Execute Bun and Go commands from the repository root.

| Job | Checks |
|---|---|
| Reference until retirement | `go test -race ./internal/...`, `go vet ./internal/...` and separate Go-enabled Next build from the reference revision |
| Web | `bun install --frozen-lockfile`, `bun run check`, `bun test src/lib/__tests__ src/server/db/__tests__ src/server/mcp/__tests__`, `bun run build` and browser smoke on a production build |
| Rust | `cargo fmt --all -- --check`, `cargo clippy --locked --all-targets --all-features -- -D warnings`, `cargo test --locked --all-targets`, `cargo build --release --locked` and dependency review |
| Database | `bun run db:migrate` on disposable databases, catalog assertions, SQL suites, pooler compatibility and concurrent sessions |
| Parity | New Bun runner over both implementations and recorded fixtures, provider call assertions and browser suite. Keep a fixture-only mode for the Go-free future. |
| Deployment | Production-like ingress, payload edges, per-role cookies, cross-instance limits, rolling restart, graceful drain, DB reconnect, provider delays and upstream rollback |

**Common checks across the acceptance matrix** — Every row must pass an authorized nominal case and its negative case. Add unauthenticated and wrong-role checks wherever applicable, origin denial on writes, invalid IDs, malformed and oversized bodies, downstream failure, exact DTO and error shape, cache headers, rate-limit boundary and absence of unintended side effects. Cover OPTIONS for all 19 patterns, HEAD for every GET, wrong methods and unknown paths. Run the matrix directly and through ingress. Enforce a one-to-one join by method and path between [routes.csv](routes.csv) and [acceptance.csv](acceptance.csv).

**Load evidence** — Compare Go and Rust using the same geography, dataset, pool budget, simulated provider delays and request mix. Record p50/p95/p99 where sample sizes allow, error and timeout rates, CPU, memory, connection waits, outbox age and quota denials. Include bursts of four-query chat snapshots alongside ordinary reads, slow sync retries, large uploads and cold restarts. Test both healthy and degraded providers. Use measured results to set release thresholds. Do not assume Rust improves performance.

## RELEASE · Traffic transfer and rollback

### Go/no-go checklist

- [ ] All 29 rows and common checks pass. All ten Go test files have mapped replacements. No unexplained response, access, DB or outbound differences. Approved changes are documented with consumers and test evidence.
- [ ] Production routing, trusted proxy, request limits, secrets, certificates, DB budget and provider availability are verified. No pending incompatible schema or authentication changes. Configuration versions and previous artifacts are available for immediate rollback.
- [ ] Record a release owner, an observer, the exact routing control, prior and candidate revision IDs, metrics links, thresholds, sample windows and escalation path. Verify current backup and restore procedures. Rehearse rollback on staging, including data written by the candidate, and record recovery time.
- [ ] Establish before/after dashboards for each upstream. Track 4xx by cause, 5xx, latency, pool saturation, moderation failures, CV queue count and oldest item, media cleanup failures, provider errors and chat costs. Alert on missing telemetry. Use synthetic smoke checks for low-volume paths.

### Proposed rollout

| Stage | Traffic and promotion condition |
|---|---|
| Dark deployment | Start Rust with public traffic still on the old site. Verify readiness and version, private access controls, DB connectivity and synthetic reads. Never mirror production writes, real chat, tokens or provider calls. |
| Read canary | Route internal testers first, then a small stable cohort for health and public content GET/HEAD. Verify OPTIONS, cookie-sensitive visibility, cache isolation and errors. Exclude music and chat from automatic replay. |
| Content transfer | Switch reads fully, then move each resource's mutations as one group. Start with bio, logs and posts, then guestbook. Route each request to one backend only. Confirm persisted changes through Next and MCP. Do not create test content in production without approval. |
| Providers | Move music, then Cloudinary and projects after confirming outbox compatibility. Drain in-flight project requests and check backlog before switching ownership. Keep MCP operation visible throughout. |
| Chat | Switch the endpoint as one unit after verifying active token compatibility, shared counter keys and local capacity. Watch verification, quota denials, refusal mix and provider calls. Avoid splitting local concurrency budgets across fleets for an extended period. |
| Candidate site | Promote the Go-free Next build with Rust handling the remaining API namespace, including 404s. Smoke auth, MCP, SSR, static assets and all feature groups. Keep the prior full site deployable. |
| Soak | Suggested minimum 48 hours covering two daily quota windows, a restart and representative usage. Extend for low volume or unresolved alerts. Use controlled staging exercises for rare failures and irreversible actions. |

Advance only after the recorded observation window and sample requirements are met, with no correctness incidents and operational metrics inside the agreed budgets. If the hosting platform cannot split traffic safely, use isolated preview verification followed by one reversible deployment swap. Do not approximate a canary by issuing requests twice.

### Stop and rollback procedure

**Immediate rollback triggers** include unauthorized visibility or writes, misattributed identity, corrupted records, unintended media deletion, duplicate mutation dispatch, uncontrolled provider usage, or loss of the ability to observe critical failures. Pause promotion for sustained threshold breaches, backlog growth, unexpected session loss or excessive pool wait. Roll back the affected group if it cannot recover within the agreed window.

1. Freeze promotion. Record the incident window and affected upstream revision. If data integrity is at risk, suspend affected writes while keeping safe reads available. Include MCP in containment when shared data is implicated.
2. Direct new affected requests to the retained Go-enabled Next deployment. If shared routing, auth or candidate Next behavior is involved, restore the prior full site and proxy configuration together. Confirm route selection via build metadata. Drain Rust requests and prevent automatic fallback retries.
3. Verify sign-in, admin and anonymous visibility, public pages, MCP, health and quota behavior. Check that Go can consume Rust-written rows, outbox payloads and unexpired chat tokens. Preserve the existing DB, session secret and quota rows. Do not reset counters or restore a database snapshot as a routine code rollback.
4. Reconcile ambiguous outcomes before retrying anything. Inspect committed records, timestamps, outbox attempts and downstream state. A timed-out toggle may already have flipped. A queued CV event may be older than the current row. Verify the authoritative project and remote state before any corrective delivery. Treat missing images and provider charges separately because routing cannot undo them.
5. Compare metrics with the prior baseline. Document impact and add a regression fixture. Require the affected gates and another rollback rehearsal before trying again.

## RETIRE · Remove the remaining Go dependency

- [ ] After the soak and explicit release sign-off, confirm no active traffic or jobs rely on Go. Archive the reference revision, test mapping, sanitized parity fixtures, exception ledger, deployment identifiers and recovery instructions.
- [ ] Remove the remaining 39 production files and 10 tests under `internal/`, the temporary Go harness, `go.mod` and `go.sum`. Verify the candidate already removed `src/app/api/[[...slug]]/route.go` and `experimental.goRoutes`. Remove Go scripts, toolchain installation, reference-only CI jobs, temporary switches and stale runtime documentation. Retain reusable parity fixtures, Rust tests and the TypeScript suites.
- [ ] Remove obsolete pgx-only settings from active runtime configuration after pooler validation. Preserve prior deployment configuration separately for the agreed rollback retention period. Remove unused secret grants without rotating shared credentials as part of cleanup.
- [ ] From a clean checkout without Go, run web, Rust, database, fixture-only parity, browser and deployment checks. Search build paths for Go invocations, stale route references and accidental dependency on the retired binary. Confirm every baseline file disposition, including unchanged Drizzle history, retained TypeScript owners and unaffected calendar workflow.
- [ ] Update contributor instructions, environment ownership, monitoring and on-call recovery documentation. Retire old infrastructure only when the rollback retention period ends and its replacement recovery procedure has been verified.

**Definition of done** — A clean checkout builds and runs Next.js plus the Rust backend without Go. The site origin serves all 29 operations with verified access, data, provider and failure behavior. Existing auth, MCP and server rendering interoperate with Rust-written data. The deployment is observable, reversible and supported by automated regression checks.
