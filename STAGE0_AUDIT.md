# My Day — Stage 0 Production-Readiness Audit

- **Date:** 2026-12-22
- **Scope:** Stage 0 only — read-only audit. No product code changed. No dependencies added. No branch of product work started.
- **Repo root:** `C:\Users\ASUS\Downloads\my_day_main\My_day`
- **Branch:** `main`, 1 commit ahead of origin. Last commit `11599a1`.
- **Product name:** "My Day" (`my-day` 0.1.0). "KAMAZAY" appears only as the GitHub owner handle `kamazaynutdinov0210/My_day`; the product's own name everywhere in code, UI and installer is **My Day**.

> **Important:** the working tree is not clean. There are ~22 modified tracked files plus untracked `rust/`, `.cargo/`, `AI_WORKFLOW/`, `CLAUDE.md`, `handoff.md` from other, in-flight workstreams (a UI/UX QA pass and a Rust/Tauri port). Every check result below is for the working tree **as it stands now**, which differs from committed `HEAD`. See §3 for how this changes the build result.

---

## 1. Shipping app + architecture map

### What actually ships
The **Electron Windows desktop app** (`apps/desktop`) is the shipping product: an offline-first, single-user, local-only productivity app for Windows x64. README badge claims **Windows 10 / 11 x64**, Electron **45.7**, release **v0.1.0**. The web and server stacks are not shipped standalone to end users — they run *inside* the desktop app as local child processes. (A hosted/server deployment also exists via `docker-compose.yml` + the PostgreSQL schema, but the end-user deliverable is the desktop installer.)

### Monorepo layout
pnpm 9.15.9 + Turbo 2 workspace, Node engine `>=22.12.0` (CI uses Node 22; this machine runs Node **26.15.1**).

| Workspace | Stack | Role |
|---|---|---|
| `apps/web` | Next.js 15 / React 19, Tailwind, zustand, @tanstack/react-query, @dnd-kit, recharts, lucide | UI (runs as a local Next server in desktop; static/hosted on server) |
| `apps/api` | NestJS + Express, Prisma, Joi env validation, Swagger (dev only), @nestjs/throttler | REST API, 24 feature modules |
| `apps/desktop` | Electron 45.7 + electron-builder (NSIS) | Shell that owns data dir, migrations, backups, and the local service processes |
| `packages/` | `api-client`, `config`, `shared`, `types`, `ui` | Shared code; `types` holds the enum source of truth |
| `workers/` | `analytics`, `notifications`, `reminders`, `synchronization` | Background jobs (reminders worker ships with desktop) |
| `prisma/` | Two schemas (see §2) | Data model source of truth |

### API surface
NestJS app (`apps/api/src/app.module.ts`) mounts 24 modules: auth, users, tasks, projects, calendar, notes, reminders, notifications, activity, ai, analytics, habits, health, integrations, tags, emails, messages, time-entries, search, push, briefing, prisma, common. All routes under `/api`. Health at `/api/health`; metrics at `/api/health/metrics` (gated by `METRICS_TOKEN`, 401 if unset/absent). Auth = opaque http-only session cookie + CSRF cookie (`CSRF_SECRET`), optional TOTP 2FA, sudo step-up, Google OAuth, web push, rate limiting (DB-backed on Postgres, in-memory on SQLite). Swagger served only when `NODE_ENV!=='production'`.

### Electron main/preload/renderer boundary
Boundary is **hardened** (`apps/desktop/src/{main,preload,services,ipc-security}.ts`):
- **Renderer** loads only the local proxy origin `http://127.0.0.1:<proxyPort>`. `will-navigate` is constrained to the app origin; `setWindowOpenHandler` denies all popups; `will-attach-webview` prevented; all session permission/device handlers deny.
- **Preload** (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) exposes a single `window.myDayDesktop` bridge over `ipcRenderer.invoke` — storage (backup/restore/import/verify/export/choose-dir), AI config, and `desktop:get-info`. No raw Node surface.
- **Main** guards every IPC handler with `isExactAppOrigin(sender URL, currentOrigin)` (exact parsed-origin compare, fail-closed against userinfo-trick / unparseable URLs). Backup *import* is one-shot: the restore handler ignores any renderer-supplied path and only acts on the folder the user picked in the native dialog.
- **Services** (`services.ts`): spawns Nest API, Next server, and reminders worker as child processes, each bound to `127.0.0.1` on an ephemeral free port, fronted by a loopback proxy (`local-proxy.ts`) carrying a per-session `LOCAL_API_TOKEN` (`x-myday-local-token`). Secrets (`CSRF_SECRET`, `TWO_FACTOR_ENCRYPTION_KEY`, AI key) are generated/held in the main process (`secure-config.ts`), never in the renderer. Integrations and SMTP/VAPID/Google are disabled in the desktop env (`FEATURE_INTEGRATIONS: 'false'`).

