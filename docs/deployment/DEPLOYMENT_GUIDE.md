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