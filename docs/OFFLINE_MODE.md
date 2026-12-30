# Offline Mode

The desktop build is **local-first**: with no network at all, every core
feature works — accounts, tasks, projects, calendar, notes, reminders,
habits, time tracking, analytics and backups — against the local SQLite
database in the data folder. There is no telemetry and no silent sync;
nothing talks to a server except what you explicitly configure.

## What works offline

- Local account registration/sign-in, sessions, CSRF and optional TOTP —
  all verified against the local database. Registration never starts a
  session; in the desktop build there is no mail delivery, so after creating
  the account the app returns to the sign-in form (the account already
  exists locally) instead of telling you to check an inbox.
- All productivity modules and their background processing that runs inside
  the app (reminders worker while the app is open).
- Backup/restore, exports, storage management.
- AI *proposals* (local rule-based detection) and the full confirm flow.

## What needs a network (only if you enable it)

- AI replies/summaries via your configured OpenAI-compatible provider.
- Nothing else. Integrations are disabled in the desktop build
  (`FEATURE_INTEGRATIONS=false` with no OAuth exchange implemented — see
  `docs/DESKTOP_ARCHITECTURE.md`), and email/VAPID/Google settings are
  blanked for the local API child, so no feature silently reaches out.

## Reminders while the app is closed — honest limits

The reminders worker is a child process of the app; there is no Windows
service or scheduled task. Consequences:

- Reminders fire, and in-app notifications are created, **while My Day is
  running**. Each one, habit reminders included, also appears as a Windows
  pop-up, even when the window is minimised. The pop-up stays until it is
  closed, and a click on it opens My Day on the page it belongs to.
- A reminder time that passes while My Day is closed is processed on next
  launch (the worker's recovery path), not at the exact moment. A habit
  reminder that was missed still comes later the same day, never on a later
  day.
- Browser/Web Push notifications are a hosted-deployment feature; the
  desktop build does not enable VAPID push. Its pop-ups come from the app
  itself and need no internet. In-app notifications and the notification
  history remain fully available locally.
