import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { SCOPED_HOUSEHOLD } from "~/server/householdDb";
import { makeUser, resetDb, scopedTestDb, testDb } from "~/test/db";

import { deleteHousehold, deleteScanPhotos } from "./privacy";

const raw = testDb();
afterAll(() => raw.$disconnect());
beforeEach(() => resetDb(raw));

async function householdWithPhotos(name: string) {
  const { db, household } = await scopedTestDb(raw, name);
  const user = await makeUser(raw, name);
  await raw.membership.create({ data: { userId: user.id, householdId: household.id, role: "OWNER" } });
  const old = new Date("2026-01-01");
  const scan = await db.scan.create({
    data: {
      householdId: SCOPED_HOUSEHOLD,
      storageType: "DRY",
      createdById: user.id,
      photos: {
        create: [
          { url: `scans/${name}/old.jpg`, width: 1, height: 1, createdAt: old },
          { url: `scans/${name}/new.jpg`, width: 1, height: 1 },
        ],
      },
    },
  });
  await db.pantryItem.create({
    data: {
      householdId: SCOPED_HOUSEHOLD,
      fingerprint: "rice",
      displayName: "Rice",
      storageType: "DRY",
      representativePhotoUrl: `scans/${name}/old.jpg`,
    },
  });
  return { db, household, user, scan };
}

describe("photo deletion", () => {
  it("deletes old photos, keeps scan history, clears catalog thumbnails, and leaves other households alone", async () => {
    const a = await householdWithPhotos("a");
    await householdWithPhotos("b");
    const deleted: string[] = [];
    const del = async (k: string) => void deleted.push(k);

    expect(await deleteScanPhotos(a.db, del, { olderThan: new Date("2026-06-01") })).toBe(1);
    expect(deleted).toEqual(["scans/a/old.jpg"]);
    expect((await a.db.pantryItem.findFirstOrThrow()).representativePhotoUrl).toBeNull();
    expect(await a.db.scanPhoto.count({ where: { deletedAt: { not: null } } })).toBe(1);

    expect(await deleteScanPhotos(a.db, del)).toBe(1);
    expect(await deleteScanPhotos(a.db, del)).toBe(0);
    expect(deleted).toEqual(["scans/a/old.jpg", "scans/a/new.jpg"]);
    expect(await raw.scanPhoto.count({ where: { deletedAt: null } })).toBe(2); // household b's
  });

  it("lets only the owner delete a household, and removes its files", async () => {
    const a = await householdWithPhotos("a");
    const stranger = await makeUser(raw, "Zed");
    const deleted: string[] = [];
    const del = async (k: string) => void deleted.push(k);
    await expect(deleteHousehold(raw, a.household.id, stranger.id, del)).rejects.toThrow(/owner/);
    expect(await deleteHousehold(raw, a.household.id, a.user.id, del)).toEqual({ photos: 2 });
    expect(deleted.sort()).toEqual(["scans/a/new.jpg", "scans/a/old.jpg"]);
    expect(await raw.scan.count()).toBe(0);
    expect(await raw.pantryItem.count()).toBe(0);
    expect(await raw.user.count()).toBe(2); // people keep their accounts
  });
});
