<p align="center">
  <img src="apps/desktop/build/icon-512.png" width="128" alt="My Day app icon">
</p>

<h1 align="center">My Day</h1>

<p align="center">
  <strong>Your personal productivity OS — private by design, offline by default.</strong>
</p>

<p align="center">
  Plan your day, keep your habits and write down your thoughts in one calm place.<br>
  My Day brings tasks, projects, calendar, notes, habits, reminders, focus time and analytics<br>
  together in one Windows app. It works without internet, and your data stays on your own computer.
</p>

<p align="center">
  <a href="https://github.com/kamazaynutdinov0210/My_day/actions/workflows/ci.yml"><img src="https://github.com/kamazaynutdinov0210/My_day/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011%20x64-0078D6?style=flat-square" alt="Windows 10/11 64-bit">
  <img src="https://img.shields.io/badge/Electron-45.7-47848F?style=flat-square" alt="Electron 45.7">
  <img src="https://img.shields.io/badge/offline%20first-yes-2ea44f?style=flat-square" alt="Offline first">
  <img src="https://img.shields.io/badge/release-not%20published%20yet-lightgrey?style=flat-square" alt="Not published yet">
</p>

<p align="center">
  <img src="docs/images/my-day-light.png" width="900" alt="The My Day page in the light Cream theme: the day as an arc, a focus timer, today's tasks, schedule and habits">
</p>

<p align="center">
  <img src="docs/images/my-day-dark.png" width="900" alt="The same page in the dark Midnight theme, black with yellow">
</p>

<p align="center"><em>Your whole day on one page, in warm cream or in black and yellow. Example data.</em></p>

## 🎬 Product demo

<p align="center">
  <a href="https://youtu.be/pg1Q7zS707A"><img src="video-production/thumbnails/my-day-film.png" width="720" alt="Watch the My Day film: your whole day, one page"></a>
</p>

<p align="center"><strong>2 min 4 s, Full HD, English.</strong> Subtitles: <a href="video-production/subtitles/my-day-film.srt">SRT</a>, <a href="video-production/subtitles/my-day-film.vtt">VTT</a>. <a href="video-production/README.md">How it was made</a>.</p>

- **Shown:** the day page, focus time, planning with one sentence, calendar, habits, projects, notes, analytics, reminders, the light theme, three languages, and how the app works inside.
- **Made up or shortened:** the data is made up, the screens were recorded in a browser, waiting times were cut, and in the focus scene the clock was moved forward 25 minutes.
- **Not shown:** the Windows installer, Windows pop-ups, backups and phones. The public download is not out yet.

---

## ✨ Why My Day?

My Day is built around a simple idea: **productivity software should serve you, not watch you.**

| | |
|---|---|
| 🔒 **Private by default** | Everything lives in a local SQLite database on your PC. No cloud account, no telemetry, no ads. |
| ✈️ **Works fully offline** | Registration, tasks, calendar, notes, habits, reminders, backups and exports all work without internet. |
| 🎯 **One calm workspace** | Dashboard, tasks, projects, planner, calendar, notes, reminders, habits, notifications and analytics — together, without tab chaos. |
| 🧠 **AI only when you choose** | Bring your own provider key if you want AI help. Keys are encrypted with Windows DPAPI, never backed up, and AI actions need your confirmation first. |
| 💾 **Backups you control** | Manual and scheduled local backups with integrity checks, pre-restore snapshots, and full export/import for moving to another PC. |
| 🌍 **Three languages** | Interface in Русский, English and O‘zbekcha — with light and dark themes. |

---

## 📦 Versions

