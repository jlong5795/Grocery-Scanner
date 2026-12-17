import type { CartAdapter } from "./types";

/**
 * Walmart.com. Product pages look like https://www.walmart.com/ip/<slug>/<item id>.
 *
 * NOT YET VERIFIED: the add-to-cart link format below is the one in common use
 * (affil.walmart.com/cart/addToCart?items=<id>|<qty>,...), but it isn't in any
 * Walmart documentation we could read, and it may need an affiliate account
 * (Impact) to work or to earn a commission. Test it with a real item before
 * relying on it; the cart page also lists each product link as a fallback.
 */
const CART_BASE = "https://affil.walmart.com/cart/addToCart";

const ITEM_ID = /^\d{5,12}$/;

export const walmartAdapter: CartAdapter = {
  retailer: "walmart",
  label: "Walmart",

  parseProductRef(input) {
    const raw = input.trim();
    if (ITEM_ID.test(raw)) return { externalId: raw, url: `https://www.walmart.com/ip/${raw}` };
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    if (!/(^|\.)walmart\.com$/.test(url.hostname)) return null;
    const parts = url.pathname.split("/").filter(Boolean);
    const ip = parts.indexOf("ip");
    if (ip === -1) return null;
    const id = parts.slice(ip + 1).reverse().find((p) => ITEM_ID.test(p));
    if (!id) return null;
    return { externalId: id, url: `https://www.walmart.com/ip/${id}` };
  },

  searchUrl(query) {
    return `https://www.walmart.com/search?q=${encodeURIComponent(query)}`;
  },

  buildCartUrl(lines) {
    // Merge repeats so one product isn't listed twice.
    const qty = new Map<string, number>();
    for (const l of lines) qty.set(l.externalId, (qty.get(l.externalId) ?? 0) + l.quantity);
    const items = [...qty].map(([id, q]) => `${id}|${q}`).join(",");
    // "|" and "," are left readable on purpose: that is the format the link expects.
    return `${CART_BASE}?items=${items}`;
  },
};
