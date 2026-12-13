-- V2-15: trigram GIN indexes for global search (ILIKE '%term%' in
-- SearchService cannot use btree indexes).
--
-- Apply manually after `prisma migrate deploy` (idempotent):
--   psql "$DATABASE_URL" -f prisma/manual/search-trgm-indexes.sql
--
-- Why not a Prisma migration? Prisma 5.22 cannot model gin_trgm_ops
-- opclasses (@@index type: Gin rejects text fields), so declaring them
-- would make `prisma migrate diff` permanently dirty. Keeping them here
-- preserves the clean-diff gate; the indexes are additive-only and safe
-- to drop at any time (correctness never depends on them).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "tasks_title_trgm_idx" ON "tasks" USING gin ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "tasks_description_trgm_idx" ON "tasks" USING gin ("description" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "projects_name_trgm_idx" ON "projects" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "projects_description_trgm_idx" ON "projects" USING gin ("description" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "calendar_events_title_trgm_idx" ON "calendar_events" USING gin ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "calendar_events_description_trgm_idx" ON "calendar_events" USING gin ("description" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "calendar_events_location_trgm_idx" ON "calendar_events" USING gin ("location" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "notes_title_trgm_idx" ON "notes" USING gin ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "notes_content_trgm_idx" ON "notes" USING gin ("content" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "messages_body_trgm_idx" ON "messages" USING gin ("body" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "email_messages_subject_trgm_idx" ON "email_messages" USING gin ("subject" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "email_messages_bodyPreview_trgm_idx" ON "email_messages" USING gin ("bodyPreview" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "email_messages_from_trgm_idx" ON "email_messages" USING gin ("from" gin_trgm_ops);