---

## 2. Data storage + migration risk

### Where user data lives
Desktop user data lives **outside** the install dir, at `%LOCALAPPDATA%\MyDay\Data` (overridable by `MYDAY_DATA_DIR` or a user-chosen pointer in `%LOCALAPPDATA%\MyDay\data-location.json`). Layout (`data-dir.ts`): `database/myday.db` (SQLite), `database/database-metadata.json` (appVersion, `database:'sqlite'`, `schemaVersion`, timestamps), `backups/{automatic,manual}/`, `exports/…`, `attachments/…`, `ai/…`, `logs/…`, `cache/`, `settings/` (backup-config, secure-config, ai-config). Installer sets `deleteAppDataOnUninstall: false` — **uninstall never deletes user data.**

### Two Prisma schemas — the core migration risk
- `prisma/schema.prisma` — **PostgreSQL** (server deployment). Full native enums, `Int[]`, `Json`, `String[]`. 16 committed migrations under `prisma/migrations/`.
- `prisma/desktop/schema.prisma` — **SQLite** (desktop). **Generated** from the Postgres schema by `scripts/convert-sqlite-schema.py` (do not hand-edit). One committed migration `20261213000000_init`. The converter degrades types SQLite can't hold:
  - every native enum → `String` (allowed values enforced only at the DTO layer via `@IsEnum`),
  - `scheduleDays Int[]` → `String`, `metadata Json?` / `stats Json` / `to String[]` → `String`.

**Risk surface of any schema change:**
1. A model/enum/column change must be made in the Postgres schema **and** regenerated into the SQLite schema via the Python converter, **and** a migration added to *both* `prisma/migrations/` and `prisma/desktop/migrations/`. Missing either side silently diverges the shipped app from the server.
2. SQLite enum values are only validated in DTOs — a new enum value needs matching DTO/`enums.ts`/UI updates or data can round-trip into an unrepresentable state. (This exact class of gap is live right now — see §3, the `PROCESSING` build break.)
3. Type-degraded columns (`Int[]`/`Json`/`String[]` → `String`) mean serialization format is a contract; changing it risks un-parseable existing rows.

### Backup / restore story (desktop) — mature
- **Automatic** backup at startup when due (daily/weekly, retention default 14, configurable 1–100).
- **Pre-migration** snapshot: if the build ships a newer `schemaVersion` than the DB records (or the recorded version is unknown, e.g. just after a restore), it snapshots *before* running `prisma migrate deploy`.
- **Pre-restore** snapshot before overwriting on any restore.
- **Integrity:** `verifySqliteFile` (SQLite integrity) gates restores and data-dir moves; data-dir move additionally verifies a **SHA-256 hash match** of source vs copied DB and rolls back on any failure.
- **Restore deliberately drops the restored metadata's `schemaVersion`** so the next launch treats it as unknown and snapshots again before migrating (safe-by-default).
- Boot failure shows a dialog pointing at the data folder and the backups there; "My Day never overwrites an existing database silently."

Server deployment relies on standard PostgreSQL backup (not app-managed); this is an owner decision point for the hosted variant.

---

## 3. Tests, lint, typecheck, build, audit — commands and results

All run from repo root on the current working tree, Node 26.15.1, pnpm 9.15.9. Exact commands and verdicts:

| Check | Command | Result | Verdict |
|---|---|---|---|
| Lint | `pnpm lint` | 7/7 tasks ok, exit 0 | **Verified PASS** |
| Test | `pnpm test` | 8/8 tasks ok, exit 0 — api **260 passed, 2 skipped** (30 files, 1 skipped); web **37 passed** (5 files); desktop **39 passed** (7 files); worker-reminders **12 passed** (1 file). ~348 passed total | **Verified PASS** |
| Build | `pnpm build` | exit 1 — 6/7 packages ok; **`@my-day/web` fails to compile** | **Verified FAIL (in-flight cause)** → **FIXED in Stage 1 C-1, now exit 0 (7/7)** |
| Typecheck | `pnpm typecheck` | exit 1 — 14/15 tasks ok; web blocked (typecheck dependsOn build) | **Blocked by the same web build failure** → **FIXED in Stage 1 C-1, now exit 0 (16/16)** |
| Dep audit (prod, CI gate) | `pnpm audit --prod --audit-level=high` | exit 0 — **1 moderate**, 0 high/critical | **Verified PASS** |
| Dep audit (full tree) | `pnpm audit` | 36 total: 11 moderate, **23 high, 2 critical** — all in dev deps | **Verified (informational)** |

