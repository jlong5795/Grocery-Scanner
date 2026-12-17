import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { SCOPED_HOUSEHOLD } from "~/server/householdDb";
import { addItem, getOpenList } from "~/server/services/lists";
import { createHousehold, joinHousehold, regenerateInviteCode, removeMember, resolveHousehold } from "~/server/services/households";
import { makeUser, resetDb, scopedTestDb, testDb } from "~/test/db";

const raw = testDb();
afterAll(() => raw.$disconnect());
beforeEach(() => resetDb(raw));

describe("household-scoped client", () => {
  it("keeps each household's data to itself", async () => {
    const { db: a, household: ha } = await scopedTestDb(raw, "A");
    const { db: b } = await scopedTestDb(raw, "B");
    const ana = await makeUser(raw, "Ana");
    const ben = await makeUser(raw, "Ben");

    const milk = await a.pantryItem.create({
      data: { householdId: SCOPED_HOUSEHOLD, fingerprint: "milk", displayName: "Milk", storageType: "REFRIGERATED" },
    });
    expect(milk.householdId).toBe(ha.id);
    // The same product can exist in both households.
    await b.pantryItem.create({
      data: { householdId: SCOPED_HOUSEHOLD, fingerprint: "milk", displayName: "Milk", storageType: "REFRIGERATED" },
    });

    const { item } = await addItem(a, { label: "Milk", sourceItemId: milk.id, addedById: ana.id });
    await addItem(b, { label: "Eggs", addedById: ben.id });

    // Reads only see their own rows, by list, by id and through children.
    expect((await a.pantryItem.findMany()).map((p) => p.id)).toEqual([milk.id]);
    expect(await b.pantryItem.findUnique({ where: { id: milk.id } })).toBeNull();
    expect(await b.groceryListItem.findUnique({ where: { id: item.id } })).toBeNull();
    expect((await getOpenList(a))!.id).not.toBe((await getOpenList(b))!.id);

    // Writes by id from the other household fail instead of touching the row.
    await expect(b.pantryItem.update({ where: { id: milk.id }, data: { displayName: "Hacked" } })).rejects.toThrow();
    await expect(b.groceryListItem.delete({ where: { id: item.id } })).rejects.toThrow();
    expect((await b.pantryItem.updateMany({ where: { id: milk.id }, data: { ignored: true } })).count).toBe(0);
    expect((await raw.pantryItem.findUniqueOrThrow({ where: { id: milk.id } })).displayName).toBe("Milk");
  });

  it("refuses creates through an unscoped client", async () => {
    await expect(
      raw.store.create({ data: { householdId: SCOPED_HOUSEHOLD, name: "X", adapterKey: "mock" } }),
    ).rejects.toThrow();
  });
});

describe("households", () => {
  it("creates, invites, joins and removes", async () => {
    const ana = await makeUser(raw, "Ana");
    const ben = await makeUser(raw, "Ben");
    const h = await createHousehold(raw, ana.id, "  The Longs ");
    expect(h.name).toBe("The Longs");
    expect(h.inviteCode).toMatch(/^[2-9A-HJKMNP-Z]{10}$/);

    await expect(joinHousehold(raw, ben.id, "nope-nope")).rejects.toThrow(/doesn't match/);
    // Codes are forgiving about case and dashes.
    const spaced = `${h.inviteCode.slice(0, 5).toLowerCase()}-${h.inviteCode.slice(5)}`;
    await joinHousehold(raw, ben.id, spaced);
    expect(await resolveHousehold(raw, ben, [])).toBe(h.id);
    await expect(createHousehold(raw, ben.id, "Another")).rejects.toThrow(/already/);

    await expect(regenerateInviteCode(raw, h.id, ben.id)).rejects.toThrow(/owner/);
    const again = await regenerateInviteCode(raw, h.id, ana.id);
    expect(again.inviteCode).not.toBe(h.inviteCode);

    await expect(removeMember(raw, h.id, ben.id, ana.id)).rejects.toThrow(/owner/);
    await removeMember(raw, h.id, ana.id, ben.id);
    expect(await resolveHousehold(raw, ben, [])).toBeNull();
  });

  it("puts allowlisted emails in the oldest household, creating one if needed", async () => {
    const ana = await makeUser(raw, "Ana");
    const ben = await makeUser(raw, "Ben");
    const eve = await makeUser(raw, "Eve");
    const allow = ["ana@example.com", "ben@example.com"];
    const first = await resolveHousehold(raw, ana, allow);
    expect(first).not.toBeNull();
    expect(await raw.membership.findUnique({ where: { userId: ana.id } })).toMatchObject({ role: "OWNER" });
    expect(await resolveHousehold(raw, ben, allow)).toBe(first);
    expect(await resolveHousehold(raw, eve, allow)).toBeNull();
  });
});
