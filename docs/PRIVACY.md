# Privacy Policy

**Version:** 1.2 — December 27, 2026
**Applies to:** My Day desktop (Windows) and the local-first web build.

The same policy is available in the app (Privacy Policy page, Russian / English
/ Uzbek) and is linked from the sign-in screen and Settings → Legal.

My Day is a local application. By default it does not collect, receive or
store your data on anyone else's servers.

## What is stored, and where

- Tasks, projects, calendar, notes, reminders, habits, time entries, settings,
  AI conversation history and local logs live in the data folder on your
  computer — by default `%LOCALAPPDATA%\MyDay\Data`, changeable in
  Settings → Data and backup.
- The database is a local SQLite file. There is no cloud database.
- Backups and exports are ordinary files you create and keep wherever you
  choose. They exclude passwords, TOTP secrets and API keys by design.
- For each sign-in the app keeps its date and a short name of the browser and
  system, such as "Chrome, Windows", so that you can tell your devices apart in
  Settings → Security. Versions, the phone model and the network address are
  not saved. These records are deleted with your account.
- Logs are local files under `Data/logs/`. They never contain secrets or
  prompt text (see `docs/AI_SECURITY.md`).

## What the app does not do

- No telemetry, advertising, behavioural analytics or crash reporting.
- No hidden sync and no required external account.
- The local API, web server, reminders worker and desktop proxy communicate
  only over `127.0.0.1` on this machine, behind a per-session token.

## Optional AI

AI is off until you configure a provider and key in Settings → Assistant
provider.

- Only the message you send to chat, or the text you explicitly ask to
  summarize/process, is sent to that provider. Tasks, notes and calendar are
  not transferred in bulk.
- The API key is encrypted with Windows DPAPI (`safeStorage`) in the main
  process and is excluded from backups, exports, logs and the installer.
- The provider you choose processes that text under its own terms and
  privacy policy. Without a key, no text leaves the machine for AI purposes.

## Backups and exports

Created on your command and owned by you. Keep them somewhere you trust;
anyone with access to those files can read the data in them (secrets are not
included, but personal productivity data is).

## Deleting data

- Delete your account and its data in Settings (destructive action with
  confirmation).
- To erase everything, delete the data folder (e.g. `%LOCALAPPDATA%\MyDay`).
- Uninstalling the app keeps the data folder until you delete it yourself.

## Support

Questions and bug reports: <https://github.com/kamazaynutdinov0210/My_day/issues> (requires a
GitHub account). Issues there are public: do not post personal data,
passwords, keys or backup files.

## Server deployments

If you run the hosted/server version, the operator of that server — not the
app's author — is the data controller and is responsible for its own privacy
notice.