### Build failure — root cause (in-flight, not a baseline defect)
`apps/web/src/app/(app)/reminders/page.tsx:14`:
```
Type error: Property 'PROCESSING' is missing in type '{ SCHEDULED; SENT; DISMISSED; FAILED; CANCELLED }'
but required in type 'Record<"SCHEDULED" | "PROCESSING" | "SENT" | "DISMISSED" | "FAILED" | "CANCELLED", ...>'.
```
Cause: `packages/types/src/enums.ts` has an **uncommitted** addition of `"PROCESSING"` to `REMINDER_STATUS` (part of the Rust-port workstream; matches the DB migration `20261128223813_add_reminder_processing_status` and the Prisma `ReminderStatus` enum). The committed web consumer `reminders/page.tsx` (its `STATUS_TONE` map) was not updated, so the widened enum no longer satisfies the `Record<ReminderStatus, …>` type.

- `reminders/page.tsx` is unchanged from HEAD; only `enums.ts` is modified. High-confidence inference (not separately re-run to avoid touching the shared tree): **committed `HEAD` builds and typechecks clean**; the red build is caused by another session's in-progress change, not by baseline code.
- Not fixed here: Stage 0 is read-only, and the fix belongs to the workstream that widened the enum. One-line fix when owner approves: add `PROCESSING: "muted"` (or chosen tone) to `STATUS_TONE`.

### Dependency audit detail
- **Prod, CI gate (`--audit-level=high`): PASS.** The only prod finding is 1 moderate: `semver` 7.8.5 ReDoS (GHSA-rfgr-cjwv-66j6), transitive via `apps/web > next@15.5.29 > sharp@0.35.5 > semver`. Patched in `>=7.8.6`.
- **Full tree: 2 critical + 23 high are all dev-only** (e.g. `vite` network-exposed dev server via `vitest`). They do not ship in the Electron bundle, which is why CI gates only `--prod`. Worth tracking but not a release blocker for the desktop artifact.

### CI (`.github/workflows/ci.yml`)
Three jobs, mirrors the above and more: (1) **checks** — install (frozen lockfile), `pnpm audit --prod --audit-level=high`, lint, build, typecheck, test; (2) **database** — `prisma migrate deploy` to a fresh Postgres 16, `prisma migrate diff --exit-code` (fails if schema edited without a migration), builds the API and asserts `/api/health` returns `"status":"ok"` + `"db":"ok"`; (3) **docker** — builds all images, boots the hardened compose stack, asserts health through the proxy, CSP `frame-ancestors 'none'`, no Google origins without a client ID, and metrics-token 401/200. `release.yml` + `pages.yml` also present. No desktop packaging or E2E/Playwright job in CI. `test:e2e` wiring exists in turbo but no E2E specs were found in-tree.

---

## 4. Baseline measurements (measured now) + proposed targets (for owner approval — not acted on)

### Measured on this machine
| Metric | Value | Note |
|---|---|---|
| NSIS installer | **417 MB** (`dist-new-installer/My-Day-Setup-x64.exe`) | existing artifact, prior packaging |
| Portable exe | **228 MB** (`dist-new-portable/My-Day-Portable-x64.exe`) | existing artifact |
| API compiled (`apps/api/dist`) | **2.6 MB** | — |
| Web `.next` dir | 377 MB (static assets 2.1 MB) | includes build cache; static payload is the 2.1 MB |
| Web First Load JS — shared | **103 kB** | measured after C-1 green build |
| Web First Load JS — largest routes | **/habits 292 kB, /analytics 284 kB**, /calendar 177 kB; rest ~149–171 kB | all routes `ƒ` (SSR); raw (uncompressed) per Next report |
| Unit tests | **348 passed, 2 skipped**, ~0 flakes this run | 43 test files across 4 workspaces |
| Cold start (app launch → window) | **NOT measured** | needs launching the packaged Electron app; splash shows immediately, real backends come up behind it |
| Web First Load JS per route | **measured** (see rows above) | obtained after the C-1 build fix |

### Proposed numeric targets (owner to approve before Stage 1 acts on them)
- Installer ≤ **200 MB** (current 417 MB is high for a to-do app; most is bundled Node/Electron/Next server + Prisma engines).
- Cold start to interactive ≤ **3 s** on a mid-range Windows 11 laptop.
- Web largest-route First Load JS ≤ **250 KB** gzipped.
- `/api/health` p50 ≤ **50 ms** local.
- Unit-test line coverage target ≥ **70%** (no coverage number is produced today).
- Zero high/critical in the **shipped** dependency tree; dev-tree high/critical tracked with a remediation deadline.

All targets above are proposals only; Stage 0 changed nothing.

---

## 5. Prioritized plan across Stages 1–4

