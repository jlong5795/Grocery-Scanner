import type { CartAdapter } from "./types";
import { walmartAdapter } from "./walmart";

export type { CartAdapter, CartLine, ProductRef } from "./types";

const ADAPTERS: Record<string, CartAdapter> = { walmart: walmartAdapter };

export function getCartAdapter(retailer: string): CartAdapter | null {
  return ADAPTERS[retailer] ?? null;
}

export const CART_RETAILERS = Object.keys(ADAPTERS) as [string, ...string[]];

/**
 * How many to put in the cart for a list item's free-text quantity. "2",
 * "2 boxes" and "x3" give a count; "1 lb" or "a dozen" give 1, since a weight
 * or pack size isn't a count of products. Capped so a typo can't order 200.
 */
export function cartQuantity(quantity: string | null | undefined): number {
  const m = /^\s*x?\s*(\d{1,3})(?:\s*(?:x|boxes?|bags?|cans?|jars?|bottles?|packs?|cartons?|ct|count)?\s*)?$/i.exec(
    quantity ?? "",
  );
  if (!m) return 1;
  return Math.min(12, Math.max(1, Number(m[1])));
}
