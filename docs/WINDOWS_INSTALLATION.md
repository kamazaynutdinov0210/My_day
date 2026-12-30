# Installing My Day on Windows

## For end users

1. Download **`My-Day-Setup-x64.exe`** (64-bit Windows 10/11).
2. Double-click it and follow the wizard:
   - installs per-user (no administrator rights needed),
   - creates a **My Day** shortcut on the Desktop and in the Start Menu,
   - optionally changes the install folder.
3. Launch **My Day** from the desktop shortcut or Start Menu. On first run
   the app creates its data folder automatically (see below) and opens the
   normal sign-in / create-account screen. Everything works offline; no
   account on any external service is needed.
4. To remove the app later, use **Settings → Apps → My Day → Uninstall**
   (or the Start Menu uninstaller). **Your data is kept** on uninstall and
   on upgrade: it lives outside the install folder, and the uninstaller is
   configured with `deleteAppDataOnUninstall: false`. To erase your data
   completely, delete the data folder yourself (below).

A portable build, `My-Day-Portable-x64.exe`, may also be produced by the
build script; it runs without installation from any folder. The installer
above is the recommended form.

## Where your data lives

```text
%LOCALAPPDATA%\MyDay\Data\
```

Full layout: `docs/DATA_DIRECTORY.md`. You can move it any time from
**Settings → Data and backup → Where your data is kept → Change**; the app
copies and verifies everything before switching.

## System requirements

- Windows 10 (1809+) or Windows 11, 64-bit.
- No Node.js, pnpm, Docker, PostgreSQL or developer tools required — the
  installer bundles the Electron runtime and a private Node.js used to run
  the local API/web/worker processes.
- Internet is only needed if *you* configure the optional AI features with
  an online provider (Settings → Assistant provider).

## Updating

There is no update server in this release. To update:

1. (Recommended) open My Day → Settings → Data and backup → **Back up now**.
2. Run the new `My-Day-Setup-x64.exe` over the existing installation.
   User data and settings are preserved; schema migrations run automatically
   at next launch, after a pre-upgrade automatic backup when one is due.

## Building the installer (developers)

Prerequisites: Node ≥ 22.12, pnpm 9.15.9, Windows.

```powershell
pnpm install
pnpm --filter @my-day/desktop package:win
```

This compiles the Electron shell, stages the server bundles
(`scripts/prepare-resources.mjs`), then runs electron-builder to produce:

- `apps/desktop/dist-installer/My-Day-Setup-x64.exe`
- `apps/desktop/dist-portable/My-Day-Portable-x64.exe` (unless `--no-portable`)

Useful flags: `--no-prepare` reuses an existing `resources-stage/`;
`--no-portable` skips the portable build. See `docs/RELEASE_CHECKLIST.md`.
