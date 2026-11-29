# My Day — Personal Productivity OS

My Day is a full-stack personal productivity operating system with task management, projects, calendar, notes, reminders, notifications, analytics, integrations, and an AI assistant.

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

- Node.js >= 20
- pnpm 9
- PostgreSQL

### Install

```bash
pnpm install
```

### Environment

```bash
cp .env.example .env
```

Only `DATABASE_URL` and `CSRF_SECRET` (32+ chars) are required; everything
else has a working default, and provider keys are optional — an unset
integration is simply reported as not connected. No Redis is needed.

### Database

Start PostgreSQL (the compose file runs only the database unless you ask for
the full stack), then apply the schema:

```bash
pnpm docker:up postgres     # or use your own PostgreSQL
pnpm exec prisma migrate deploy   # apply the committed migrations
pnpm db:seed                # optional demo data
```

Use `pnpm db:migrate` instead of `migrate deploy` when you are authoring a new
migration.

### Run

```bash
pnpm dev
```

Turborepo builds the shared `@my-day/types` package first, then starts the API
(watch mode), the web app and the reminders worker together.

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

## License

Private project.