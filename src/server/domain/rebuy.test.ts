import { describe, expect, it } from "vitest";

import { type RebuyCandidate, rebuyPattern, shouldSuggest } from "./rebuy";

const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000);

describe("rebuyPattern", () => {
  it("needs three separate trips", () => {
    expect(rebuyPattern([day(0), day(7)], day(10))).toBeNull();
    // Two checks on the same day are one trip.
    expect(rebuyPattern([day(0), day(0.2), day(7)], day(10))).toBeNull();
  });

  it("uses the median gap so one odd trip doesn't skew it", () => {
    const p = rebuyPattern([day(0), day(7), day(14), day(16), day(23)], day(25))!;
    expect(p.intervalDays).toBe(7);
    expect(p.lastBoughtAt).toEqual(day(23));
    expect(p.dueAt).toEqual(day(30));
    expect(p.dueInDays).toBe(5);
  });
});

describe("shouldSuggest", () => {
  const weekly: RebuyCandidate = {
    id: "milk",
    ignored: false,
    status: "IN_STOCK",
    rebuySnoozedUntil: null,
    onOpenList: false,
    purchaseDates: [day(0), day(7), day(14)],
  };

  it("suggests within the lead time and after", () => {
    expect(shouldSuggest(weekly, day(18))).toBeNull(); // due in 3 days, lead is 2
    expect(shouldSuggest(weekly, day(19))?.dueInDays).toBe(2);
    expect(shouldSuggest(weekly, day(30))?.dueInDays).toBe(-9);
  });

  it("scales the lead time with the interval", () => {
    const monthly = { ...weekly, purchaseDates: [day(0), day(30), day(60)] };
    expect(shouldSuggest(monthly, day(83))).toBeNull(); // due in 7, lead is 6
    expect(shouldSuggest(monthly, day(84))).not.toBeNull();
  });

  it("stays quiet for ignored, listed, snoozed or already-missing items", () => {
    const now = day(25);
    expect(shouldSuggest({ ...weekly, ignored: true }, now)).toBeNull();
    expect(shouldSuggest({ ...weekly, onOpenList: true }, now)).toBeNull();
    expect(shouldSuggest({ ...weekly, status: "OUT" }, now)).toBeNull();
    expect(shouldSuggest({ ...weekly, rebuySnoozedUntil: day(26) }, now)).toBeNull();
    expect(shouldSuggest({ ...weekly, rebuySnoozedUntil: day(24) }, now)).not.toBeNull();
  });
});
