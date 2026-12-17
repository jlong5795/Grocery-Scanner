import { describe, expect, it } from "vitest";

import { cartQuantity } from "./index";
import { walmartAdapter as w } from "./walmart";

describe("walmart.parseProductRef", () => {
  it("reads item ids from product links and bare ids", () => {
    expect(w.parseProductRef("https://www.walmart.com/ip/Jif-Creamy-Peanut-Butter-40-oz/10315394?athbdg=L1600")).toEqual({
      externalId: "10315394",
      url: "https://www.walmart.com/ip/10315394",
    });
    expect(w.parseProductRef("https://walmart.com/ip/10315394")?.externalId).toBe("10315394");
    expect(w.parseProductRef(" 10315394 ")?.externalId).toBe("10315394");
  });

  it("refuses other sites and non-product pages", () => {
    expect(w.parseProductRef("https://www.walmart.com/search?q=jif")).toBeNull();
    expect(w.parseProductRef("https://evil.example/ip/x/10315394")).toBeNull();
    expect(w.parseProductRef("https://notwalmart.com/ip/x/10315394")).toBeNull();
    expect(w.parseProductRef("peanut butter")).toBeNull();
  });
});

describe("walmart.buildCartUrl", () => {
  it("lists id|qty pairs and merges repeats", () => {
    expect(
      w.buildCartUrl([
        { externalId: "111", quantity: 1 },
        { externalId: "222", quantity: 2 },
        { externalId: "111", quantity: 1 },
      ]),
    ).toBe("https://affil.walmart.com/cart/addToCart?items=111|2,222|2");
  });
});

describe("cartQuantity", () => {
  it("counts products, not weights", () => {
    expect(cartQuantity("2")).toBe(2);
    expect(cartQuantity("3 cans")).toBe(3);
    expect(cartQuantity("x4")).toBe(4);
    expect(cartQuantity("1 lb")).toBe(1);
    expect(cartQuantity("2 lbs")).toBe(1);
    expect(cartQuantity("a dozen")).toBe(1);
    expect(cartQuantity(null)).toBe(1);
    expect(cartQuantity("200")).toBe(12);
  });
});
