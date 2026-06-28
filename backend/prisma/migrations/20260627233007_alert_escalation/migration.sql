-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AlertStatus" ADD VALUE 'ESCALATED';
ALTER TYPE "AlertStatus" ADD VALUE 'RESOLVED';

-- AlterTable
ALTER TABLE "Alert" ADD COLUMN     "escalatedTo" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "resolvedBy" TEXT;
