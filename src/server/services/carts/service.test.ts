import { afterAll, beforeEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "../../../../generated/prisma";
import { SCOPED_HOUSEHOLD } from "~/server/householdDb";

import { makeUser, resetDb, scopedTestDb, testDb } from "~/test/db";

import { addItem } from "../lists";
import { cartPreview, cartStats, confirmHandoff, createHandoff, linkProduct } from "./service";

const raw = testDb();
let db: PrismaClient;
afterAll(() => raw.$disconnect());
beforeEach(async () => {
  await resetDb(raw);
  ({ db } = await scopedTestDb(raw));
});

describe("walmart cart", () => {
  it("links items once, builds a cart from linked ones and checks them off on confirm", async () => {
    const user = await makeUser(db, "Ana");
    const pb = await db.pantryItem.create({
      data: { householdId: SCOPED_HOUSEHOLD, fingerprint: "jif creamy peanut butter", displayName: "Jif Creamy", storageType: "DRY", status: "OUT" },
    });
    const { item: pbLine } = await addItem(db, { label: "Jif Creamy", sourceItemId: pb.id, addedById: user.id });
    const { item: bananas } = await addItem(db, { label: "Bananas", quantity: "2", addedById: user.id });
    await addItem(db, { label: "Birthday candles", addedById: user.id });

    await expect(createHandoff(db, "walmart", user.id)).rejects.toThrow(/Link at least one/);
    await expect(
      linkProduct(db, { retailer: "walmart", itemId: bananas.id, product: "https://example.com/x" }),
    ).rejects.toThrow(/product link/);

    await linkProduct(db, { retailer: "walmart", itemId: pbLine.id, product: "https://www.walmart.com/ip/Jif/10315394" });
    await linkProduct(db, { retailer: "walmart", itemId: bananas.id, product: "44390948" });

    const preview = await cartPreview(db, "walmart");
    expect(preview.lines.map((l) => [l.label, l.product?.externalId ?? null, l.quantity])).toEqual([
      ["Jif Creamy", "10315394", 1],
      ["Bananas", "44390948", 2],
      ["Birthday candles", null, 1],
    ]);

    const handoff = await createHandoff(db, "walmart", user.id);
    expect(handoff).toMatchObject({ lineCount: 2, unmatched: 1 });
    expect(handoff.url).toBe("https://affil.walmart.com/cart/addToCart?items=10315394|1,44390948|2");

    expect(await confirmHandoff(db, handoff.id, user.id)).toEqual({ checked: 2 });
    expect((await db.pantryItem.findUniqueOrThrow({ where: { id: pb.id } })).status).toBe("IN_STOCK");
    expect((await cartPreview(db, "walmart")).lines.map((l) => l.label)).toEqual(["Birthday candles"]);
    // Confirming twice does nothing more.
    expect(await confirmHandoff(db, handoff.id, user.id)).toEqual({ checked: 0 });

    // The link is remembered for the next list.
    const { item: again } = await addItem(db, { label: "bananas", addedById: user.id });
    expect((await cartPreview(db, "walmart")).lines.find((l) => l.itemId === again.id)?.product?.externalId).toBe(
      "44390948",
    );
  });

  it("counts weeks in a row of confirmed checkouts", async () => {
    const user = await makeUser(db, "Ana");
    const list = await db.groceryList.create({ data: { householdId: SCOPED_HOUSEHOLD, status: "COMPLETE" } });
    const now = new Date("2026-12-17T12:00:00Z"); // a Thursday
    const at = (iso: string | null) =>
      db.cartHandoff.create({
        data: { householdId: SCOPED_HOUSEHOLD, listId: list.id, retailer: "walmart", url: "u", lineCount: 1, unmatched: 0, createdById: user.id, confirmedAt: iso ? new Date(iso) : null },
      });
    await at("2026-12-01T12:00:00Z"); // week of Nov 30
    await at("2026-12-09T12:00:00Z"); // week of Dec 7
    await at("2026-12-12T12:00:00Z"); // same week
    await at(null);
    // This week has none yet, so the streak counts back from last week; Nov 30 week is there too.
    expect(await cartStats(db, now)).toEqual({ handoffs: 4, confirmed: 3, weeksInARow: 2 });
  });
});
