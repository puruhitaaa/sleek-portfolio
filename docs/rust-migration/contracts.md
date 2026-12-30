# Behavior and data contracts

Use with [routes.csv](routes.csv). This describes the Go baseline. Limits are application checks, subject to the ingress path. The CSV's “None” for a body means the handler reads no JSON. It does not imply the server rejects all bodies.

## HTTP interface

`internal/router/router.go` trims trailing slashes before dispatch. Each GET admits HEAD. Known paths support OPTIONS with 204 and a sorted `Allow` including OPTIONS and implicit HEAD. A wrong verb on a known path yields 405 with `Allow`. The fallback returns 404. Both use JSON and CORS. Check these through the public origin too, since Next may normalize paths first.

`internal/httpx/` applies panic recovery, CORS, origin checks on ordinary writes, optional session resolution, access requirements and per-key limits as configured in each handler. Preserve rejection order. A disallowed origin can fail before an invalid session or malformed body. Ordinary writes accept a trusted Origin, otherwise when absent reject cross-site fetches and check a supplied Referer. Headerless requests are stricter for production chat. Origin sets combine both environment variants of frontend and auth URLs with the comma-separated allowlist. Normalize scheme, host and default ports. Responses vary on Origin. Allowlisted callers get credentials, allowed methods and headers, and exposed `Retry-After`.

`src/lib/api.ts` wraps responses into `{data,error,status}` on the client. Send the raw DTO from Rust. Network errors become client status 0. All normal successes use 200, including creation and deletion. Success means `{"success":true}` for deletes. Preserve `{"message":"…"}` for errors, including 400 validation or JSON, 401 missing session, 403 denied, 404 missing or hidden, 405 wrong verb, 413 oversized, 429 with retry seconds, 500 internal, 502 music fetch failure and 503 temporary unavailability. The domain mapper also supports 409. Default framework extractor errors can change bodies and status codes. Compare unknown fields, missing Content-Type, empty bodies and malformed JSON before choosing stricter behavior.

`/api/health` returns `ok, runtime, goVersion, env, sanitized` and no-store. It does not probe the database. An honest Rust runtime field and a build identifier would be an intentional contract change. Check external monitors. Logs, posts and projects reads and chat also set no-store. Never share personalized draft responses across sessions.

### Identity and limits

- `internal/auth/session.go` prefers a nonempty `__Secure-better-auth.session_token`. If present but invalid, it does not fall back to `better-auth.session_token`. Percent-decode without turning plus into space. Split at the last dot. Verify the standard padded Base64 HMAC-SHA256 signature with `BETTER_AUTH_SECRET` using a library verifier. Resolve unexpired `session.token` joined to `user`, using database time. Optional lookup errors degrade to anonymous. Protected routes still require both records.
- Admin requires role `admin` plus the optional case-insensitive `ADMIN_EMAIL` match. Check the same identities against `src/lib/auth.ts` and page rendering. MCP uses a separate `MCP_API_KEY` with a 32-character minimum and its own error format. Keep Google credentials and MCP keys out of Rust.
- Ordinary quotas use an in-memory sliding minute per operation key and authenticated user or trusted client IP. All mutations within each of logs, posts and projects share that resource's own 30/min key. Guestbook and Cloudinary operations have separate keys. The music read is optionally authenticated. Each replica has independent memory.
- `internal/security/ip.go` selects the first `x-vercel-forwarded-for` value then `x-real-ip` for Vercel, `cf-connecting-ip` for Cloudflare, or unknown for none. Generic X-Forwarded-For is not trusted. Preserve mapped IPv4 handling. Chat further groups IPv6 by /64. These headers are trustworthy only behind an ingress that overwrites them and blocks direct access.

## Content and SQL

`src/server/db/schema.ts` and `drizzle/0000…0005` own schema history. Auth writes `user`, `session`, `account` and `verification`. The replacement reads the first two. Application tables mix quoted `"createdAt"`, `"updatedAt"` and `"publishedAt"` with snake_case columns. Outbox and auth use snake_case timestamps. Most timestamps lack a zone, while chat reset/update use timestamptz. Establish UTC interpretation against both drivers and serialize RFC 3339 strings. Preserve nullable booleans and links on output. Generate 24-character CUID2s for new content and outbox IDs. Keep existing IDs intact.

