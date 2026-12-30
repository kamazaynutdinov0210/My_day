# Troubleshooting

## Backend fails to start

- Check `DATABASE_URL`.
- Run `pnpm exec prisma migrate deploy --schema prisma/schema.prisma`.
- Check environment variables. Startup fails fast if `DATABASE_URL` or
  `CSRF_SECRET` (32+ chars) is missing.
- `CSRF_SECRET environment variable is required` means the value was not loaded;
  make sure `.env` is in the repository root.

## Frontend cannot reach API

- Check `API_URL` (the server-side rewrite target, e.g. `http://api:3001` in Docker).
- Check `WEB_ORIGIN` and CORS.
- Verify API is running: `curl http://localhost:3001/api/health`.
- In Docker the API is not published to the host; reach it through the web service.

## Rate limiting blocks everyone

- If the API is behind a proxy, set `TRUST_PROXY` so `req.ip` comes from
  `X-Forwarded-For`. Never enable it when the API is directly reachable.

## Database connection errors

- Verify database URL.
- Check firewall/network access.
- Ensure migrations applied.

## Cold start delays

- Free services sleep after inactivity.
- Upgrade compute plan for production.

## Auth/session issues

- Verify `CSRF_SECRET` (and that the browser sends the `X-CSRF-Token` header).
- Ensure frontend and backend share correct origins.
- Check cookies are sent with credentials; in production they are `Secure`, so
  the site must be served over HTTPS (or set `COOKIE_SECURE=false` for local HTTP).
