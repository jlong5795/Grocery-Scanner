import { afterAll, beforeEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "../../../generated/prisma";
import { SCOPED_HOUSEHOLD } from "~/server/householdDb";
import { makeUser, resetDb, scopedTestDb, testDb } from "~/test/db";

import { finalizeHaul, haulSuggestion, startHaul } from "./haul";
import { addItem, finishTrip, setChecked } from "./lists";
import { finalizeScan } from "./scans";

const raw = testDb();
let db: PrismaClient;
let userId: string;
afterAll(() => raw.$disconnect());
beforeEach(async () => {
  await resetDb(raw);
  ({ db } = await scopedTestDb(raw));
  userId = (await makeUser(raw, "Shopper")).id;
});

const box = { xMin: 0, yMin: 0, xMax: 100, yMax: 100 };

async function catalogItem(fingerprint: string, storageType: "DRY" | "REFRIGERATED" = "DRY") {
  return db.pantryItem.create({
    data: { householdId: SCOPED_HOUSEHOLD, fingerprint, displayName: fingerprint, storageType },
  });
}

/** A haul scan in review with these detections, as processing would leave it. */
async function haulInReview(detections: { fingerprint: string; category?: string; matchedItemId?: string }[]) {
  const scan = await startHaul(db, userId);
  const photo = await db.scanPhoto.create({ data: { scanId: scan.id, url: "p/1.jpg", width: 10, height: 10 } });
  await db.detection.createMany({
    data: detections.map((d) => ({
      scanId: scan.id,
      photoId: photo.id,
      fingerprint: d.fingerprint,
      name: d.fingerprint,
      category: d.category ?? null,
      confidence: 0.95,
      boundingBox: box,
      matchedItemId: d.matchedItemId ?? null,
      status: "CONFIRMED" as const,
    })),
  });
  await db.scan.update({ where: { id: scan.id }, data: { status: "REVIEW" } });
  return scan;
}

describe("finalizeHaul", () => {
  it("checks off what came home, keeps what didn't, and adds the extras", async () => {
    const cheerios = await catalogItem("cheerios");
    const jif = await catalogItem("jif peanut butter");
    const add = (label: string, sourceItemId?: string) => addItem(db, { label, sourceItemId, addedById: userId });
    const milk = (await add("milk")).item;
    const cereal = (await add("Cheerios", cheerios.id)).item;
    const bananas = (await add("bananas")).item;
    const eggs = (await add("eggs")).item;
    await setChecked(db, milk.id, userId, true);
    await setChecked(db, eggs.id, userId, true);
    const handoff = await db.cartHandoff.create({
      data: {
        householdId: SCOPED_HOUSEHOLD,
        listId: milk.listId,
        retailer: "walmart",
        url: "https://example.com",
        lineCount: 2,
        unmatched: 0,
        createdById: userId,
      },
    });

    const scan = await haulInReview([
      { fingerprint: "cheerios", matchedItemId: cheerios.id },
      { fingerprint: "horizon organic whole milk", category: "dairy" },
      { fingerprint: "heinz ketchup", category: "condiments" },
    ]);
    expect(scan.listId).toBe(milk.listId);

    const result = await finalizeHaul(db, scan.id, userId, [{ listItemId: bananas.id, got: true }]);
    expect(result).toEqual({ found: 2, stillNeeded: 1, extras: 1, created: 2 });

    const items = new Map((await db.groceryListItem.findMany()).map((i) => [i.id, i]));
    expect(items.get(cereal.id)!.checkedAt).not.toBeNull();
    expect(items.get(bananas.id)!.checkedAt).not.toBeNull();
    expect(items.get(eggs.id)!.checkedAt).toBeNull(); // not in the photo: back on the list

    const newMilk = await db.pantryItem.findFirstOrThrow({ where: { fingerprint: "horizon organic whole milk" } });
    expect(newMilk.storageType).toBe("REFRIGERATED");
    expect(items.get(milk.id)!.sourceItemId).toBe(newMilk.id);
    const ketchup = await db.pantryItem.findFirstOrThrow({ where: { fingerprint: "heinz ketchup" } });
    expect(ketchup.storageType).toBe("DRY");

    // A haul only shows what was bought: nothing else is flagged missing.
    expect((await db.pantryItem.findUniqueOrThrow({ where: { id: jif.id } })).status).toBe("IN_STOCK");
    expect((await db.cartHandoff.findUniqueOrThrow({ where: { id: handoff.id } })).confirmedAt).not.toBeNull();
    expect((await db.scan.findUniqueOrThrow({ where: { id: scan.id } })).status).toBe("FINALIZED");
  });

  it("puts items missing from a finished trip on the next list", async () => {
    const yogurt = await catalogItem("chobani yogurt", "REFRIGERATED");
    const { item } = await addItem(db, { label: "yogurt", sourceItemId: yogurt.id, addedById: userId });
    await setChecked(db, item.id, userId, true);
    await finishTrip(db, item.listId, []);

    const scan = await haulInReview([]);
    expect(scan.listId).toBe(item.listId);
    const result = await finalizeHaul(db, scan.id, userId, []);
    expect(result.stillNeeded).toBe(1);

    const open = await db.groceryList.findFirstOrThrow({ where: { status: "OPEN" }, include: { items: true } });
    expect(open.items.map((i) => i.label)).toEqual(["yogurt"]);
    expect((await db.pantryItem.findUniqueOrThrow({ where: { id: yogurt.id } })).status).toBe("OUT");
  });

  it("is not saved by the pantry-scan path", async () => {
    const scan = await haulInReview([]);
    await expect(finalizeScan(db, scan.id)).rejects.toThrow(/haul/);
  });
});

describe("haulSuggestion", () => {
  it("offers a check once a trip is done, until one is saved", async () => {
    expect(await haulSuggestion(db)).toBeNull();
    const { item } = await addItem(db, { label: "bread", addedById: userId });
    expect(await haulSuggestion(db)).toBeNull(); // nothing bought yet

    await setChecked(db, item.id, userId, true);
    expect(await haulSuggestion(db)).toEqual({ listId: item.listId, finished: false });

    const scan = await haulInReview([{ fingerprint: "bread" }]);
    await finalizeHaul(db, scan.id, userId, []);
    expect(await haulSuggestion(db)).toBeNull();
  });
});

describe("a second haul on the same list", () => {
  it("leaves items confirmed by the first haul alone", async () => {
    const bread = (await addItem(db, { label: "bread", addedById: userId })).item;
    const first = await haulInReview([{ fingerprint: "wonder bread" }]);
    await finalizeHaul(db, first.id, userId, []);
    expect((await db.groceryListItem.findUniqueOrThrow({ where: { id: bread.id } })).checkedAt).not.toBeNull();

    // The rest of the order arrives later; bread isn't in this photo.
    const jam = (await addItem(db, { label: "jam", addedById: userId })).item;
    const second = await haulInReview([{ fingerprint: "smuckers strawberry jam" }]);
    const result = await finalizeHaul(db, second.id, userId, []);
    expect(result).toMatchObject({ found: 1, stillNeeded: 0 });
    expect((await db.groceryListItem.findUniqueOrThrow({ where: { id: bread.id } })).checkedAt).not.toBeNull();
    expect((await db.groceryListItem.findUniqueOrThrow({ where: { id: jam.id } })).checkedAt).not.toBeNull();
  });
});
