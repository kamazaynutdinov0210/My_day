/*
  Warnings:

  - You are about to drop the `encryption_histories` table. If the table is not empty, all the data it contains will be lost.

*/
-- AlterEnum
ALTER TYPE "ReminderStatus" ADD VALUE 'PROCESSING';

-- DropForeignKey
ALTER TABLE "encryption_histories" DROP CONSTRAINT "encryption_histories_userId_fkey";

-- DropTable
DROP TABLE "encryption_histories";

-- DropEnum
DROP TYPE "EncryptionCategory";

-- DropEnum
DROP TYPE "EncryptionOperationType";

-- DropEnum
DROP TYPE "EncryptionStatus";
