# Testing

Verification is layered. Nothing below should be reported as passing unless
the command was actually run in that state; the release checklist
(`docs/RELEASE_CHECKLIST.md`) records what was run for a given build.

## Existing gates (server/web, must stay green)

```powershell
pnpm install --frozen-lockfile
pnpm typecheck        # turbo: web, ui, api, workers (PostgreSQL Prisma client)
pnpm lint             # turbo lint
pnpm test             # turbo test (Vitest unit suites)
pnpm build            # turbo build
pnpm test:e2e         # Playwright (where configured)
pnpm audit            # dependency audit
```

CI (`.github/workflows/*`) additionally verifies that PostgreSQL migrations
match `prisma/schema.prisma` (`migrate diff --exit-code`) and smoke-builds
the Docker images.

## Desktop-specific checks

```powershell
# Compile the Electron shell (main/preload/services):
pnpm --filter @my-day/desktop compile

# Desktop unit tests (data-directory resolution, folder skeleton, backup
# configuration validation):
pnpm --filter @my-day/desktop test

# Stage the runtime bundles (temporarily generates the SQLite Prisma
# client, then restores the PostgreSQL one):
node apps/desktop/scripts/prepare-resources.mjs

# Build installers:
node apps/desktop/scripts/package-win.mjs            # NSIS + portable
node apps/desktop/scripts/package-win.mjs --no-prepare --no-portable
```

Staged-runtime smoke (no Electron): run `prisma migrate deploy` with the
staged CLI against a temp `file:` database, spawn the staged API and web
server on loopback ports, and assert `GET /api/health` (with the local
token) and `GET /` return 200. This exercises the exact bundles that ship.

Packaged-app verification (authoritative): after an unpacked build, run

```powershell
node apps/desktop/scripts/verify-packaged-e2e.mjs
# or point it at another build:
$env:MYDAY_EXE="D:\build\win-unpacked\My Day.exe"; node apps/desktop/scripts/verify-packaged-e2e.mjs
```

It launches the real exe with a throwaway `MYDAY_DATA_DIR` and asserts:
permission denial, the Start menu entry for the reminder pop-ups, Privacy page
from login, truthful offline registration notice, sign-in, task creation,
manual backup + database integrity check, AI config without a key failing
honestly, restart persistence, automatic startup backup, restore with
pre-restore snapshot (and removal of data created after the backup), legal
pages from Settings, secrets excluded from backups, and a clean quit. It prints
`RESULT=PASS` and exits 0 only when every assertion passes; screenshots go to
`%TEMP%\myday-packaged-e2e`.

An unpacked build that is started by hand takes over the Start menu entry of an
installed My Day, until the installed one starts again. This script and
`measure-startup.mjs` give the entry back.

PostgreSQL → SQLite migration for existing server users:

```powershell
node scripts/migrate-postgres-to-sqlite.mjs --target C:\path\new-myday.db
```

It refuses to overwrite a non-empty target, exports read-only, migrates,
imports in FK order, verifies per-model counts, and prints a report.

## Dual-client caution for developers

`prepare-resources.mjs` swaps the generated Prisma client to the SQLite
schema while building, then restores the PostgreSQL client in a `finally`.
If generation fails part-way (e.g. a dev API server holds
`query_engine-windows.dll.node` open — stop it first), run:

```powershell
pnpm db:generate   # restore the PostgreSQL client
```

## Manual workflow checklist (desktop)

- A. First run: fresh data folder, register, create task/project/event/note.
- B. Restart app: everything persists; timer state survives.
- C. Offline: block network (AI unconfigured), repeat core flows.
- D. Backup → modify data → restore: pre-restore snapshot exists, data reverts.
- E. Change data folder to a new empty folder: switch succeeds, old folder intact.
- F. AI: save config without key (masked), test connection fails gracefully,
  remove key with confirmation.
- G. Uninstall/reinstall: data folder untouched by both operations.
- H. Reminder pop-up: a reminder due in a minute, window minimised. The pop-up
  comes with a sound and stays, also with "Do not disturb" on; a click opens
  the Reminders page. Its "Close" button opens nothing and leaves the reminder
  unread at the bell. A habit with a reminder time does the same and opens
  Habits. Quitting takes it away. With notifications off in the Windows
  settings, the taskbar button blinks and Settings → Notifications says why.
  `verify-packaged-e2e.mjs` does not cover this, because Windows and not the
  app draws the pop-up. Do it again after every Electron update: it is Electron
  that tells a click from "Close".
- I. Portable edition: after quitting, the Start menu has the same My Day entry
  as before, or none.
