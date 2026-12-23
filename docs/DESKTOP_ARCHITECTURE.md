# My Day Desktop Architecture

My Day ships in two forms from the same codebase:

| Form | Runtime | Database | Entry point |
| --- | --- | --- | --- |
| Server (Docker/hosted) | NestJS API + Next.js web + workers | PostgreSQL via Prisma | `docker-compose.yml` |
| Windows desktop | Electron shell spawning the same API/web/worker bundles | SQLite (Prisma) in the local data folder | `My-Day-Setup-x64.exe` |

## Desktop process model

```text
┌──────────────────────── Electron main process ────────────────────────┐
│  • resolves/creates the data directory                                 │
│  • loads DPAPI-encrypted secrets (safeStorage) + AI/backup config      │
│  • runs `prisma migrate deploy` against the SQLite schema              │
│  • spawns child processes (bundled node.exe), waits for health         │
│  • loopback reverse proxy  http://127.0.0.1:<random port>              │
│        /api/*  -> Nest API      (adds per-session local token)         │
│        everything else -> Next.js web server                           │
│  • validated IPC handlers for storage / backup / AI settings           │
└──────────────┬──────────────────┬──────────────────────┬───────────────┘
               │                  │                      │
        Nest API (127.0.0.1)  Next web (127.0.0.1)  Reminders worker
        SQLite myday.db       same React UI         polls SQLite
```

- All child services bind **127.0.0.1 on ephemeral ports** chosen at startup.
  The renderer only ever talks to the proxy origin, so cookies, CSRF checks
  and `Origin` validation behave exactly like the hosted deployment
  (`APP_URL`/`WEB_ORIGIN` are set to the proxy origin for the API child).
- The API additionally requires a per-session token (`x-myday-local-token`,
  constant-time compared in `apps/api/src/app.setup.ts`) that only the
  Electron proxy injects. The token is generated per launch and never leaves
  the main process / API child environment.
- A bundled `node.exe` (copied from the build machine's Node at packaging
  time) runs the API, web and worker children, so end users need no Node,
  pnpm, Docker or PATH setup. Native dependencies (e.g. `argon2`) therefore
  run under a standard Node ABI, not Electron-as-Node.
- Single-instance lock: launching My Day twice focuses the existing window.
- Shutdown stops worker → API → web → proxy (`before-quit` is intercepted
  until children have exited).

## Renderer security posture

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
  `webSecurity: true`; navigation away from the proxy origin is blocked and
  `window.open` is denied.
- The preload bridge exposes only the `desktop:*`, `storage:*` and `ai:*`
  IPC channels listed in `apps/desktop/src/preload.ts`. Every handler
  re-checks that the sender URL belongs to the app origin and validates its
  payload (AI provider enum, URL scheme, numeric ranges, backup-id path
  containment, absolute import paths).
- The AI API key never reaches the renderer: Settings shows only a masked
  suffix, key changes go through IPC into DPAPI-backed storage, and the key
  is handed to the API child as an environment variable at spawn time.

## Code reuse (no second implementation)

- The desktop bundles are built from the **same** `apps/api`, `apps/web` and
  `workers/reminders` sources as the server deployment
  (`apps/desktop/scripts/prepare-resources.mjs`). Their production
  dependencies are installed exactly as pinned in `pnpm-lock.yaml`, then
  packages and files the packaged app never loads are removed.
- One Prisma schema family, two providers: `prisma/schema.prisma`
  (PostgreSQL, server) and the generated `prisma/desktop/schema.prisma`
  (SQLite, desktop). See `docs/LOCAL_DATABASE.md`.
- Service code that differs by provider goes through
  `apps/api/src/common/sqlite-compat.ts` (JSON/list encoding, case-insensitive
  contains) and `PrismaService.isSqlite`, so business logic is shared.

## Startup sequence

1. Resolve data directory (pointer file or `%LOCALAPPDATA%\MyDay\Data`).
2. Create/validate the folder skeleton + `database-metadata.json`.
3. Load/create DPAPI secrets; load AI + backup configuration.
4. If an automatic backup is due (daily/weekly per settings) and a database
   already exists, create one before touching anything.
5. `prisma migrate deploy` (safe, additive migrations only). On failure the
   app shows the data-folder path and recovery guidance and quits — it never
   silently replaces an inaccessible database with an empty one.
6. Spawn web, then API, then reminders worker; wait for HTTP health.
7. Start the loopback proxy, verify `/api/health` through it, open the window.

## Known scope limits (honest)

- The `notifications`, `analytics` and `synchronization` workers are
  README-only stubs in this repository and are not spawned in either form;
  reminders processing (the only real worker) runs while the app is open.
  There is no background Windows service, so reminder delivery happens
  while My Day is running — see `docs/OFFLINE_MODE.md`.
- Integrations are disabled in desktop mode (`FEATURE_INTEGRATIONS=false`);
  the backend provider `connect` flow has no OAuth exchange yet, so the
  desktop build does not pretend anything is connected.
