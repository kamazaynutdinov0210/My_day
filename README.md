# My Day — Personal Productivity OS

My Day is a full-stack personal productivity operating system with task management, projects, calendar, notes, reminders, notifications, habits (monthly matrix tracker), analytics, integrations, and an AI assistant.

## Tech Stack

- Frontend: Next.js 15, React 19, Tailwind CSS
- Backend: NestJS 11, Prisma
- Database: PostgreSQL
- Shared types: `@my-day/types`
- API client: `@my-day/api-client`
- UI components: `@my-day/ui`

## Repository Structure

```text
apps/
  api/        NestJS backend
  web/        Next.js frontend
packages/
  types/      Shared TypeScript types
  api-client/ Typed REST client
  ui/         Shared UI components
  config/     Shared configuration
workers/
  reminders/
  notifications/
  analytics/
  synchronization/
prisma/
  schema.prisma
  migrations/
docs/
  deployment/
```

## Getting Started

### Prerequisites

- Node.js >= 22.12
- pnpm 9
- PostgreSQL

### Install

```bash
pnpm install
```

### Run locally — pick one database option

You need Node ≥ 22.12, pnpm 9, and a PostgreSQL database reachable from this
machine. There are two supported ways to get one:

#### Option A — Local database (Docker, recommended)

Only the database runs in Docker; the API and web app run on your machine
with hot reload. Requires [Docker](https://www.docker.com/) running.

```bash
pnpm install
pnpm db:up      # starts PostgreSQL 16 on localhost:5432 (compose `postgres`)
pnpm db:setup      # creates .env if missing, generates CSRF_SECRET, applies migrations
pnpm dev        # API + web on your machine
```

#### Option B — Cloud database (no Docker)

Create a free PostgreSQL database (e.g. [Neon](https://neon.tech),
[Supabase](https://supabase.com), Railway), then point `DATABASE_URL` at it:

```bash
pnpm install
# edit .env — set DATABASE_URL to your cloud connection string, e.g.
# DATABASE_URL=postgresql://user:password@ep-xxx.aws.neon.tech/neondb?sslmode=require
pnpm db:setup      # applies migrations to the cloud DB (no Docker needed)
pnpm dev
```

`pnpm db:setup` is cross-platform (Windows/macOS/Linux): it creates `.env` from
`.env.example` on first run, generates a real `CSRF_SECRET` if the placeholder
is still present, waits for the database to accept connections, and runs
`prisma migrate deploy`. Only `DATABASE_URL` and `CSRF_SECRET` are required;
everything else has a working default, and provider keys are optional — an
unset integration is simply reported as not connected. No Redis is needed.

Useful database commands:

```bash
pnpm db:up      # Option A: start the local Postgres container
pnpm db:down    # Option A: stop it (data persists in the compose volume)
pnpm db:migrate # author a new migration (prisma migrate dev)
pnpm db:seed    # seed the static integration catalog (local dev only)
# Opt-in habit demo data for your registered user:
#   $env:SEED_HABITS_USER_ID="<your-user-id>"; pnpm db:seed   (PowerShell)
```

### Full stack in Docker (alternative)

```bash
pnpm docker:up    # postgres + migrate + api + web + workers, all containerized
pnpm docker:down  # stop and remove (keeps the database volume)
```

Docker image sizes (`docker images`, measured 2026-12-11): api runner
432 MB, web 1.04 GB, workers 369 MB, migrator 790 MB. Runtime images are
built with `pnpm deploy --prod` (the full builder tree is never shipped);
the migrator image intentionally carries the Prisma CLI. All services run
read-only with all capabilities dropped (`cap_drop: ALL`, tmpfs `/tmp`);
PostgreSQL password comes from `POSTGRES_PASSWORD` in `.env` (no default).
An optional Caddy HTTPS profile is available: `docker compose --profile
https up -d` with `DOMAIN` set. The `docker` CI job builds every image and
smokes the full stack on each run.

### Run

```bash
pnpm dev
```

Turborepo builds the shared `@my-day/types` package first, then starts the
API (watch mode), the web app, and all workers (reminders, notifications,
analytics, synchronization) together — every package with a `dev` script.

- Web: http://localhost:3000
- API: http://localhost:3001
- Swagger: http://localhost:3001/api/docs

## Scripts

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Deployment

See `docs/deployment/` for hosting comparison, architecture, guide, mobile/PWA, security checklist, free-tier limits, and troubleshooting.

## Security

- HTTP-only sessions
- CSRF protection
- Argon2 password hashing
- Secure password recovery tokens
- User-scoped data access
- Google sign-in verified with Google's JWKS (disabled unless `GOOGLE_CLIENT_ID` is set)
- Data export, account deletion, session management and password change from `/settings`

## Known limitations

- **Integrations** (Google/Slack/Telegram/etc. sync) are not implemented. The
  UI is hidden and the connect endpoint returns 501. `FEATURE_INTEGRATIONS` must
  stay `false` until real OAuth flows and webhook signature checks exist.
- **AI assistant** is a rule-based keyword helper. With `OPENAI_API_KEY` set it
  can summarize, but it is not a general chat model. Personal data is sent to
  the provider only when a key is configured.
- **Email delivery** requires SMTP configuration. Without it, verification,
  password-reset and reminder emails are skipped (the token/link is never logged).
- **Reminders** are delivered by a polling worker over PostgreSQL
  (`FOR UPDATE SKIP LOCKED`); there is no Redis/BullMQ dependency.
- **Push and Telegram reminder channels** are not implemented; a reminder in
  those channels is marked failed rather than silently reported as sent.
- Google sign-in links to an existing account only when Google reports the email
  as verified. Accounts created by older builds may have an invalid
  `OAuthAccount.providerUserId`; such rows should be cleaned up before relying on
  Google sign-in for those users.
- Reminders whose worker dies mid-delivery are recovered after 10 minutes.

## License

Private project.