### Stage 1 — Critical (blocks a trustworthy release)
1. **Green the build.** Resolve the `PROCESSING` enum fan-out (update `reminders/page.tsx` `STATUS_TONE` and any other `Record<ReminderStatus,…>` consumer). Confirm `pnpm build` + `pnpm typecheck` exit 0 on the working tree. *(C-1)*
2. **Reconcile the in-flight working tree.** ~22 modified files + untracked `rust/` port, `AI_WORKFLOW/`, etc. are uncommitted. Decide what is release scope vs. parallel experiments, so the audited artifact matches what ships. *(C-2)*
3. **Schema-change safety procedure, written down.** Document and enforce the dual-schema workflow (Postgres schema → `convert-sqlite-schema.py` → migrations on both sides → DTO/enum/UI update), and add a CI guard that the SQLite schema/migration is regenerated when the Postgres one changes. *(C-3)*
4. **Prove restore.** Run an actual backup→corrupt→restore cycle on a packaged build and record it. Code path is mature; it has not been demonstrated end-to-end in this audit. *(C-4)*

### Stage 2 — Product (correctness and completeness)
5. Web E2E coverage (Playwright wiring exists, specs do not) for the core flows: login/2FA, task CRUD, calendar recurrence + overrides, reminders, habits. *(P-1)*
6. Desktop packaging in CI (today CI never builds the installer; packaging regressions ship undetected). *(P-2)*
7. Coverage reporting enabled (`vitest --coverage`) with the agreed target. *(P-3)*

### Stage 3 — Quality (hardening and size)
8. Installer size reduction toward target (prune bundled server deps, Prisma engines, Next standalone trimming). *(Q-1)* → **Stage 3: installer 187 MB, was at least 303 MB when rebuilt before the change (0.1.0 release: 416 MB); unpacked app 625 MB, was 1,130 MB**
9. Dev-dependency vuln remediation: bump `vitest`/`vite` past the critical, bump transitive `semver`≥7.8.6 (override) to clear the prod moderate. *(Q-2)* → **Stage 3: 0 critical, 0 high, 0 production findings; 6 moderate remain in dev tools (`glob`, `minimatch` via `@nestjs/cli` and `typescript-eslint`). The desktop build also ignored the lockfile (55 packages differed); it now installs from it.**
10. Startup-time measurement harness + target enforcement. *(Q-3)* → **Stage 3: `apps/desktop/scripts/measure-startup.mjs`, everyday launch about 3.0 s on the dev machine; first run of a freshly written build 27–45 s. CI only reports the time: the limit needs owner approval.**

### Stage 4 — Launch
11. Owner-input placeholders filled (§6), code-signing, auto-update story, support/privacy/terms URLs wired into the shipped UI (routes `privacy`, `terms` exist in `apps/web`). *(L-1)* → **Stage 4: licence and support added to the legal pages, `LICENSE`, README and download page. Owner decided: unsigned, manual updates, launch waits for the Rust app.**
12. Release checklist + versioning/changelog discipline (`CHANGELOG.md` present). *(L-2)* → **Stage 4: `docs/RELEASE_CHECKLIST.md` rewritten with Rust launch gates. The release workflow checks tag, version and changelog, verifies the packaged app and creates only a draft; Pages deploys by hand. Not yet run on GitHub.**

**Critical + high findings first:** C-1 (build), C-2 (tree reconciliation), C-3 (schema safety), C-4 (restore proof) are the gating items; everything else follows.

---

## 6. Owner-input placeholders (blank — not invented)

| # | Item | Status | Note from repo (if any) |
|---|---|---|---|
| O-1 | Support contact | **Decided 2026-12-23: GitHub Issues** | `EMAIL_FROM` defaults to `noreply@myday.local` (not a support address) |
| O-2 | Website / domain | **PLACEHOLDER — owner to confirm** | GitHub Pages address is used until another is given |
| O-3 | Supported Windows versions | **PLACEHOLDER — owner to confirm** | README badge *claims* Windows 10 / 11 x64; needs owner confirmation as the supported matrix |
| O-4 | Accounts model (local-only vs. hosted sign-up) | **Local-only for the first release** (follows from the Rust decision, ADR-011/012) | desktop is local single-user; server variant has full auth; which is the product? |
| O-5 | Code-signing certificate | **Decided 2026-12-23: first release is unsigned** | electron-builder NSIS config has no signing cert; `allowElevation: false` |
| O-6 | License / price | **Decided 2026-12-23: free, all rights reserved, not open source** | `LICENSE`; the legal name of the owner is still to be filled in |

---

## Stop point

Audit, architecture map, baseline measurements, and the prioritized Stage 1–4 plan are delivered. **No product code was changed.** Awaiting owner approval before Stage 1. The one red item (web build) is traced to another session's uncommitted `PROCESSING` enum addition and is a one-line consumer fix, to be done by the owning workstream when approved — not in Stage 0.
