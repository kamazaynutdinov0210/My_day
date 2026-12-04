-- DropForeignKey
ALTER TABLE "encryption_histories" DROP CONSTRAINT IF EXISTS "encryption_histories_userId_fkey";

-- DropTable
DROP TABLE IF EXISTS "encryption_histories";

-- DropEnum
DROP TYPE IF EXISTS "EncryptionCategory";

-- DropEnum
DROP TYPE IF EXISTS "EncryptionOperationType";

-- DropEnum
DROP TYPE IF EXISTS "EncryptionStatus";
