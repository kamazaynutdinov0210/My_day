# Security Checklist

- [ ] `NODE_ENV=production`
- [ ] Strong `CSRF_SECRET` (32+ random characters)
- [ ] HTTPS enabled by hosting platform
- [ ] `COOKIE_SECURE=true` (default in production)
- [ ] `WEB_ORIGIN` restricted to frontend domain
- [ ] `TRUST_PROXY` set only when the API is behind a trusted proxy; the API port is not publicly reachable
- [ ] No secrets committed to Git
- [ ] Prisma migrations applied
- [ ] Swagger/debug endpoints disabled (they are dev-only)
- [ ] Rate limiting active on auth endpoints (keyed by IP + email)
- [ ] Recovery tokens not logged
- [ ] User-scoped authorization verified
- [ ] CORS configured for frontend only
- [ ] Secure cookies enabled in production
- [ ] Google sign-in configured with a real `GOOGLE_CLIENT_ID` (otherwise the endpoint is disabled)
- [ ] Database backups enabled if available
