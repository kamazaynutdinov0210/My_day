-- Drop the legacy BullMQ job reference. Reminders are claimed straight from
-- this table by the reminders worker (FOR UPDATE SKIP LOCKED), so the column
-- has been unused since the queue implementation was removed.
ALTER TABLE "reminders" DROP COLUMN "jobId";
