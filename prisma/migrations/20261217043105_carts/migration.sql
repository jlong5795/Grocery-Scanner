-- CreateTable
CREATE TABLE "StoreProduct" (
    "id" TEXT NOT NULL,
    "retailer" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "title" TEXT,
    "url" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CartHandoff" (
    "id" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "retailer" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "lineCount" INTEGER NOT NULL,
    "unmatched" INTEGER NOT NULL,
    "itemIds" TEXT[],
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "CartHandoff_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StoreProduct_retailer_fingerprint_key" ON "StoreProduct"("retailer", "fingerprint");

-- CreateIndex
CREATE INDEX "CartHandoff_createdAt_idx" ON "CartHandoff"("createdAt");

-- AddForeignKey
ALTER TABLE "CartHandoff" ADD CONSTRAINT "CartHandoff_listId_fkey" FOREIGN KEY ("listId") REFERENCES "GroceryList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartHandoff" ADD CONSTRAINT "CartHandoff_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