| Version | State |
|---|---|
| **Windows installer** (`.exe`) | Can be built. Not published yet |
| **Windows portable** (`.exe`, no installation) | Can be built. Not published yet |
| **Web version** | Runs on your own server, see [below](#-running-the-server-web-version) |
| **Phone** | No Android or iPhone app. The web version has its own layout for phones |
| **Mac and Linux** | None |

**Rust:** the app runs on TypeScript (Electron, NestJS and Next.js). A move to one small Rust program is in progress in [`rust/`](rust/MAP.md). The app does not use that code yet.

---

## ⬇️ Download

Get the latest Windows build from the **free download page** or the **GitHub Releases** page:

- Download page (GitHub Pages): <https://kamazaynutdinov0210.github.io/My_day/>
- Releases page: <https://github.com/kamazaynutdinov0210/My_day/releases/latest>

> [!NOTE]
> **Nothing is published yet.** Both links start working with the first public release.

Two artifacts are published for each release:

- `My-Day-Setup-x64.exe` — NSIS installer (recommended).
- `My-Day-Portable-x64.exe` — portable build, no install.

The app is **unsigned**, so Windows SmartScreen shows *"Windows protected your PC"* on first launch — click **More info → Run anyway**. See [Installation](#-installation-windows) for details.

---

## 🚀 Installation (Windows)

> [!NOTE]
> The recommended way is the **setup installer**. It installs per-user, needs **no administrator rights**, and creates Desktop + Start Menu shortcuts. No Node.js, Docker, PostgreSQL, terminal or developer tools are required — everything is bundled inside the app.

### System requirements

| Requirement | Details |
|---|---|
| Operating system | Windows 10 (1809+) or Windows 11, **64-bit** |
| Administrator rights | Not required (per-user install) |
| Disk space | About **650 MB** for the installed app, plus space for your data, attachments and backups — keep at least **1 GB** free |
| Internet | Not required. Only needed if *you* enable the optional online AI provider |

### Option A — Installer (recommended)

1. Get **`My-Day-Setup-x64.exe`** for this release (see [Release files & SHA-256](#-release-files--sha-256) below).

2. *(Optional but recommended)* verify the download in PowerShell:

   ```powershell
   Get-FileHash .\My-Day-Setup-x64.exe -Algorithm SHA256
   ```

   Compare it with the hash in `SHA256SUMS.txt`.

3. Double-click the installer and follow the wizard. You can change the install folder if you wish; shortcuts for **My Day** are created on the Desktop and in the Start Menu.

4. Launch **My Day** from the shortcut. On first start the app creates its data folder automatically (see [Your data](#-your-data--privacy)) and opens the sign-in screen. First launch can take a minute or two while Windows scans the bundled runtime — later launches are normal.

> [!IMPORTANT]
> **Windows SmartScreen warning is expected.** This release is not code-signed, so Windows may show *“Windows protected your PC.”* Click **More info → Run anyway**. This is normal for an unsigned local build — see [Troubleshooting](#-troubleshooting).

### Option B — Portable build

Prefer no installation? Use **`My-Day-Portable-x64.exe`** instead:

- Run it from any folder — nothing is installed.
- On launch it unpacks itself to a temporary folder, so the **first start is slower** (a few minutes on a busy/antivirus-protected machine). Please wait for the window instead of launching it repeatedly.
- It uses the **same data folder** as the installed app by default, so your account and data are shared between the two forms.
- Fully close the app before running it again from a different PC/folder.

> The installer is the recommended form: it is faster to start, integrates with Windows search/shortcuts, and updates cleanly over the previous version.

### First run: create your local account

1. Open **My Day** and choose **Register / Создать аккаунт**.
2. Enter your name, email and password, confirm the password, and accept the [Privacy Policy](docs/PRIVACY.md) / [Terms of Use](docs/TERMS.md) (also available inside the app at `/privacy` and `/terms`).
3. In the desktop app **no confirmation email is sent** — your account exists only on this computer. The app tells you this honestly and switches back to the sign-in form.
4. Sign in with the same email and password. Done — start planning your day. 🎉

> [!WARNING]
> There is no mail server in the local app, so **password recovery by email is not available**. Store your password in a password manager. Anyone with access to your unlocked PC and data folder can access the local database — keep your Windows account protected.

---

## 💾 Your data & privacy

Your data is **never** stored in the install folder. By default it lives here:

```text
%LOCALAPPDATA%\MyDay\Data
```

Inside you will find the SQLite database, backups, attachments, exports, analytics data, AI history and logs. Handy shortcuts:

- **Open data folder:** Settings → Data and backup → *Open folder*
- **Move data:** Settings → Data and backup → *Where your data is kept* → *Change* — My Day copies and verifies everything before switching; the old folder is left untouched.
- **Backups:** Settings → Data and backup → *Back up now*. Enable daily/weekly automatic backups and keep the default retention (14) if you like. Before every restore, My Day automatically snapshots the current state — a mistaken restore can be undone.
- **Move to another PC:** *Full copy with files* creates a full copy; *Import a backup* restores it on the new machine. Backups **exclude passwords and AI keys** for safety — enter them again after moving.

Privacy highlights:

- Local-first storage on your own disk; no telemetry or tracking.
- The app listens **only on your computer** (`127.0.0.1`, random local ports) behind a per-session token. It is not reachable from your network.
- Camera, microphone, location, notifications and other OS permissions are denied to web content by design.
- Optional AI sends data only to the provider **you** configure, only for requests you make. Without a key, local rule-based assistance still works offline.
- Full details: [Privacy Policy](docs/PRIVACY.md) · [Terms of Use](docs/TERMS.md) · [Offline mode](docs/OFFLINE_MODE.md) · [Data directory](docs/DATA_DIRECTORY.md)

---

## 🔄 Updating

There is no auto-updater in this release — updating is manual and safe:

1. *(Recommended)* In My Day open Settings → Data and backup → **Back up now**.
2. Run the new **`My-Day-Setup-x64.exe`** over the existing installation.
3. Start My Day. Your account, tasks and settings are preserved; database migrations run automatically, after a pre-upgrade backup when one is due.

## 🗑️ Uninstalling

Use **Windows Settings → Apps → My Day → Uninstall** (or the *Uninstall My Day* shortcut in the Start Menu).

> [!NOTE]
> Uninstalling removes the app and its shortcuts, but **keeps your data folder on purpose**, so reinstalling never loses your history. To erase everything completely, also delete this folder yourself:
>
> ```text
> %LOCALAPPDATA%\MyDay
> ```

---

## 🧾 Release files & SHA-256

Each GitHub Release carries the installer, the portable build and `SHA256SUMS.txt`. Local builds (`node apps/desktop/scripts/package-win.mjs`) are `.gitignore`d. Sizes and hashes of the unpublished v0.1.0 build are in [`docs/FINAL_RELEASE_AUDIT.md`](docs/FINAL_RELEASE_AUDIT.md).

Verify any copy you receive:

```powershell
Get-FileHash .\My-Day-Setup-x64.exe -Algorithm SHA256
Get-FileHash .\My-Day-Portable-x64.exe -Algorithm SHA256
```

Full release evidence (gates, installer checks, migration test): [`docs/FINAL_RELEASE_AUDIT.md`](docs/FINAL_RELEASE_AUDIT.md) · [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md)

---

## 🧩 What you get inside

- **My Day dashboard** — today at a glance: events, active/overdue tasks, unread notifications, schedule timeline and a daily briefing.
- **Tasks & projects** — priorities, deadlines, statuses, tags, search and a page for every project with its progress.
- **Planner & calendar** — plan your week and day; recurring events supported.
- **Focus** — a timer for quiet work, linked to a task if you like.
- **Notes & reminders** — notes save themselves while you type; get reminded on time with a Windows pop-up (while the app is open; missed times are processed on next launch).
- **Habits** — monthly matrix tracker with schedules, streaks and a reminder on every planned day.
- **Time tracking & analytics** — see where your time actually goes.
- **Notifications inbox** — everything in one place.
- **AI assistant (optional)** — summaries and proposals for tasks/events/reminders. Nothing is written without your confirmation. Configure in Settings → Assistant provider. Without a key it says so, and local proposals still work.
- **Settings** — profile, theme (light/dark), language (RU/EN/UZ), sessions, data & backups, security, legal links.

Integrations are **disabled in the desktop build** for privacy: the Integrations page stays visible but every provider honestly shows *Disabled* — nothing can be connected and nothing pretends to be connected.

📖 New here? Read the friendly [User Guide](docs/USER_GUIDE.md) (non-technical, Russian) and the [Windows installation notes](docs/WINDOWS_INSTALLATION.md).

---

## 🛠️ Troubleshooting

<details>
<summary><strong>“Windows protected your PC” (SmartScreen)</strong></summary>

The installer is unsigned in this release. Click **More info → Run anyway**. Optionally verify the SHA-256 hash above first. This warning is expected and documented, not hidden.

</details>

<details>
<summary><strong>First launch is slow / nothing happens for a while</strong></summary>

Windows Defender often scans each bundled file on first run (the portable build also unpacks ~650 MB). Wait a few minutes without clicking repeatedly. Later launches are fast. If the app truly won't start, check the logs folder: `%LOCALAPPDATA%\MyDay\Data\logs\`.

</details>

<details>
<summary><strong>I forgot my password</strong></summary>

The local app has no mail server, so there is no email reset. Options: sign in with another local account on the same PC, or restore a backup made **before** the password change. Tip: use a password manager from day one.

</details>

<details>
<summary><strong>AI key says “Not added” / connection test fails</strong></summary>

That is the honest result when no provider key is configured. Open Settings → Assistant provider, choose a provider/model, add your key and test the *Connection*. The key is encrypted with Windows DPAPI and excluded from backups. Everything else keeps working offline.

</details>

<details>
<summary><strong>Reminder didn't fire</strong></summary>

Reminders fire **while My Day is running** — there is intentionally no Windows background service. Keep the app open (minimized is fine). Reminders whose time passed while the app was closed are processed on the next launch.

The reminder is at the bell, but no pop-up came? Check **Windows Settings → System → Notifications**.

</details>

<details>
<summary><strong>Something else?</strong></summary>

See [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md). If you report a bug, include the relevant lines from the logs folder above — never share your `secure-config.json` or database file publicly.

</details>

---

## 👩‍💻 Building the desktop app (developers)

Prerequisites: **Windows**, **Node.js ≥ 22.12**, **pnpm 9.15.9**.

```powershell
pnpm install --frozen-lockfile
pnpm --filter @my-day/desktop package:win
```

Equivalently: `node apps/desktop/scripts/package-win.mjs`

This compiles the Electron shell, stages the API/web/worker bundles with the SQLite Prisma client (`prisma/desktop/schema.prisma`, flat/hoisted `node_modules`), builds with electron-builder, and restores the PostgreSQL Prisma client afterwards. Output:

- `apps/desktop/dist-installer/My-Day-Setup-x64.exe`
- `apps/desktop/dist-portable/My-Day-Portable-x64.exe`

Useful flags: `--no-portable` (NSIS only), `--no-prepare` (reuse an existing `resources-stage/`). Packaging compression can take a while — grab a coffee ☕

Verify a packaged build end-to-end (launches the real app and clicks through registration, tasks, backup/restore, legal pages and AI states):

```powershell
node apps/desktop/scripts/verify-packaged-e2e.mjs
# against an installed copy instead:
$env:MYDAY_EXE = "$env:LOCALAPPDATA\Programs\My Day\My Day.exe"
node apps/desktop/scripts/verify-packaged-e2e.mjs
```

Measure startup time (reports only, unless you pass a limit):

```powershell
node apps/desktop/scripts/measure-startup.mjs --runs 5 --max-ms 3000
```

More: [`docs/TESTING.md`](docs/TESTING.md) · [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md)

### Cutting a release

Follow [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md). In short:

1. Set the version in `apps/desktop/package.json` and rename `Unreleased` in `CHANGELOG.md` to `<version> — <date>`.
2. Commit, push to `main`, wait for CI, then push a matching tag, e.g. `v0.2.0`.
3. The `Release` workflow stops if the tag, version and changelog disagree. It audits the dependencies, builds both files, runs the packaged-app verifier and creates a **draft** release. Users cannot see a draft.
4. Test the draft's installer on a clean machine, then press **Publish** on GitHub.
5. Run the `Pages` workflow by hand to update the download page. It never runs on its own, so the page cannot go live before its downloads exist.

No server, database, or paid hosting is provisioned — the app runs locally on each user's machine.

Out of scope for this free distribution setup (recorded as skipped):

- **Code signing** — requires a paid certificate; the SmartScreen warning stays until then.
- **Auto-update** — not set up; users re-download new versions manually.
- **Web/API/database hosting** — the app is desktop-only and runs locally; no server is provisioned.

---

## 🌐 Running the server (web) version

The same product also runs as a classic web app with PostgreSQL — useful for development or self-hosting. Windows desktop users do **not** need any of this.

Prerequisites: Node.js ≥ 22.12, pnpm 9, and a PostgreSQL database (local via Docker, or any cloud Postgres).

```bash
pnpm install
pnpm db:up        # Option A: start PostgreSQL 16 on localhost:5432 (Docker)
pnpm db:setup     # create .env, generate CSRF_SECRET, apply migrations
pnpm dev          # API + web + workers with hot reload
```

Without Docker, create a free Postgres (Neon/Supabase/Railway…), put its connection string in `DATABASE_URL` in `.env`, then run `pnpm db:setup && pnpm dev`. Full-stack Docker alternative: `pnpm docker:up` / `pnpm docker:down` (database volume is kept). Optional Caddy HTTPS profile: `docker compose --profile https up -d` with `DOMAIN` set. See [`docs/deployment/`](docs/deployment/).

- Web: http://localhost:3000
- API: http://localhost:3001
- Swagger: http://localhost:3001/api/docs

Quality gates:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

> `pnpm test:e2e` runs the browser tests (Playwright). The packaged desktop verifier above checks the real Windows app.

---

## 🏗️ Repository structure

```text
apps/
  web/        Next.js frontend (also the in-app Privacy/Terms pages)
  api/        NestJS backend (PostgreSQL server schema / SQLite desktop schema)
  desktop/    Electron shell + Windows packaging, backups, secure config
packages/
  types/      Shared TypeScript types & enums
  api-client/ Typed REST client
  ui/         Shared UI components
workers/
  reminders/  Reminder delivery (ships in the desktop app)
  notifications/ analytics/ synchronization/   Server-side workers
rust/         Move to Rust, in progress; not used by the app yet
prisma/
  schema.prisma            PostgreSQL schema (server/hosted)
  desktop/schema.prisma    SQLite schema (desktop build) + migrations
docs/         User guide, installation, architecture, backup, privacy, testing…
```

Tech: Electron 45.7 + electron-builder (NSIS) · Next.js 15 / React 19 / Tailwind · NestJS 11 · Prisma · SQLite (desktop) / PostgreSQL (server) · Turborepo + pnpm workspaces.

Desktop architecture in one paragraph: the Electron shell spawns the bundled Node runtime with the local API, web server and reminders worker on loopback-only ephemeral ports, behind a per-session token reverse proxy. The renderer can only talk to that proxy origin, OS permissions are denied to web content, and AI keys never leave the Electron main process. Details: [`docs/DESKTOP_ARCHITECTURE.md`](docs/DESKTOP_ARCHITECTURE.md) · [`docs/LOCAL_DATABASE.md`](docs/LOCAL_DATABASE.md) · [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md)

---

## ⚠️ Known limitations (honest list)

- **Unsigned binaries** — SmartScreen “Run anyway” on first run (see above).
- **Reminders only while the app is open** — no Windows service; missed times are caught up on next launch.
- **No auto-update** — reinstall over the previous version; data is preserved and a pre-migration backup is taken.
- **First launch can be slow** while antivirus scans the bundled runtime.
- **AI needs your own provider key + network** for provider answers; local proposals work offline, and failures are reported honestly.
- **Integrations disabled in desktop mode** — providers show *Disabled*; nothing fakes a connection.
- **Dev-only audit findings** — 6 moderate advisories remain in build tooling (`glob`, `minimatch`). Production dependencies have none (checked December 23, 2026).

---

## 📚 Documentation map

| Topic | Doc |
|---|---|
| Start here (non-technical) | [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) |
| Windows installation | [`docs/WINDOWS_INSTALLATION.md`](docs/WINDOWS_INSTALLATION.md) |
| Backup & restore | [`docs/BACKUP_AND_RESTORE.md`](docs/BACKUP_AND_RESTORE.md) |
| Data folder layout | [`docs/DATA_DIRECTORY.md`](docs/DATA_DIRECTORY.md) |
| Offline mode | [`docs/OFFLINE_MODE.md`](docs/OFFLINE_MODE.md) |
| Privacy & Terms | [`docs/PRIVACY.md`](docs/PRIVACY.md) · [`docs/TERMS.md`](docs/TERMS.md) |
| AI configuration & security | [`docs/AI_CONFIGURATION.md`](docs/AI_CONFIGURATION.md) · [`docs/AI_SECURITY.md`](docs/AI_SECURITY.md) |
| Architecture & local DB | [`docs/DESKTOP_ARCHITECTURE.md`](docs/DESKTOP_ARCHITECTURE.md) · [`docs/LOCAL_DATABASE.md`](docs/LOCAL_DATABASE.md) |
| Testing & release evidence | [`docs/TESTING.md`](docs/TESTING.md) · [`docs/FINAL_RELEASE_AUDIT.md`](docs/FINAL_RELEASE_AUDIT.md) |
| Troubleshooting | [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md) |
| Server deployment | [`docs/deployment/`](docs/deployment/) |

## License

Free to use, not open source: all rights reserved. See [`LICENSE`](LICENSE).

## Support

[GitHub Issues](https://github.com/kamazaynutdinov0210/My_day/issues). They are public: do not post personal data, passwords, keys or backup files.
