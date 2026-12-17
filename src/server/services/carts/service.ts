import { TRPCError } from "@trpc/server";
import { SCOPED_HOUSEHOLD } from "~/server/householdDb";

import type { PrismaClient } from "../../../../generated/prisma";
import { bestMatch, normalizeFingerprint } from "~/server/domain/fingerprint";

import { getOpenList, setChecked } from "../lists";
import { cartQuantity, getCartAdapter } from "./index";

function adapterOrThrow(retailer: string) {
  const adapter = getCartAdapter(retailer);
  if (!adapter) throw new TRPCError({ code: "BAD_REQUEST", message: `No cart support for "${retailer}".` });
  return adapter;
}

/**
 * The open list as a store cart: each unchecked item with the store product
 * it's linked to, or null when the shopper still has to pick one.
 */
export async function cartPreview(db: PrismaClient, retailer: string) {
  const adapter = adapterOrThrow(retailer);
  const list = await getOpenList(db);
  if (!list) return { listId: null, lines: [] };
  const [items, products] = await Promise.all([
    db.groceryListItem.findMany({
      where: { listId: list.id, checkedAt: null },
      orderBy: { position: "asc" },
      include: { sourceItem: { select: { fingerprint: true } } },
    }),
    db.storeProduct.findMany({ where: { retailer } }),
  ]);

  const lines = items.map((item) => {
    const fingerprint = item.sourceItem?.fingerprint ?? normalizeFingerprint(item.label);
    const product =
      products.find((p) => p.fingerprint === fingerprint) ??
      bestMatch(fingerprint, products, (p) => p.fingerprint)?.item ??
      null;
    return {
      itemId: item.id,
      label: item.label,
      quantity: cartQuantity(item.quantity),
      quantityText: item.quantity,
      fingerprint,
      product: product && { id: product.id, externalId: product.externalId, title: product.title, url: product.url },
      searchUrl: adapter.searchUrl(item.label),
    };
  });
  return { listId: list.id, lines };
}

/** Link a list item to a store product from a pasted product link or id. Remembered for next time. */
export async function linkProduct(
  db: PrismaClient,
  input: { retailer: string; itemId: string; product: string; title?: string },
) {
  const adapter = adapterOrThrow(input.retailer);
  const ref = adapter.parseProductRef(input.product);
  if (!ref) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `That doesn't look like a ${adapter.label} product link. Open the product on ${adapter.label} and copy its address.`,
    });
  }
  const item = await db.groceryListItem.findUniqueOrThrow({
    where: { id: input.itemId },
    include: { sourceItem: { select: { fingerprint: true } } },
  });
  const fingerprint = item.sourceItem?.fingerprint ?? normalizeFingerprint(item.label);
  const data = { externalId: ref.externalId, url: ref.url, title: input.title?.trim() || item.label };
  // findFirst + update/create rather than upsert: the unique key includes
  // householdId, which the household-scoped client fills in.
  const existing = await db.storeProduct.findFirst({ where: { retailer: input.retailer, fingerprint } });
  return existing
    ? db.storeProduct.update({ where: { id: existing.id }, data })
    : db.storeProduct.create({ data: { householdId: SCOPED_HOUSEHOLD, retailer: input.retailer, fingerprint, ...data } });
}

export function unlinkProduct(db: PrismaClient, productId: string) {
  return db.storeProduct.delete({ where: { id: productId } });
}

/** Build the cart link for every linked item and log the hand-off. */
export async function createHandoff(db: PrismaClient, retailer: string, userId: string) {
  const adapter = adapterOrThrow(retailer);
  const { listId, lines } = await cartPreview(db, retailer);
  const linked = lines.filter((l) => l.product);
  if (!listId || linked.length === 0) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `Link at least one item to a ${adapter.label} product first.` });
  }
  const url = adapter.buildCartUrl(linked.map((l) => ({ externalId: l.product!.externalId, quantity: l.quantity })));
  return db.cartHandoff.create({
    data: {
      householdId: SCOPED_HOUSEHOLD,
      listId,
      retailer,
      url,
      lineCount: linked.length,
      unmatched: lines.length - linked.length,
      itemIds: linked.map((l) => l.itemId),
      createdById: userId,
    },
  });
}

/**
 * The shopper says they placed the order. Items that went into the cart are
 * checked off, which puts catalog items back in stock and records the
 * purchase for rebuy suggestions.
 */
export async function confirmHandoff(db: PrismaClient, handoffId: string, userId: string) {
  const handoff = await db.cartHandoff.findUniqueOrThrow({ where: { id: handoffId } });
  if (handoff.confirmedAt) return { checked: 0 };
  const open = await db.groceryListItem.findMany({
    where: { id: { in: handoff.itemIds }, checkedAt: null },
    select: { id: true },
  });
  for (const item of open) await setChecked(db, item.id, userId, true);
  await db.cartHandoff.update({ where: { id: handoffId }, data: { confirmedAt: new Date() } });
  return { checked: open.length };
}

/** ISO-ish week key (Monday start, UTC) for counting weeks in a row. */
function weekKey(d: Date) {
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday.getTime();
}

/** Phase 2 measure: checkouts from the app's cart, and how many weeks running. */
export async function cartStats(db: PrismaClient, now = new Date()) {
  const handoffs = await db.cartHandoff.findMany({ select: { createdAt: true, confirmedAt: true } });
  const weeks = new Set(handoffs.filter((h) => h.confirmedAt).map((h) => weekKey(h.confirmedAt!)));
  const WEEK = 7 * 86_400_000;
  let streak = 0;
  // A streak can still be alive if this week's order hasn't happened yet.
  let w = weeks.has(weekKey(now)) ? weekKey(now) : weekKey(now) - WEEK;
  while (weeks.has(w)) {
    streak++;
    w -= WEEK;
  }
  return {
    handoffs: handoffs.length,
    confirmed: handoffs.filter((h) => h.confirmedAt).length,
    weeksInARow: streak,
  };
}
