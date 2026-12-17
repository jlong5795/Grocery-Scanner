import { describe, expect, it } from "vitest";

import { compareHaul, guessStorage, haulScore } from "./haul";

const item = (id: string, label: string, sourceItemId: string | null = null) => ({ id, label, sourceItemId });
const det = (id: string, fingerprint: string, matchedItemId: string | null = null) => ({
  id,
  name: fingerprint,
  fingerprint,
  matchedItemId,
});

describe("haulScore", () => {
  it("matches a generic label to any product of that kind", () => {
    expect(haulScore(item("1", "peanut butter"), det("a", "jif creamy peanut butter"))).toBeGreaterThan(0);
    expect(haulScore(item("1", "Eggs"), det("a", "great value large white egg"))).toBeGreaterThan(0);
  });

  it("does not confuse variants", () => {
    expect(haulScore(item("1", "creamy peanut butter"), det("a", "jif crunchy peanut butter"))).toBe(0);
    expect(haulScore(item("1", "milk"), det("a", "cheerios"))).toBe(0);
  });

  it("prefers the catalog link over wording", () => {
    expect(haulScore(item("1", "the usual cereal", "cat1"), det("a", "cheerios", "cat1"))).toBe(3);
  });
});

describe("compareHaul", () => {
  it("splits the list into found and missing, and the photo into matches and extras", () => {
    const r = compareHaul(
      [item("1", "milk"), item("2", "Cheerios", "c"), item("3", "bananas")],
      [det("a", "cheerios", "c"), det("b", "horizon organic whole milk"), det("c", "heinz ketchup")],
    );
    expect(r.found.map((f) => [f.item.id, f.detection.id])).toEqual([
      ["2", "a"],
      ["1", "b"],
    ]);
    expect(r.missing.map((i) => i.id)).toEqual(["3"]);
    expect(r.extras.map((d) => d.id)).toEqual(["c"]);
  });

  it("uses each detection once: two milks on the list need two in the photo", () => {
    const r = compareHaul([item("1", "milk"), item("2", "whole milk")], [det("a", "whole milk")]);
    expect(r.found.map((f) => f.item.id)).toEqual(["2"]);
    expect(r.missing.map((i) => i.id)).toEqual(["1"]);
  });
});

describe("guessStorage", () => {
  it("sends cold food to the fridge and shelf food to the pantry", () => {
    expect(guessStorage("dairy", "Horizon Whole Milk")).toBe("REFRIGERATED");
    expect(guessStorage("frozen vegetables", "Birds Eye Peas")).toBe("REFRIGERATED");
    expect(guessStorage("canned goods", "Del Monte Green Beans")).toBe("DRY");
    expect(guessStorage(null, "Jif Creamy Peanut Butter")).toBe("DRY");
    expect(guessStorage("condiments", "Heinz Ketchup")).toBe("DRY");
  });
});
