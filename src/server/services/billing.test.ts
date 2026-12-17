import { randomBytes } from "node:crypto";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { SCOPED_HOUSEHOLD } from "~/server/householdDb";
import { makeUser, resetDb, scopedTestDb, testDb } from "~/test/db";

import {
  creditBalance,
  fundScan,
  grantCredits,
  refundScan,
  removeHouseholdKey,
  saveHouseholdKey,
} from "./billing";

const raw = testDb();
afterAll(() => raw.$disconnect());
beforeEach(() => resetDb(raw));

const key = randomBytes(32);
const ok = async () => {};

async function setup() {
  const { db, household } = await scopedTestDb(raw);
  const user = await makeUser(raw, "Ana");
  const scan = await db.scan.create({ data: { householdId: SCOPED_HOUSEHOLD, storageType: "DRY", createdById: user.id } });
  return { household, scan };
}

describe("scan credits", () => {
  it("charges one credit per photo, refuses when short, and refunds once", async () => {
    const { household, scan } = await setup();
    await grantCredits(raw, household.id, 5, "welcome");

    expect(await fundScan(raw, household.id, scan.id, 4, key)).toEqual({ kind: "credits", charged: 4 });
    expect(await creditBalance(raw, household.id)).toBe(1);
    await expect(fundScan(raw, household.id, scan.id, 2, key)).rejects.toThrow(/needs 2 credits.*have 1/);

    expect(await refundScan(raw, household.id, scan.id)).toBe(4);
    expect(await refundScan(raw, household.id, scan.id)).toBe(0);
    expect(await creditBalance(raw, household.id)).toBe(5);
  });

  it("can't overspend when two scans start at once", async () => {
    const { household, scan } = await setup();
    await grantCredits(raw, household.id, 3);
    const results = await Promise.allSettled([
      fundScan(raw, household.id, scan.id, 2, key),
      fundScan(raw, household.id, scan.id, 2, key),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await creditBalance(raw, household.id)).toBe(1);
  });

  it("uses the household's own key, free, and exempt households scan free", async () => {
    const { household, scan } = await setup();
    await expect(saveHouseholdKey(raw, household.id, "not-a-key", key, ok)).rejects.toThrow(/sk-ant-/);
    await expect(
      saveHouseholdKey(raw, household.id, "sk-ant-api03-abcdefghijk", key, async () => {
        throw new Error("Anthropic says no");
      }),
    ).rejects.toThrow(/says no/);
    expect(await saveHouseholdKey(raw, household.id, "sk-ant-api03-abcdefghijk", key, ok)).toEqual({ anthropicKeyHint: "hijk" });

    const stored = await raw.household.findUniqueOrThrow({ where: { id: household.id } });
    expect(stored.anthropicKeyEnc).not.toContain("sk-ant");
    expect(await fundScan(raw, household.id, scan.id, 50, key)).toEqual({ kind: "own-key", apiKey: "sk-ant-api03-abcdefghijk" });
    await expect(fundScan(raw, household.id, scan.id, 1, randomBytes(32))).rejects.toThrow(/can't be read/);

    await removeHouseholdKey(raw, household.id);
    await raw.household.update({ where: { id: household.id }, data: { billingExempt: true } });
    expect(await fundScan(raw, household.id, scan.id, 50, key)).toEqual({ kind: "exempt" });
    expect(await creditBalance(raw, household.id)).toBe(0);
  });
});
