# Deployment Guide

## 1. Prepare environment

- Copy `.env.example` to `.env` locally for reference only.
- Do not commit real secrets.
- Set production values in hosting dashboard.

Required production variables:

```env
NODE_ENV=production
APP_URL=https://your-frontend-domain
API_URL=https://your-backend-domain
DATABASE_URL=postgresql://...
CSRF_SECRET=long-random-secret-at-least-32-chars
WEB_ORIGIN=https://your-frontend-domain
```

`CSRF_SECRET` is the only required secret: sessions are opaque random tokens
stored hashed in the database, so there is no `SESSION_SECRET`.

Optional:

```env
# Set to true when serving over HTTPS (default outside development).
COOKIE_SECURE=true
# Only when the API is reachable exclusively through a reverse proxy.
TRUST_PROXY=1
GOOGLE_CLIENT_ID=...
SMTP_HOST=...
SMTP_PORT=587
SMTP_USER=...
SMTP_PASSWORD=...
EMAIL_FROM=noreply@...
OPENAI_API_KEY=...
```

## 2. Deploy database

Use Neon or Supabase free PostgreSQL.

1. Create a PostgreSQL database.
2. Copy `DATABASE_URL`.
3. Run migrations:

```bash
npx prisma migrate deploy --schema prisma/schema.prisma
```

## 3. Deploy backend to Render

1. Create Render account.
2. Connect GitHub repository.
3. Create Web Service.
4. Root directory: `apps/api` is not enough because workspace root is repo root. Use repo root and set commands.
5. Build command:

```bash
pnpm install && pnpm --filter @my-day/api build
```

6. Start command:

```bash
node apps/api/dist/main.js
```

7. Add environment variables.
8. Deploy.

## 4. Deploy frontend to Vercel

1. Import GitHub repository into Vercel.
2. Framework preset: Next.js.
3. Root directory: `apps/web`.
4. Add environment variable:

```env
API_URL=https://your-backend-domain
```

The browser calls `/api/*` on the same origin; Next.js rewrites it to the API.
Do not expose a separate `NEXT_PUBLIC_API_URL`, which would put the session
cookie on a cross-site request.

5. Deploy.

## 5. Configure CORS

Set `WEB_ORIGIN=https://your-frontend-domain` in backend.

## 6. Verify

- Open frontend URL.
- Register/login.
- Check `/api/health`.
- Create task/project/note.
- Open on mobile browser.

## 7. Docker Compose (self-hosted)

`docker compose up --build` starts PostgreSQL, applies migrations, then starts
the API, the web app and the three background workers:

```bash
cp .env.example .env        # set a real CSRF_SECRET
docker compose up --build
```

- Web: http://localhost:3000 (the browser talks only to this origin)
- API: internal only on `api:3001`; not published to the host
- Health: `docker compose exec web wget -qO- http://api:3001/api/health`

`TRUST_PROXY=1` is set for the API in Compose because the only path to it is the
Next.js proxy. Do not publish the API port directly: with `TRUST_PROXY` enabled,
a directly reachable API would trust a spoofed `X-Forwarded-For` header.

Runtime containers are hardened: read-only rootfs, `cap_drop: ALL`,
`no-new-privileges`, unprivileged user, writable tmpfs at `/tmp` (and
`.next/cache` for the web container). The PostgreSQL password is taken from
`POSTGRES_PASSWORD` in `.env` — there is intentionally no default. The web
container receives no `env_file`, so API secrets never enter it.

Optional HTTPS: set `DOMAIN` in `.env` and run
`docker compose --profile https up -d` to add a Caddy reverse proxy with
automatic certificates in front of the web service.

### Metrics and alerts

`GET /api/health/metrics` exposes Prometheus text format (HTTP counters by
route pattern and status, request duration sums/counts, reminder queue lag
and failures from the database, email send failures, process uptime). The
endpoint is never public: set `METRICS_TOKEN` and scrape with
`Authorization: Bearer …` or `X-Metrics-Token`; when unset it returns 503.

Suggested alerts:

- `reminders_due_lag_seconds > 300` for 5m — reminder worker is stuck or down.
- `reminders_failed_total > 0` — reminders exhausted retries; inspect
  `lastError` in the database (titles are never logged).
- `rate(emails_failed_total[10m]) > 0` — SMTP is failing; reset/verification
  mail is being lost.
- `outbound_emails_pending > 0` sustained — the outbox dispatcher is behind
  (SMTP down or `OUTBOUND_MAIL_INTERVAL_MS` disabled without a replacement).
- `outbound_emails_failed > 0` — auth emails exhausted retries; inspect
  `lastError` on the rows (email bodies are never logged).
- `5xx ratio on http_requests_total > 2%` for 10m — API regression.
- `reminders_due_lag_seconds` absent after deploy — the scraper has no token
  or `METRICS_TOKEN` differs between scraper and API.

### Search indexes (optional, manual)

Global search uses `ILIKE '%term%'`, which btree indexes cannot accelerate.
Trigram GIN indexes for the searched text columns are shipped as an
idempotent DBA script:

```bash
psql "$DATABASE_URL" -f prisma/manual/search-trgm-indexes.sql
```

They are deliberately **not** a Prisma migration: Prisma 5.22 cannot model
`gin_trgm_ops` opclasses, and declaring them would keep
`prisma migrate diff` permanently dirty. The indexes are additive-only —
correctness never depends on them and they can be dropped at any time.

### Load smoke test

`scripts/load-test.mjs` (zero dependencies, Node ≥18) exercises
`/api/health` and, with `SESSION_COOKIE` set, `/api/search` and `/api/tasks`,
printing latency percentiles and failing on >1% errors:

```bash
pnpm load-test -- --requests 200 --concurrency 10 --base-url http://localhost:3000
```

Local smoke (2026-12-12, scratch API): 60 requests, 0 errors, p50 ≈ 53 ms,
p95 ≈ 196 ms. This is a smoke harness, not a production load test — run k6
against production-sized data before claiming capacity.