# My Day Data Directory

All desktop user data lives in one folder. Default location:

```text
%LOCALAPPDATA%\MyDay\Data
```

User data is **never** stored in the installation directory, in a temp
folder, or primarily in `localStorage`. A pointer file
(`%LOCALAPPDATA%\MyDay\data-location.json`) remembers a user-chosen
non-default location.

```text
Data/
  database/
    myday.db                  SQLite database (the app's source of truth)
    database-metadata.json    app/schema versions, last backup, last integrity check
    migrations/               reserved for local migration artifacts
  backups/
    automatic/                daily/weekly automatic backups (+ retention pruning)
    manual/                   manual + pre-restore + export backups
  exports/
    tasks/  projects/  calendar/  notes/  analytics/  full-backups/
  analytics/
    daily/ weekly/ monthly/ productivity/ habits/ time-tracking/ reports/
  attachments/
    notes/ tasks/ projects/
  ai/
    conversation-history/  generated-reports/
  logs/
    application/  errors/
  cache/                      disposable; cleared by Settings → Data and backup → Temporary files
  settings/
    ai-config.json            non-secret AI settings (provider/model/…)
    backup-config.json        automatic-backup interval/retention
    secure-config.json        DPAPI-encrypted secrets (CSRF/TOTP/AI key)
```

## Managing it from the app

**Settings → Data and backup** (desktop build only) shows the data folder,
per-area sizes (database, attachments, backups, analytics, exports, cache),
total usage, free disk space, last backup, last integrity check, app version
and database schema version, with actions:

- **Open folder** / **Open the analytics folder** (under *Storage* → *Details*) —
  opens the folder in Explorer.
- *Where your data is kept* → **Change** — pick a new folder; My Day copies everything
  (except cache), verifies the copied SQLite file (header + SHA-256 match),
  and only then switches. On any failure it rolls back to the previous
  folder, which was never modified.
- **Back up now**, **Full copy with files**, **Import a backup**, **Restore** —
  see `docs/BACKUP_AND_RESTORE.md`.
- **Database check** — health/integrity check; records the check time.
- *Temporary files* → **Clear** — empties only `cache/`; tasks, notes and backups are
  never touched.

Destructive operations ask for confirmation first, and a restore always
takes a safety backup of the current state before replacing anything.
