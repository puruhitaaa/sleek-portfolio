# Sleek Portfolio Banner

![Sleek Portfolio](https://res.cloudinary.com/dzxwzv1r5/image/upload/v1739641481/hlkwglqh13ch9qayckt3.png)

# Sleek Portfolio

A sleek, full-stack portfolio application built with Next.js 16.5 (with native Go API Route Handlers), Drizzle ORM, PostgreSQL, and Better Auth.

## Prerequisites

- Node.js 20+ or Bun
- Go 1.24+ (used by Next.js `experimental.goRoutes` to compile `src/app/api/[[...slug]]/route.go` into a single backend binary)
- PostgreSQL database
- Cloudinary account (for image uploads)
- Google OAuth credentials (for authentication)
- ListenBrainz account/username (for music integration)
- Gemini API key & Cloudflare Turnstile keys (optional, for the portfolio chatbot)

## Getting Started

1. Clone the repository:

```bash
git clone <repository-url>
cd sleek-portfolio
```

2. Install JavaScript and Go dependencies:

```bash
bun install
go mod download
```

3. Set up environment variables:

   - Copy the `.env.example` file to create a new `.env` file:

   ```bash
   cp .env.example .env
   ```

   - Fill in the following environment variables in your `.env` file:

   ```plaintext
   # Database
   DATABASE_URL=postgresql://your-connection-string

   # Better Auth
   BETTER_AUTH_URL_DEVELOPMENT=http://localhost:3000
   BETTER_AUTH_URL_PRODUCTION=your-production-url
   BETTER_AUTH_SECRET=your-secret-key

   # Frontend API URL
   NEXT_PUBLIC_FRONTEND_API_URL_DEVELOPMENT=http://localhost:3000
   NEXT_PUBLIC_FRONTEND_API_URL_PRODUCTION=your-production-url

   # ListenBrainz (for music integration; token is optional)
   LISTENBRAINZ_USERNAME=your-listenbrainz-username
   LISTENBRAINZ_TOKEN=your-listenbrainz-user-token

   # Google OAuth
   GOOGLE_CLIENT_ID=your-google-client-id
   GOOGLE_CLIENT_SECRET=your-google-client-secret

   # Cloudinary (for image uploads)
   NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=your-cloud-name
   NEXT_PUBLIC_CLOUDINARY_API_KEY=your-api-key
   CLOUDINARY_API_SECRET=your-api-secret
   CLOUDINARY_URL=your-cloudinary-url
   ```

4. Set up the database:

```bash
# Generate the database schema
npm run db:generate

# Push the schema to your database
npm run db:push
```

5. Start the development server:

```bash
npm run dev
```

The application will be available at `http://localhost:3000`.

## Available Scripts

- `bun run dev` - Start the development server with Turbopack
- `bun run build` - Build the Next.js app and Go API route binary for production
- `bun run start` - Start the production server
- `bun run preview` - Build and preview the production build locally
- `bun run check` - Run ESLint and TypeScript typechecking
- `bun run go:test` - Run Go backend unit and handler tests with `-race`
- `bun run go:vet` - Run `go vet` on shared Go packages
- `bun test` - Run TypeScript unit tests (security, pagination, MCP)
- `bun run lint` - Run ESLint
- `bun run lint:fix` - Run ESLint and fix issues
- `bun run format:check` - Check code formatting
- `bun run format:write` - Format code
- `bun run typecheck` - Check TypeScript types
- `bun run db:generate` - Generate database schema
- `bun run db:push` - Push schema to database
- `bun run db:studio` - Open Drizzle Studio for database management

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

- [Next.js](https://nextjs.org) - React framework with experimental Go Route Handlers (`route.go`)
- [Go](https://go.dev) & [pgx](https://github.com/jackc/pgx) - Native compiled API backend (`internal/` + `src/app/api/[[...slug]]/route.go`)
- [Drizzle ORM](https://orm.drizzle.team) - Database schema, migrations, and SSR/MCP queries
- [Better Auth](https://better-auth.js.org) - Authentication
- [Tailwind CSS](https://tailwindcss.com) - Styling
- [React Query](https://tanstack.com/query) - Data fetching
- [Radix UI](https://www.radix-ui.com) - UI components
- [Tiptap](https://tiptap.dev) - Rich text editor

## Development Tools

- Go (`go test -race`, `go vet`)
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
