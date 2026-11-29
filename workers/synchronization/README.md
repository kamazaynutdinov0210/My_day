# workers/synchronization — Owned by AI #4 (Workers / Background System)
Not implemented in Phase 1. BullMQ queue + processor for the "synchronization" domain.
Must survive process restart (jobs are persisted in Redis via BullMQ, not in-memory).
The only shipped worker is workers/reminders, which polls the `reminders` table
with `FOR UPDATE SKIP LOCKED`; add Redis to docker-compose.yml in the same change
that introduces this queue (see docs/EVENTS.md).
