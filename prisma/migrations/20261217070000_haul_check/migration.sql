-- CreateEnum
CREATE TYPE "ScanKind" AS ENUM ('PANTRY', 'HAUL');

-- AlterTable
ALTER TABLE "Scan" ADD COLUMN     "kind" "ScanKind" NOT NULL DEFAULT 'PANTRY',
ADD COLUMN     "listId" TEXT;

-- AddForeignKey
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_listId_fkey" FOREIGN KEY ("listId") REFERENCES "GroceryList"("id") ON DELETE SET NULL ON UPDATE CASCADE;

