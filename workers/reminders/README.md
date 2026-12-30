# workers/reminders — Owned by AI #4 (Workers / Background System)
Implemented: a PostgreSQL-backed poller, no Redis/BullMQ.
Every 30s it claims up to 100 due `Reminder` rows with `FOR UPDATE SKIP LOCKED`,
writes the in-app notification, sends email when `channel = EMAIL`, and moves
each row `SCHEDULED → PROCESSING → SENT` (back to `SCHEDULED` on failure).
Must survive process restart: pending work is the `reminders` table itself, not
an in-memory timer. See `docs/EVENTS.md` §1.
