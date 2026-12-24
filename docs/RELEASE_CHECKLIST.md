# Release Checklist — My Day for Windows

Check items only when actually run on the exact commit being released. Copy
sections A–D into the release's tracking issue and tick them there; this file
stays blank. Record real output, never an expected result.

## A. Before the first public release

Owner decisions of December 23, 2026: free but not open source (`LICENSE`),
support through GitHub Issues, unsigned first release, updates installed by
hand, and **the first public release is the Rust app**, not the Electron app.

- [ ] Git can push (`git-remote-https.exe` is restored) and CI is green on GitHub
- [ ] Rust launch gates (section B) are all met
- [ ] Replace "the My Day author" in `LICENSE` with the legal name of the owner
- [ ] A native speaker has read the Russian and Uzbek legal pages
- [ ] GitHub → Settings → Pages → Source is set to **GitHub Actions**
- [ ] GitHub → Settings → Security → private vulnerability reporting is on, so
      security problems are not reported in public issues
- [ ] The startup limit (proposed 3 s) and installer limit (proposed 200 MB)
      are approved

## B. Rust launch gates

The Electron app is the reference. The Rust app may replace it when:

- [ ] Every unit passes `rust-anything gate`, `obligations --check` lists
      nothing, and the exe runs on a PC without Node.js
- [ ] All six security parity gates in `rust/MAP.md` hold
- [ ] `rust/` and its shims are committed, and CI builds and tests them
- [ ] **Upgrade in place:** on a *copy* of a real Electron data folder, every
      account, task, note, attachment and setting is still there
- [ ] **Encrypted settings survive.** Electron does not encrypt
      `secure-config.json` with DPAPI directly: the key is stored, protected by
      DPAPI, in `Local State` inside Electron's own profile
      (`%APPDATA%\@my-day\desktop`), outside the data folder. The Rust app must
      read that key too. Otherwise the AI key and the key behind two-factor
      sign-in are lost and users with 2FA may be locked out. Test with 2FA on
- [ ] Backups made by the Electron app restore in the Rust app
- [ ] Installing over the Electron app leaves one app, working shortcuts and
      the data folder intact; both apps can never open the database together
- [ ] Going back to the Electron build with the pre-upgrade backup works
- [ ] Starts on Windows 10 without the WebView2 runtime preinstalled (Tauri
      needs it), including offline
- [ ] The packaged-app verifier, the startup measurement and the CI and
      release workflows run against the Rust build
- [ ] README, `docs/` and the in-app legal pages describe the Rust app

## C. Every release

- [ ] Version set in `apps/desktop/package.json`, higher than any earlier build
- [ ] `CHANGELOG.md`: `Unreleased` renamed to `<version> — <date>`, written
      for users, with a new empty `Unreleased` above it
- [ ] CI is green on the release commit: audit, lint, build, typecheck, tests,
      migrations, Docker, desktop packaging
- [ ] Any schema change: SQLite migration added, and upgrade tried on a copy
      of a real data folder
- [ ] Tag `v<version>` pushed; the `Release` workflow is green and left a draft
- [ ] Downloaded the draft's installer; its hash matches `SHA256SUMS.txt`
- [ ] On a clean Windows PC or VM: install, first launch, create an account,
      add a task, back up, restore, uninstall, and the data folder remains
- [ ] Installed over the previous version: data and sign-in still work
- [ ] Packaged verifier passes against the **installed** copy (`MYDAY_EXE`)
- [ ] Portable build starts
- [ ] Release published on GitHub, then the `Pages` workflow run by hand
- [ ] Both download buttons on the public page work in a private window

## D. If a release is bad

1. Mark it as a pre-release on GitHub, or delete it if it can damage data. The
   download page then serves the previous release again.
2. Tell users in a pinned issue what is wrong and whether their data is at
   risk. Each upgrade takes a backup before migrating; point to
   `docs/BACKUP_AND_RESTORE.md`.
3. Fix it and release a higher version. Never replace files under an existing
   tag: the published hashes would no longer match.

---

## Record: 0.1.0 (local build, never published)

### 1. Repository gates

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

### 2. Packaging

- [x] `node apps/desktop/scripts/package-win.mjs` (includes
      `prepare-resources.mjs` staging with compiled `*.spec.js` stripped)
- [x] NSIS installer built: `apps/desktop/dist-installer/My-Day-Setup-x64.exe`
      (436,559,099 bytes)
- [x] Portable built: `apps/desktop/dist-portable/My-Day-Portable-x64.exe`
      (238,301,462 bytes)
- [x] SHA-256 recorded in `docs/FINAL_RELEASE_AUDIT.md`
      (Setup `AE58A295…1213C73`, Portable `0AB7850D…9378C`)

### 3. Packaged-app verification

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

### 4. Data migration

- [x] `node scripts/migrate-postgres-to-sqlite.mjs --target <temp>.db`
      against real local PostgreSQL — all 33 models source==target, exit 0
- [x] field spot-checks (enums as strings, JSON lists, timestamps, users)
- [x] temporary migrated DB deleted after verification

### 5. Installer machine checks (done at handoff)

- [x] Ran `My-Day-Setup-x64.exe` silently (`/S`, exit 0); unsigned →
      SmartScreen “Run anyway” expected for interactive runs
- [x] Desktop + Start Menu shortcuts exist and launch the app
- [x] Data folder present under `%LOCALAPPDATA%\MyDay\Data` (`database\myday.db`)
- [x] Uninstall keeps the data folder intact (marker + DB verified)
- [x] Reinstall after uninstall keeps existing data; over-the-top upgrade
      also exit 0 with DB preserved
- [x] Portable exe launches standalone (no install), same isolated data
      folder behaviour verified

### 6. Repository hygiene before commit

- [x] No `.env`, `secure-config.json`, keys, or `resources-stage/` contents
      staged (all gitignored / untracked)
- [x] Temporary scripts removed (`apps/web/.pw-*.mjs`)
- [x] `docs/FINAL_RELEASE_AUDIT.md` written from actual run results
- [x] Commit desktop work to `main` (artifacts stay gitignored)
