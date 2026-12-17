import { describe, expect, it } from "vitest";

import { scorePhoto, totals } from "./evalScore";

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