**Pagination.** `limit` is 1–100, default 10 except logs 6. Nonempty cursors and path IDs accept 1–64 Unicode code points. Fetch one extra row. Return `{items,nextCursor?}`, with an array even when empty and the last returned ID only if more exist. A missing cursor row leaves the list without a cursor predicate. Restrict visibility during cursor lookup as well as list selection. Guestbook always sorts newest. Others accept `newest` by default or `oldest`. Compare creation time then ID in the same direction. Posts and projects first sort `COALESCE(is_pinned,false) DESC` in both directions. A pinned cursor can cross into unpinned rows. An unpinned cursor stays there.

| Feature and callers | Write inputs and critical behavior |
|---|---|
| Bio · BioSection, HeaderProfile, home | Partial PUT. Supplied name, role, avatar, greeting and content have minimum 1 and maxima 100, 150, 500, 150 and 20,000. Read `bio.default` with synthetic defaults if absent. Merge fields and upsert. Validate local assets or trusted avatar hosts. Sanitize on read and write. Reject empty sanitized submissions. |
| Guestbook · CommentList, CommentItem, CommentFormDialog | Content 1–1,000. Lists project a nullable user with id, name and image. Writes return userId instead. Only authors edit. Authors and admins delete. Create and edit call `vector.profanity.dev` with a 3 s timeout. Profanity yields 400 and an unavailable check yields 503 without saving. |
| Logs · LogList, LogItem, LogFormDialog | Title 1–200, content 1–10,000, category 1–50. Empty or `all` category disables filtering. `published` accepts `published` (default) or `all`. Only admins requesting all see drafts. |
| Posts · PostList, PostItem, PostFormDialog, detail page | Title 1–200, content 1–100,000. Sanitize rich HTML before writes, reject empty results. Non-admin draft details return 404. Initial publication sets publishedAt. Unpublishing retains it and republishing fills it only if null. |
| Projects · ProjectList, ProjectItem, ProjectFormDialog | Name 1–150, description 1–2,000, image 1–2,048. Validate HTTP(S) image and nullable websiteLink, githubLink and youtubeLink, each supplied link 1–2,048. Optional imageUrl is distinct from image. DELETE accepts empty or optional JSON but cleanup uses the stored image. |

Lengths here count Unicode code points. All three publishing resources create published rows over REST. Posts and projects start unpinned and include drafts for admins. Pin and publish are SQL toggles using null as false. Repeating a successful PATCH reverses it. Avoid automatic mutation retries. Compare sanitizer outputs with `src/lib/security.ts`, including editor markup, HTTPS post images, image-free bio, links, attributes and plain-text extraction. Check actual rendered HTML as well as stored values.

### Project and media effects

`internal/services/projects.go` calls sync after create, edit, pin and publish with `{action:"upsert",project}`. Delete returns the stored image from SQL, sends `{action:"delete",id}` and attempts Cloudinary cleanup. Updates do not run that delete hook. The CV projection includes the three links and converts null flags to false. Preserve `x-sync-secret`, a 5 s request timeout and production HTTPS requirement. Missing or partial configuration skips sync.

`internal/services/cvsync.go` retries up to five eligible records with attempts below ten before the current delivery. A failed current delivery replaces queued records for its project in a separate transaction with attempts set to one. The project write and delivery are not atomic. `src/server/cv-site-sync.ts` shares the outbox. Concurrent retries, stale events after newer successes and cancellation between commit and enqueue deserve explicit decisions. Six 5 s calls can consume the declared 30 s even before DB work or 5 s image cleanup. Durable delivery changes would affect both writers.

Cloudinary upload accepts `image` data URLs for PNG, JPEG/JPG, WEBP or GIF and `folder` in projects, posts or profile. Separate caps apply to JSON (8 MiB), image string (7,500,000 bytes) and calculated payload (5 MiB). Preserve signed form field ordering, timestamp and provider signature behavior from `internal/services/cloudinary.go`. Return snake_case `secure_url` and `public_id`. Destroy accepts `publicId` with an allowed folder and a 1–128 character alphanumeric, underscore or hyphen suffix. Normal provider timeout is 15 s. Keep direct delete failure distinct from best-effort project cleanup.

### Music

