# Release Checklist — My Day Windows Desktop v0.1.0

Check items only when actually run. Record real output; never mark a box for
a command that was not executed in that state.

## 1. Repository gates

- [x] `pnpm install --frozen-lockfile` — PASS
- [x] `pnpm typecheck` — PASS (10/10)
- [x] `pnpm lint` — PASS
- [x] `pnpm test` — PASS (api 167 + 2 skipped, desktop 9, worker 10, web 37)
- [x] `pnpm build` — PASS (`/privacy`, `/terms` present)
- [x] `pnpm test:e2e` — PASS but **no browser suite exists**; turbo runs
      builds only. Packaged verifier is the real e2e (below).
- [x] `prisma migrate diff --exit-code` vs local PostgreSQL — PASS
      (“No difference detected.”)
- [x] `pnpm audit` — recorded honestly: 0 critical; 21 high + 10 moderate
      are build-time tooling only (`tar`, `glob`, `minimatch`, `terser`);
      no advisories in shipped runtime (Electron 45.7.0 clean).

## 2. Packaging

- [x] `node apps/desktop/scripts/package-win.mjs` (includes
      `prepare-resources.mjs` staging with compiled `*.spec.js` stripped)
- [x] NSIS installer built: `apps/desktop/dist-installer/My-Day-Setup-x64.exe`
      (436,559,099 bytes)
- [x] Portable built: `apps/desktop/dist-portable/My-Day-Portable-x64.exe`
      (238,301,462 bytes)
- [x] SHA-256 recorded in `docs/FINAL_RELEASE_AUDIT.md`
      (Setup `AE58A295…1213C73`, Portable `0AB7850D…9378C`)

## 3. Packaged-app verification

- [x] `node apps/desktop/scripts/verify-packaged-e2e.mjs` on final
      `win-unpacked` — **RESULT=PASS (24 assertions)**
  - [x] offline register → truthful notice → sign-in
  - [x] Privacy page from login; Terms page from Settings
  - [x] permissions denied (geolocation, notifications)
  - [x] localized briefing sentence (no English leak in Russian UI)
  - [x] task create → backup → verify DB → AI save/no-key → honest AI failure
  - [x] restart: session + data persisted
  - [x] pre-migration snapshot (`reason: pre-migration`) before upgrade path
  - [x] restore: pre-restore snapshot, post-backup task removed
  - [x] `secure-config.json` excluded from all backups
  - [x] clean quit, 0 orphan processes
- [x] Same verifier against the **installed** app
      (`%LOCALAPPDATA%\Programs\My Day\My Day.exe`) with `resources-stage/`
      renamed away — **RESULT=PASS** (standalone proof)
- [x] Portable exe smoke launch (isolated `MYDAY_DATA_DIR`): window shown,
      DB created, clean exit

## 4. Data migration

- [x] `node scripts/migrate-postgres-to-sqlite.mjs --target <temp>.db`
      against real local PostgreSQL — all 33 models source==target, exit 0
- [x] field spot-checks (enums as strings, JSON lists, timestamps, users)
- [x] temporary migrated DB deleted after verification

## 5. Installer machine checks (done at handoff)

- [x] Ran `My-Day-Setup-x64.exe` silently (`/S`, exit 0); unsigned →
      SmartScreen “Run anyway” expected for interactive runs
- [x] Desktop + Start Menu shortcuts exist and launch the app
- [x] Data folder present under `%LOCALAPPDATA%\MyDay\Data` (`database\myday.db`)
- [x] Uninstall keeps the data folder intact (marker + DB verified)
- [x] Reinstall after uninstall keeps existing data; over-the-top upgrade
      also exit 0 with DB preserved
- [x] Portable exe launches standalone (no install), same isolated data
      folder behaviour verified

## 6. Repository hygiene before commit

- [x] No `.env`, `secure-config.json`, keys, or `resources-stage/` contents
      staged (all gitignored / untracked)
- [x] Temporary scripts removed (`apps/web/.pw-*.mjs`)
- [x] `docs/FINAL_RELEASE_AUDIT.md` written from actual run results
- [x] Commit desktop work to `main` (artifacts stay gitignored)
