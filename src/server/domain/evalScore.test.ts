import { describe, expect, it } from "vitest";

import { scoreHaul, scorePhoto, totals } from "./evalScore";

describe("scorePhoto", () => {
  it("matches fuzzily and counts each label once", () => {
    const s = scorePhoto(
      ["jif creamy peanut butter", "peanut butter jif creamy", "cheerios"],
      ["Jif Creamy Peanut Butter", "Heinz Ketchup"],
    );
    expect(s.hits).toBe(1);
    expect(s.missed).toEqual(["Heinz Ketchup"]);
    expect(s.extra).toEqual(["peanut butter jif creamy", "cheerios"]);
  });

  it("totals precision and recall", () => {
    const t = totals([scorePhoto(["a b c"], ["a b c", "x y z"]), scorePhoto([], [])]);
    expect(t).toMatchObject({ precision: 1, recall: 0.5 });
    expect(totals([]).precision).toBeNull();
  });
});

describe("scoreHaul", () => {
  it("counts lines put back on the list by mistake, and lines matched by mistake", () => {
    const s = scoreHaul({ milk: "Horizon Whole Milk", bananas: null, eggs: "Great Value Eggs" }, new Set(["milk", "bananas"]));
    expect(s).toEqual({ lines: 3, correct: 1, falseMissing: ["eggs"], falseFound: ["bananas"] });
  });
});
