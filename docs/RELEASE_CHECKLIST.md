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
- [ ] NSIS installer built: `apps/desktop/dist-installer/My-Day-Setup-x64.exe`
- [ ] Portable built: `apps/desktop/dist-portable/My-Day-Portable-x64.exe`
- [ ] SHA-256 recorded in `docs/FINAL_RELEASE_AUDIT.md`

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

## 4. Data migration

- [x] `node scripts/migrate-postgres-to-sqlite.mjs --target <temp>.db`
      against real local PostgreSQL — all 33 models source==target, exit 0
- [x] field spot-checks (enums as strings, JSON lists, timestamps, users)
- [x] temporary migrated DB deleted after verification

## 5. Installer machine checks (do at handoff)

- [ ] Run `My-Day-Setup-x64.exe` (accept SmartScreen “Run anyway”)
- [ ] Desktop + Start Menu shortcuts exist and launch the app
- [ ] Fresh data folder appears under `%LOCALAPPDATA%\MyDay\Data`
- [ ] Uninstall via Windows keeps the data folder intact
- [ ] Reinstall over the top keeps existing account/data
- [ ] Portable exe launches standalone (no install), same data folder

## 6. Repository hygiene before commit

- [x] No `.env`, `secure-config.json`, keys, or `resources-stage/` contents
      staged (all gitignored / untracked)
- [x] Temporary scripts removed (`apps/web/.pw-*.mjs`)
- [x] `docs/FINAL_RELEASE_AUDIT.md` written from actual run results
- [ ] Commit desktop work to `main` (artifacts stay gitignored)
