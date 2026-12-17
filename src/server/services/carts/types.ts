/**
 * Cart adapter (phase 2). Each store that can take a pre-filled cart gets one,
 * so a store changing its terms or link format touches one file.
 */

export interface ProductRef {
  externalId: string;
  url: string;
}

export interface CartLine {
  externalId: string;
  quantity: number;
}

export interface CartAdapter {
  /** Stored on StoreProduct.retailer and CartHandoff.retailer. */
  retailer: string;
  label: string;
  /** Turn what the shopper pasted (a product link or id) into a product reference. */
  parseProductRef(input: string): ProductRef | null;
  /** A store search for this item, to find the product to link. */
  searchUrl(query: string): string;
  /** A link that opens the store with these items in the shopper's cart. */
  buildCartUrl(lines: readonly CartLine[]): string;
}
