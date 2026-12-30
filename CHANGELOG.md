# Changelog

Newest first. Each release gets a `## <version> — <date>` section; the release
workflow refuses a tag without one. Work in progress goes under Unreleased.

## Unreleased

### Look

- New default look: Cream in light mode, near-black with yellow in dark mode.
  A theme you already chose stays; all five themes are still in Settings.
- The sidebar moves: the highlight slides to the open page, the sidebar folds
  smoothly to icons, and the phone menu slides out when it closes.

### Reminders

- In the Windows app, reminders and habits appear as a Windows pop-up while the
  app is open, also when it is minimised. A click opens the right page. If
  Windows has them switched off, the settings say so and the taskbar button
  blinks.
- A habit with a reminder time reminds you on every planned day until you tick
  it. Before, it did so only once, when it was saved.

### Notes

- Closing the window while a note is still being saved no longer loses the last
  words and no longer leaves a second copy of a new note.

### Desktop

- Smaller download and install: the installer went from at least 303 MB to
  187 MB, the installed app from 1,130 MB to 625 MB.
- The app now ships exactly the dependency versions that were tested. Before,
  55 packages could differ.
- Fixed all critical and high dependency advisories.
- Accessibility: better contrast in every theme, visible focus, and respect
  for the reduced-motion setting.
- Privacy Policy and Terms now include the licence and where to get support.

### Signing in

- Settings → Security names each device, for example "Chrome, Windows". Only
  this short name is saved, no version and no network address. Sign-ins from
  before stay "Unknown device".
- An email confirmation link that has expired can be sent again: on the page
  that says so and in Settings → Profile.
- Two-step sign-in shows a QR code. It is drawn in the page itself; the key
  goes to no other service and can still be typed in.
- Emails to confirm an address or to reset a password are written in the
  language of the page: English, Russian or Uzbek.
- The server log no longer contains email addresses or sign-in tokens when an
  email is queued or cannot be sent, or when Google refuses a sign-in.

### Release process

- CI packages the Windows app, checks its contents and starts it.
- A release starts as a draft, after the packaged app passes its backup,
  restore and offline checks. The download page is deployed by hand.
- The licence is now stated: free to use, all rights reserved.

### Earlier unreleased work

Adapted to the actual NestJS/Next.js/Prisma 5 stack in this repository
(the V2 master prompt describes a Fastify codebase that is not present
here; see `MY_DAY_V2_PRODUCTION_REPORT.md` for the full fact-check).

### Added

- **V2-03**: PostgreSQL-backed rate-limit storage (`rate_limits` table,
  atomic upsert, SHA-256 hashed keys). Login/forgot-password buckets are
  now shared across API instances and survive restarts. Integration test
  with `TEST_DATABASE_URL` proves two instances share one bucket.
- **V2-13**: Token-protected `GET /api/health/metrics` (Prometheus text):
  HTTP counters/durations by route pattern, `reminders_due_lag_seconds`,
  `reminders_failed_total`, `emails_failed_total`. Disabled (503) when
  `METRICS_TOKEN` is unset.
- **V2-10**: CSP built by `apps/web/src/lib/csp-policy.mjs`; Google origins
  are granted only when `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set.
- **V2-01**: Docker runtime images built via `pnpm deploy --prod`
  (api 432 MB, workers 369 MB, web 1.04 GB, migrator 790 MB), separate
  `migrator` target, digests pinned, compose hardened (read-only,
  `cap_drop: ALL`, tmpfs, `POSTGRES_PASSWORD` required, no `env_file` for
  web), optional Caddy `https` profile, Docker smoke job in CI.
- **V2-14**: `renovate.json` (grouped minor/patch, patch automerge,
  `pinDigests` for actions/Docker).
- **V2-16**: Transactional email outbox (`outbound_emails` table + in-API
  dispatcher). Password-reset and verification emails are inserted in the
  same transaction as their token; sends are claimed atomically across
  instances, retried with backoff, and surfaced via
  `outbound_emails_pending`/`outbound_emails_failed` metrics.
- **V2-05**: Optional TOTP two-factor authentication (RFC 6238, no new
  dependency): encrypted secrets (`TWO_FACTOR_ENCRYPTION_KEY`), login
  challenge step for password and Google sign-in, replay protection,
  8 one-time backup codes, setup/confirm/disable in Settings.
- **V2-04**: Playwright specs — login second-factor step, axe checks, and a
  gated real-API flow (`E2E_REAL_API=1`); 8/8 with the flag against the
  production build (7 passed + 1 gated skip without it).
- **V2-09**: Step-up ("sudo") mode — `POST /auth/sudo` (password, TOTP or
  backup code, or a fresh Google credential bound to the account) marks the
  session sudo-fresh for 10 minutes; `SudoGuard` protects account deletion
  and 2FA setup/disable. Password change also marks the current session.
- **V2-06**: Web Push — subscription endpoints under `/push/*` (owner-scoped,
  foreign endpoint → 409, 503 when VAPID is unset), service worker, Settings
  opt-in, and delivery from the reminders worker with dead-endpoint pruning
  (404/410). Disabled cleanly when `VAPID_*` is not configured.
- **V2-15**: `scripts/load-test.mjs` smoke harness (`pnpm load-test`) and
  optional manual pg_trgm search indexes (`prisma/manual/search-trgm-indexes.sql`;
  not a Prisma migration, so `migrate diff` stays clean).
- **V2-18**: Calendar accessibility — real labels, `role="alert"` errors,
  semantic event list with `<time dateTime>`, named delete buttons, live
  loading region.
- **V2-08**: Calendar recurrence expansion (wall-clock in the event timezone,
  DST-safe; FREQ/INTERVAL/COUNT/UNTIL), per-occurrence overrides (skip/move a
  single occurrence, owner-scoped), month/week/agenda views and week
  drag&drop in the web UI.
- **V2-04/V2-18**: axe accessibility checks (`@axe-core/playwright`) on the
  login, forgot-password, reset-password and verify-email pages and the
  authenticated calendar, plus a real-API Playwright flow (register →
  sign in → calendar event → week view). Contrast fixes from axe findings
  (raised `--muted` token, removed low-contrast utilities); axe helpers wait
  for entrance animations to settle before scanning.
- **V2-09 UI**: Google step-up button in Settings (GIS credential →
  `POST /auth/sudo`) so Google-only accounts can reach sudo mode.

### Fixed

- Compose API healthcheck used `localhost`, which resolves to IPv6 `::1`
  while the API binds IPv4 `0.0.0.0` — now uses `127.0.0.1`.
- §4 security deviations closed: email links carry tokens in the URL
  fragment (not `?token=`); forgot-password runs a dummy Argon2 for unknown
  emails; `CsrfGuard` additionally verifies `Origin` when present; cookies
  use the `__Host-` prefix whenever `Secure` is set; Google sign-in no
  longer auto-links to an existing password account; the API database
  session is pinned to UTC (`options=-c timezone=UTC`, verified against a
  non-UTC server default).
- CSP now uses a per-request nonce (`script-src 'self' 'nonce-…'` via web
  middleware) instead of static `unsafe-inline` for scripts; production
  Playwright passes under the nonce policy.
- Request body limit is 512 KB; oversized payloads return
  `413 PAYLOAD_TOO_LARGE` (previously the parser error surfaced as 500).
- Registration is indistinguishable for fresh vs. existing emails: both
  return the same neutral 201 and no session is issued on register
  (duplicate attempts run a dummy Argon2 and send nothing).
- `.env.example` now documents `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and
  `FEATURE_INTEGRATIONS` (found by cross-checking code env vars against the
  example file).
