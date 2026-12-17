-- Separate households (phase 3).
--
-- Existing data belonged to the one household the app served, so it moves into
-- a household created here, and every existing user becomes a member of it.
-- Only created when there is something to move.

CREATE TYPE "HouseholdRole" AS ENUM ('OWNER', 'MEMBER');

CREATE TABLE "Household" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "inviteCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Household_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Household_inviteCode_key" ON "Household"("inviteCode");

CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "HouseholdRole" NOT NULL DEFAULT 'MEMBER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Membership_userId_key" ON "Membership"("userId");
CREATE INDEX "Membership_householdId_idx" ON "Membership"("householdId");
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Household" ("id", "name", "inviteCode")
SELECT 'household_legacy', 'Our household', upper(substr(md5(random()::text), 1, 10))
WHERE EXISTS (SELECT 1 FROM "User") OR EXISTS (SELECT 1 FROM "PantryItem")
   OR EXISTS (SELECT 1 FROM "Scan") OR EXISTS (SELECT 1 FROM "GroceryList") OR EXISTS (SELECT 1 FROM "Store");

-- The earliest user owns it; everyone else is a member.
INSERT INTO "Membership" ("id", "householdId", "userId", "role")
SELECT 'membership_' || u."id", 'household_legacy', u."id",
       CASE WHEN u."id" = (SELECT "id" FROM "User" ORDER BY "id" LIMIT 1) THEN 'OWNER'::"HouseholdRole" ELSE 'MEMBER'::"HouseholdRole" END
FROM "User" u;

-- householdId on every top-level table, backfilled, then required.
ALTER TABLE "Scan" ADD COLUMN "householdId" TEXT;
ALTER TABLE "PantryItem" ADD COLUMN "householdId" TEXT;
ALTER TABLE "GroceryList" ADD COLUMN "householdId" TEXT;
ALTER TABLE "Store" ADD COLUMN "householdId" TEXT;
ALTER TABLE "StoreProduct" ADD COLUMN "householdId" TEXT;
ALTER TABLE "CartHandoff" ADD COLUMN "householdId" TEXT;
UPDATE "Scan" SET "householdId" = 'household_legacy';
UPDATE "PantryItem" SET "householdId" = 'household_legacy';
UPDATE "GroceryList" SET "householdId" = 'household_legacy';
UPDATE "Store" SET "householdId" = 'household_legacy';
UPDATE "StoreProduct" SET "householdId" = 'household_legacy';
UPDATE "CartHandoff" SET "householdId" = 'household_legacy';
ALTER TABLE "Scan" ALTER COLUMN "householdId" SET NOT NULL;
ALTER TABLE "PantryItem" ALTER COLUMN "householdId" SET NOT NULL;
ALTER TABLE "GroceryList" ALTER COLUMN "householdId" SET NOT NULL;
ALTER TABLE "Store" ALTER COLUMN "householdId" SET NOT NULL;
ALTER TABLE "StoreProduct" ALTER COLUMN "householdId" SET NOT NULL;
ALTER TABLE "CartHandoff" ALTER COLUMN "householdId" SET NOT NULL;

ALTER TABLE "Scan" ADD CONSTRAINT "Scan_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PantryItem" ADD CONSTRAINT "PantryItem_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroceryList" ADD CONSTRAINT "GroceryList_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Store" ADD CONSTRAINT "Store_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StoreProduct" ADD CONSTRAINT "StoreProduct_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CartHandoff" ADD CONSTRAINT "CartHandoff_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Uniqueness and indexes are now per household.
DROP INDEX "PantryItem_fingerprint_key";
CREATE UNIQUE INDEX "PantryItem_householdId_fingerprint_key" ON "PantryItem"("householdId", "fingerprint");
DROP INDEX "StoreProduct_retailer_fingerprint_key";
CREATE UNIQUE INDEX "StoreProduct_householdId_retailer_fingerprint_key" ON "StoreProduct"("householdId", "retailer", "fingerprint");
DROP INDEX "GroceryList_status_idx";
CREATE INDEX "GroceryList_householdId_status_idx" ON "GroceryList"("householdId", "status");
DROP INDEX "PantryItem_storageType_status_idx";
CREATE INDEX "PantryItem_householdId_storageType_status_idx" ON "PantryItem"("householdId", "storageType", "status");
DROP INDEX "Scan_storageType_createdAt_idx";
CREATE INDEX "Scan_householdId_storageType_createdAt_idx" ON "Scan"("householdId", "storageType", "createdAt");

-- At most one open shopping list per household (was: one in total).
DROP INDEX "GroceryList_single_open";
CREATE UNIQUE INDEX "GroceryList_single_open" ON "GroceryList" ("householdId") WHERE "status" IN ('OPEN', 'SHOPPING');