`SpotifyWidget.tsx` calls the Spotify-named path backed by ListenBrainz. Preserve playing-now then last-listen fallback, metadata and cover lookup, optional `songName, artistName, songURL, imageURL` and `isPlaying`. Share in-flight work. Normal cache TTL is 15 s, degraded 5 s, metadata 1 h capped at 100 entries. Fetch timeout is 10 s and lookup 3.5 s. Test idle, degraded fallback and hard failure separately.

## Chat is a separate protocol

`src/components/widgets/ChatPanel.tsx` posts directly. The following is the current request flow from `internal/services/chat/handler.go`.

1. Check trusted origin. Without Origin or Referer in production require same-origin fetch metadata. Enforce 8,192 bytes on declared and streamed input. Validate `message` 1–500 code points, `turnstileToken` 1–2,048 bytes, optional `conversationToken` up to 6,144 bytes and `website` up to 100 characters. Missing Gemini key or Turnstile secret/hostnames yields 503. Filled honeypot returns a policy refusal. Preserve NFKC normalization and control checks.
2. Hash the normalized client bucket with the existing keyed `chat-ip-v1:` scheme. Check warm blocks and acquire a local slot (one per IP, five per process). Release on every exit including cancellation. Verify Turnstile action `chat` and allowed hostname, excluding localhost and 127.0.0.1 in production. Timeout 5 s. Failed verification yields 403 or missing configuration 503.
3. Consume PostgreSQL endpoint counters. Perform opportunistic cleanup. Local injection and greeting paths return without model calls. Load the live default bio and published projects (20), posts (10) and logs (10), bounded to 10,000 context characters. No private content, guestbook or static fallback. Handle empty data separately from a DB failure.
4. Verify signed history, then check local topic relevance. Token v1 uses unpadded base64url JSON, IP hash, millisecond expiration, four turns of up to 300 user and 500 assistant characters, 30 min TTL and a separate `chat-token-v1` derived key. Invalid history grants no context. Preserve interoperability for existing visitors.
5. Unless set to `off`, Gemini Decisions runs before generation quotas, with 4 s timeout, minimum about score 0.7 and maximum injection score 0.3. Consume generation limits before Gemini Interactions (12 s, store false). Preserve the existing model allowlists and response parsing. Provider throttling yields 429 with 60 s retry. Other unavailable paths yield 503.
6. Filter output for sensitive values and canary, cap replies at 1,200 characters, include snapshot links found in the reply and sign updated history. Return `{reply,refused,reason?,links?,conversationToken?}`. Policy, greeting, empty and off_topic outcomes can all be 200. Errors use message, no-store and retry seconds when throttled.

`chat_rate_limits` uses individual atomic upserts per key, consumed sequentially with reset from the window start. Preserve `chat:ep:{rpm,rpd}:<hash>`, `chat:llm:{rpm,rpd}:<hash>` and `chat:llm:global:{rpm,rpd}`. Default minute/day pairs are 12/60 endpoint per IP, 5/25 generation per IP and 10/250 generation globally. Unknown production IP has special endpoint limits 5/20. Test counters with two processes and a shared database.

## Evidence still needed for parity

The ten Go test files in [files.csv](files.csv) have 24 top-level tests, including dispatch, middleware, signed cookies, environment inference, IDs, pagination helpers, sanitization, rate limits, music, media and mocked chat. The TypeScript suites under `src/lib/__tests__`, `src/server/db/__tests__` and `src/server/mcp/__tests__` provide independent policy examples.

| Comparison fixture | Observable result |
|---|---|
| Same synthetic identity through Better Auth, REST and page render | Secure cookie precedence, revoked/expired sessions, email lock, draft visibility, no cached admin data |
| Real migrated Postgres with tied times, null flags, removed cursor and multiple pages | Exact ordered IDs in both directions, first publication timestamp, no duplicates on stable data |
| MCP writes then REST reads and the reverse | Same HTML safety, media fields, timestamps, nulls and projection of users |
| Stub CV and Cloudinary failures following a committed mutation | Outbound body, retry count, queued payload readable by both writers and stored-image ownership |
| Fixed clock and synthetic chat traffic across instances | Token compatibility, no model call on refusal, quota reset, release on timeout and correct retry headers |
| Public ingress with small, boundary and oversized payloads | JSON status, headers, original path/query, DELETE body, client identity and actual upload ceiling |

Use synthetic credentials, disposable data and stub providers. Compare JSON semantically while separately checking missing versus null fields. Normalize generated IDs and times only where they are not the behavior under test.
