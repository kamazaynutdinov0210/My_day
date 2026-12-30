# Security Review — Desktop Release

Scope: the Windows desktop changes (Electron shell, local proxy, data
directory handling, backups, AI configuration) plus their interaction with
the existing API/web security controls. This is an internal implementation
review based on the controls in code; it is **not** an independent audit or
a guarantee of security.

## Electron / renderer hardening

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
  `webSecurity: true` on the BrowserWindow.
- Navigation is pinned to the loopback proxy origin; `window.open` denied.
- All session permissions (camera, microphone, geolocation, notifications,
  USB/serial, clipboard-read, etc.) are denied by
  `setPermissionRequestHandler`/`setPermissionCheckHandler`/
  `setDevicePermissionHandler`; `<webview>` attachment is blocked. The main
  process shows the reminder pop-ups, so web content needs no OS notification
  permission.
- Preload exposes a narrow, typed bridge only; no `ipcRenderer` passthrough,
  no remote module, no shell execution from the renderer.

## IPC validation

Every `storage:*` / `ai:*` / `reminders:*` handler:

- rejects senders whose URL is not the current app origin,
- validates payload shape (records, enums, URL schemes, numeric ranges,
  string length/whitespace rules for API keys),
- confines backup ids to `Data/backups/` (`resolveBackupPath` prefix check)
  and import paths to absolute paths that must contain a valid
  `database/myday.db` (SQLite header check),
- serializes destructive work behind a single `busy` flag.

`reminders:show` takes text only, ignores anything else and can do nothing but
show pop-ups. The text is escaped before it goes into the XML of a pop-up, so a
title cannot add a button or a link. The page address of a clicked pop-up goes
back to the app's own page and is never opened by the main process.
`reminders:allowed` and `reminders:open-settings` take nothing from the page:
the first reads two fixed registry values with `System32\reg.exe`, the second
opens one fixed address, `ms-settings:notifications`.

## Local network surface

- API, web and worker bind `127.0.0.1` only, on ephemeral ports.
- The proxy is the sole entry point; `/api/*` requests get a per-session
  random token (`LOCAL_API_TOKEN`) verified with SHA-256 + `timingSafeEqual`
  in `app.setup.ts`. Unset on server deployments (middleware inactive).
- API `APP_URL`/`WEB_ORIGIN` are pinned to the proxy origin so the existing
  CSRF/origin guards evaluate against the real renderer origin.
- Children are spawned with an explicit environment allowlist-style
  construction; integrations/Google/SMTP/VAPID/metrics values are blanked
  and `FEATURE_INTEGRATIONS=false` in desktop mode.

## Secrets and data protection

- CSRF secret, TOTP key and AI key: DPAPI via `safeStorage` in
  `Data/settings/secure-config.json`; plaintext fallback file used only when
  the OS keystore is unavailable (documented in code).
- Backups exclude the secure-config file entirely; manifests carry hashes,
  not secrets. AI non-secret config (`ai-config.json`) contains no key.
- Data-folder change verifies the copied database (SQLite header + SHA-256
  equality) before switching the pointer; failure rolls back untouched.
- Restore removes stale WAL sidecars before replacing the DB and verifies
  the restored file; a pre-restore backup is automatic.

## Existing web/API controls (unchanged, reused)

Session cookies (HttpOnly, `__Host-` in production), CSRF double-submit,
argon2 password hashing, DTO validation on every endpoint, ownership checks
in services, Prisma parameterized queries (no string-concatenated SQL in the
new paths; the SQLite health branch uses model queries), strict CSP from
middleware, and rate limiting (PostgreSQL upsert path and a new SQLite
model-operation path in the database throttler storage).

## Desktop-specific review notes

- `storage:open-folder` maps a fixed enum of folder kinds — the renderer
  cannot ask the main process to open arbitrary paths.
- AI test-connection runs in the main process with the DPAPI key; error
  strings never include the key, request bodies or provider responses.
- Child stdout/stderr go to `Data/logs/application/desktop.log` (local only).
  API logs must never contain prompts/keys — the AI provider logs only
  failure classes/status (see `docs/AI_SECURITY.md`).

## Known residual risks

- Same-user malware can read DPAPI output and child-process environments;
  desktop security assumes a trustworthy user session.
- The loopback proxy adds its own token, but any same-machine process that
  discovers the proxy port could attempt requests; the per-session token
  (injected only by the proxy) plus session/CSRF cookies keep this within
  the same trust boundary as the hosted app on localhost.
- No code signing in this release: Windows SmartScreen may warn on first
  install. Signing certificates were out of scope and are not faked.
