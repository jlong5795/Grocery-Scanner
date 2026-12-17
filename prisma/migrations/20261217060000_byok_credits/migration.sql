-- CreateEnum
CREATE TYPE "CreditReason" AS ENUM ('GRANT', 'PURCHASE', 'SCAN', 'REFUND');

-- AlterTable
ALTER TABLE "Household" ADD COLUMN     "anthropicKeyEnc" TEXT,
ADD COLUMN     "anthropicKeyHint" TEXT,
ADD COLUMN     "billingExempt" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ScanPhoto" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CreditEntry" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" "CreditReason" NOT NULL,
    "scanId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreditEntry_householdId_createdAt_idx" ON "CreditEntry"("householdId", "createdAt");

-- AddForeignKey
ALTER TABLE "CreditEntry" ADD CONSTRAINT "CreditEntry_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The household that existed before households keeps scanning without credits.
UPDATE "Household" SET "billingExempt" = true WHERE "id" = 'household_legacy';
