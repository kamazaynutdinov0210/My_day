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