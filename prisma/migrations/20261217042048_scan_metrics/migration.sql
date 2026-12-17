-- CreateEnum
CREATE TYPE "MissOutcome" AS ENUM ('GONE', 'STILL_HAVE', 'SNOOZED', 'IGNORED');

-- AlterTable
ALTER TABLE "Detection" ADD COLUMN     "originalName" TEXT;

-- AlterTable
ALTER TABLE "PantryItem" ADD COLUMN     "flaggedByScanId" TEXT;

-- AlterTable
ALTER TABLE "Scan" ADD COLUMN     "costMicros" INTEGER,
ADD COLUMN     "inputTokens" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "outputTokens" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "visionCalls" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "MissReview" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "scanId" TEXT,
    "outcome" "MissOutcome" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MissReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MissReview_scanId_idx" ON "MissReview"("scanId");

-- AddForeignKey
ALTER TABLE "PantryItem" ADD CONSTRAINT "PantryItem_flaggedByScanId_fkey" FOREIGN KEY ("flaggedByScanId") REFERENCES "Scan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissReview" ADD CONSTRAINT "MissReview_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PantryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissReview" ADD CONSTRAINT "MissReview_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "Scan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
