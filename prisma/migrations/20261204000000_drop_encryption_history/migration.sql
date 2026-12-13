-- DropForeignKey
-- Guarded: 20261128223813_add_reminder_processing_status (feat/habits lineage,
-- merged into main after this migration was authored) already drops the table
-- on a fresh database, and DROP CONSTRAINT IF EXISTS still errors (42P01)
-- when the table itself is gone. Skip the FK drop in that case; the
-- DROP TABLE IF EXISTS below is then a no-op.
DO $$
BEGIN
  ALTER TABLE "encryption_histories" DROP CONSTRAINT IF EXISTS "encryption_histories_userId_fkey";
EXCEPTION
  WHEN undefined_table THEN NULL;
END $$;

-- DropTable
DROP TABLE IF EXISTS "encryption_histories";

-- DropEnum
DROP TYPE IF EXISTS "EncryptionCategory";

-- DropEnum
DROP TYPE IF EXISTS "EncryptionOperationType";

-- DropEnum
DROP TYPE IF EXISTS "EncryptionStatus";
