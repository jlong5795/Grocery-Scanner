import { afterAll, beforeEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "../../../generated/prisma";
import { SCOPED_HOUSEHOLD } from "~/server/householdDb";

import { makeUser, resetDb, scopedTestDb, testDb } from "~/test/db";

import { addItem } from "./lists";
import { rebuySuggestions, snoozeRebuy } from "./rebuy";

const raw = testDb();
let db: PrismaClient;
afterAll(() => raw.$disconnect());
beforeEach(async () => {
  await resetDb(raw);
  ({ db } = await scopedTestDb(raw));
});

const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000);

/** Record past trips: one completed list per date, each buying the given items. */
async function bought(userId: string, items: { id: string; displayName: string }[], dates: Date[]) {
  for (const d of dates) {
    await db.groceryList.create({
      data: { householdId: SCOPED_HOUSEHOLD,
        status: "COMPLETE",
        completedAt: d,
        items: {
          create: items.map((i) => ({ label: i.displayName, sourceItemId: i.id, addedById: userId, checkedAt: d })),
        },
      },
    });
  }
}

describe("rebuySuggestions", () => {
  it("suggests items coming due, most urgent first, and skips ones already listed", async () => {
    const user = await makeUser(db, "Ana");
    const item = (name: string) =>
      db.pantryItem.create({ data: { householdId: SCOPED_HOUSEHOLD, fingerprint: name, displayName: name, storageType: "REFRIGERATED" } });
    const milk = await item("milk");
    const eggs = await item("eggs");
    const coffee = await item("coffee");
    const butter = await item("butter");
    await bought(user.id, [milk], [day(0), day(7), day(14)]); // due day 21
    await bought(user.id, [eggs], [day(0), day(10), day(20)]); // due day 30
    await bought(user.id, [coffee], [day(0), day(30), day(60)]); // due day 90
    await bought(user.id, [butter], [day(1), day(8), day(15)]); // due 22, but on the list
    await addItem(db, { label: "butter", sourceItemId: butter.id, addedById: user.id });

    const now = day(28);
    const s = await rebuySuggestions(db, now);
    expect(s.map((x) => x.displayName)).toEqual(["milk", "eggs"]);
    expect(s[0]).toMatchObject({ intervalDays: 7, dueInDays: -7 });

    await snoozeRebuy(db, milk.id, now);
    expect((await rebuySuggestions(db, now)).map((x) => x.displayName)).toEqual(["eggs"]);
    expect((await rebuySuggestions(db, day(32))).map((x) => x.displayName)).toEqual(["milk", "eggs"]);
  });
});
