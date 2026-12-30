# Sleek Portfolio Banner

![Sleek Portfolio](https://res.cloudinary.com/dzxwzv1r5/image/upload/v1739641481/hlkwglqh13ch9qayckt3.png)

# Sleek Portfolio

Next.js serves the portfolio, Better Auth and MCP. Rust handles the [29 portfolio operations](docs/rust-migration/routes.csv) and signs large image uploads. Both processes use PostgreSQL. Drizzle owns the schema and migrations.

## Local development

Install Node.js, Bun, PostgreSQL and Rust via rustup. The backend pins Rust in [rust-toolchain.toml](backend/rust-toolchain.toml). The CI environment uses Node 24 and Bun 1.4.4.

1. Run `bun install --frozen-lockfile`.
2. Copy `.env.example` to `.env`. Use the same database and Better Auth secret for both processes. For local work set the four frontend and auth URLs to `http://localhost:3000`. Generate a random secret of at least 32 characters. Configure Google OAuth, Cloudinary and ListenBrainz. Chat also needs Gemini and Turnstile credentials and allowed hostnames. Use `TRUSTED_PROXY_PROVIDER=none` when there is no trusted edge.
3. Run `bun run db:migrate` against a local PostgreSQL database.
4. Run `bun run dev`. Open [localhost:3000](http://localhost:3000). The launcher builds Rust and starts both processes. Restart after backend or environment changes. For separate terminals use `bun run api:dev` and `bun run dev:web`.

## Build and test

| Command | Purpose |
|---|---|
| `bun run build` and `bun run api:build` | Build Next and the locked Rust release separately |
| `bun run preview` | Build and start both locally in production mode |
| `bun run start` | Start only the prebuilt Next application |
| `bun run check` and `bun test` | ESLint, type checks and TypeScript tests |
| `bun run api:fmt`, `bun run api:lint`, `bun run api:test` | Rust format check, Clippy and Rust tests |
| `bun run api:parity` | Compare against the saved Go reference on a fresh migrated test database |
| `bun run api:parity --site` | Run the same suite through a prebuilt Next site with browser, MCP and SSR checks |
| `bun run test:images https://baiqueee.vercel.app` | Check real image requests and decoding on a public deployment at mobile and desktop widths. Requires Playwright Chromium or `TEST_BROWSER_PATH`. |

The parity runner requires `TEST_DATABASE_URL` pointing to an **empty, disposable, migrated local database** whose name ends in `_test`. It writes synthetic records and refuses a populated database. Give each run a fresh database. For browser tests install Chromium with `bun x playwright install chromium` or set `TEST_BROWSER_PATH`. The browser build expects the four site URLs set to `http://localhost:3550` and the default Rust upstream. See [CI](.github/workflows/backend.yml) for the complete environment.

## Hosting

[Vercel Services](https://vercel.com/docs/services) (beta) builds Next.js and the Rust container in one project. Deploy the repository root with [vercel.json](vercel.json). Keep `RUST_BIND`, `RUST_API_ORIGIN`, `PORT` and `PORTFOLIO_INTERNAL_URL` unset in Vercel. The services share the existing project environment and roll back together. See the [runtime guide](docs/rust-migration/runtime.md) for routing, 5 MiB uploads, verification and standalone hosting.

## MCP Server (AI Coding Agents)

This app exposes a stateless, remote [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server over Streamable HTTP at `/api/mcp` so AI coding agents can query and mutate portfolio content (`posts`, `projects`, `logs`, `bio`, `guestbook` comments, `cv_site_sync_outbox`, Cloudinary media, safe user listing, and live portfolio stats).

1. Generate and set `MCP_API_KEY` (at least 32 characters) in your local `.env` and Vercel environment variables:

```bash
openssl rand -base64 36
```

When `MCP_API_KEY` is unset or shorter than 32 characters, `/api/mcp` fails closed with HTTP `503`. Set `ADMIN_EMAIL` if multiple admin users exist and you want to use `create_guestbook_comment` / `update_guestbook_comment`. If connecting from a browser-based client (such as MCP Inspector), include its origin in `CORS_ALLOWED_ORIGINS`.

2. Connect an MCP client using remote Streamable HTTP (for production `https://<your-domain>/api/mcp` or local `http://localhost:3000/api/mcp`):

```json
{
  "mcpServers": {
    "portfolio": {
      "url": "https://<your-domain>/api/mcp",
      "headers": {
        "Authorization": "Bearer <MCP_API_KEY>"
      }
    }
  }
}
```

### Key MCP Notes

- **Protocol compatibility**: Supports both MCP `2026-07-28` and `2025-xx-xx` Streamable HTTP clients statelessly with JSON responses (no Redis required).
- **Draft by default**: `create_post`, `create_project`, and `create_log` create drafts (`isPublished: false`) unless you explicitly pass `isPublished: true`.
- **Safety & confirmation**: All 6 permanent `delete_*` tools require `confirm: true`. HTML content for posts and bio is sanitized server-side.
- **Image upload limit**: `upload_image` caps decoded uploads at **2.5 MB** (PNG/JPEG/WEBP/GIF) to stay within Vercel's 4.5 MB request body ceiling.
- **Excluded tables**: Raw SQL, user role/account writes, `chat_rate_limits`, and Better Auth secret tables (`session`, `account`, `verification`) are not exposed.
- **Resources**: Read `portfolio://conventions` for table formats, HTML allowlists, standard log categories, and allowed `next/image` hosts; `portfolio://bio` and `portfolio://stats` expose live snapshots.

## Tech Stack

- [Next.js](https://nextjs.org) for pages and TypeScript routes
- [Rust](https://www.rust-lang.org) with Axum, Tokio, SQLx and reqwest for the portfolio API
- [Drizzle ORM](https://orm.drizzle.team) - Database schema, migrations, and SSR/MCP queries
- [Better Auth](https://better-auth.js.org) - Authentication
- [Tailwind CSS](https://tailwindcss.com) - Styling
- [React Query](https://tanstack.com/query) - Data fetching
- [Radix UI](https://www.radix-ui.com) - UI components
- [Tiptap](https://tiptap.dev) - Rich text editor

## Development Tools

- Cargo, rustfmt and Clippy
- TypeScript
- ESLint
- Prettier
- Drizzle Kit
- Turbopack

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License.
