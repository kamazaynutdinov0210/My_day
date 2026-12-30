# Backup and Restore

## What a backup contains

A backup is a dated folder under `Data/backups/{manual,automatic}/`:

```text
myday-<kind>-<timestamp>/
  manifest.json                 format "myday-backup" v1, sizes, SHA-256 of DB
  database/
    myday.db                    SQLite database (copied while API is stopped)
    myday.db-wal / -shm         present only if SQLite left sidecars
    database-metadata.json
  settings/
    ai-config.json              non-secret AI provider settings ONLY
  attachments/
  analytics/
```

**Never included:** DPAPI secrets (`settings/secure-config.json` — CSRF
secret, TOTP key, AI API key), cache, logs, or anything from the install
directory. The manifest records only whether an AI key *was configured* on
the source machine (`hasApiKey`), never the key itself. After a restore you
may need to sign in again and re-enter the AI key / TOTP setup.

## Creating backups

- **Manual:** Settings → Data and backup → *Back up now* (or *Full copy with
  files*, which additionally copies the result to `Data/exports/full-backups/`).
- **Automatic:** on startup, if enabled and the interval (daily/weekly,
  configurable in Settings) has elapsed since the last backup, an automatic
  backup is taken *before* migrations run. Retention (default 14) prunes
  older automatic backups.
- **Before upgrades:** if the build ships a newer database schema than the one
  recorded for the data folder, the app takes an automatic
  `reason: pre-migration` snapshot before running migrations — even when the
  daily backup is not due.
- **Safety nets:** automatic pre-restore backups before every restore, so a
  bad restore can itself be undone.

The API/worker are stopped during the copy and restarted afterwards, so the
SQLite file is always copied consistently.

## Restoring

Settings → Data and backup lists backups (date, size, app version). Restore
flow: choose a backup → review its date/size in the confirmation → confirm →
My Day snapshots the current state (`reason: pre-restore`) → replaces the
database (stale WAL sidecars are removed first, backup sidecars restored) →
verifies the SQLite header → restarts services. A newer live database is
never silently overwritten without that pre-restore snapshot.

**Importing a backup from another machine/folder:** *Import a backup* opens a
folder picker, summarizes the candidate (`manifest.json`, database validity,
size), then runs the same guarded restore. Folders without a valid
`database/myday.db` are rejected.

## Integrity

`manifest.json` stores `databaseSha256` and `databaseSizeBytes` of the copied
database. Settings → Data and backup → *Database check* checks service health (or the SQLite
file header when services are stopped) and records `lastIntegrityCheckAt`
in `database-metadata.json`.
