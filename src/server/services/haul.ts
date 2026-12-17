import { TRPCError } from "@trpc/server";

import type { Prisma, PrismaClient } from "../../../generated/prisma";
import { compareHaul, guessStorage } from "~/server/domain/haul";
import { SCOPED_HOUSEHOLD } from "~/server/householdDb";

import { addItem, getOpenList, setChecked } from "./lists";
import { applyConfirmedDetections, scanForFinalize } from "./scans";

/**
 * Haul check (after a shop): photograph what came home, compare it with the
 * list, check off what's there, put what's missing back on the list, and add
 * anything unexpected to the catalog. A haul never marks pantry items as
 * missing: the photo only shows what was bought.
 */

/** How long after a trip its list is still the one a haul is checked against. */
const RECENT_MS = 3 * 86_400_000;

/** The list a haul photo should be compared with: the open one, or a trip just finished. */
export async function pickHaulList(db: PrismaClient, now = new Date()) {
  const open = await getOpenList(db);
  if (open && (await db.groceryListItem.count({ where: { listId: open.id } })) > 0) return open;
  return db.groceryList.findFirst({
    where: { status: "COMPLETE", completedAt: { gte: new Date(now.getTime() - RECENT_MS) } },
    orderBy: { completedAt: "desc" },
  });
}

export async function startHaul(db: PrismaClient, userId: string) {
  const list = await pickHaulList(db);
  return db.scan.create({
    data: {
      householdId: SCOPED_HOUSEHOLD,
      kind: "HAUL",
      storageType: "DRY", // unused for hauls: each item's storage is decided per item
      listId: list?.id ?? null,
      createdById: userId,
    },
  });
}

/**
 * Should the home screen offer a haul check? Yes when a trip looks done (the
 * list was finished, items were checked off, or a cart was confirmed lately)
 * and no haul has been saved against that list since.
 */
export async function haulSuggestion(db: PrismaClient, now = new Date()) {
  const list = await pickHaulList(db, now);
  if (!list) return null;
  const since = new Date(now.getTime() - RECENT_MS);
  const [recentChecks, recentOrders, lastHaul] = await Promise.all([
    db.groceryListItem.count({ where: { listId: list.id, checkedAt: { gte: since } } }),
    db.cartHandoff.count({ where: { listId: list.id, confirmedAt: { gte: since } } }),
    db.scan.findFirst({
      where: { kind: "HAUL", listId: list.id, status: "FINALIZED" },
      orderBy: { finalizedAt: "desc" },
      select: { finalizedAt: true },
    }),
  ]);
  const tripDone = list.status === "COMPLETE" || recentChecks > 0 || recentOrders > 0;
  if (!tripDone) return null;
  if (lastHaul?.finalizedAt) {
    // Something bought after the last haul check is worth another one.
    const newer = await db.groceryListItem.count({
      where: { listId: list.id, checkedAt: { gt: lastHaul.finalizedAt } },
    });
    if (newer === 0 && !(list.completedAt && list.completedAt > lastHaul.finalizedAt)) return null;
  }
  return { listId: list.id, finished: list.status === "COMPLETE" };
}

/**
 * The list lines a haul is checked against: those still to buy, and those
 * bought since the last haul check on this list (earlier ones were already
 * checked, and aren't in this photo).
 */
export async function haulListItems(db: PrismaClient | Prisma.TransactionClient, scan: { id: string; listId: string | null }) {
  if (!scan.listId) return null;
  const list = await db.groceryList.findUnique({
    where: { id: scan.listId },
    include: { items: { orderBy: { position: "asc" } } },
  });
  if (!list) return null;
  const lastHaul = await db.scan.findFirst({
    where: { kind: "HAUL", listId: list.id, status: "FINALIZED", id: { not: scan.id } },
    orderBy: { finalizedAt: "desc" },
    select: { finalizedAt: true },
  });
  const since = lastHaul?.finalizedAt;
  return {
    list,
    items: list.items.filter((i) => !i.checkedAt || !since || i.checkedAt > since),
  };
}

export interface MissingAnswer {
  listItemId: string;
  /** true: bought, just not in the photo. false (the default): still need it. */
  got: boolean;
}

export async function finalizeHaul(db: PrismaClient, scanId: string, userId: string, answers: MissingAnswer[]) {
  return db.$transaction(async (tx) => {
    const scan = await scanForFinalize(tx, scanId);
    if (scan.kind !== "HAUL") throw new TRPCError({ code: "BAD_REQUEST", message: "That isn't a haul check." });
    const now = new Date();

    // Existing items stay where they are kept; new ones get a best guess.
    const { resolved, created } = await applyConfirmedDetections(tx, scan, now, (d, existing) =>
      existing ? null : guessStorage(d.category, d.name),
    );

    const toCheck = await haulListItems(tx, scan);
    const list = toCheck?.list ?? null;
    const items = toCheck?.items ?? [];
    const confirmed = scan.detections
      .filter((d) => d.status === "CONFIRMED")
      .map((d) => ({ ...d, matchedItemId: resolved.get(d.id) ?? d.matchedItemId }));
    const { found, missing, extras } = compareHaul(items, confirmed);

    for (const { item, detection } of found) {
      if (!item.sourceItemId && detection.matchedItemId) {
        // A hand-typed line now knows its product, so rebuy timing can learn from it.
        await tx.groceryListItem.update({ where: { id: item.id }, data: { sourceItemId: detection.matchedItemId } });
      }
      if (!item.checkedAt) await setChecked(tx, item.id, userId, true);
    }

    const got = new Set(answers.filter((a) => a.got).map((a) => a.listItemId));
    let stillNeeded = 0;
    for (const item of missing) {
      if (got.has(item.id)) {
        if (!item.checkedAt) await setChecked(tx, item.id, userId, true);
        continue;
      }
      stillNeeded++;
      if (list?.status !== "COMPLETE") {
        if (item.checkedAt) await setChecked(tx, item.id, userId, false);
      } else {
        await addItem(tx, {
          label: item.label,
          quantity: item.quantity,
          notes: item.notes,
          sourceItemId: item.sourceItemId,
          pinnedStoreId: item.pinnedStoreId,
          addedById: userId,
        });
        if (item.sourceItemId) {
          await tx.pantryItem.update({ where: { id: item.sourceItemId }, data: { status: "OUT" } });
        }
      }
    }

    // The groceries are home, so any cart sent from this list was ordered.
    if (list) {
      await tx.cartHandoff.updateMany({ where: { listId: list.id, confirmedAt: null }, data: { confirmedAt: now } });
    }

    // Stamped last, so everything this haul checked off counts as before it.
    await tx.scan.update({ where: { id: scanId }, data: { status: "FINALIZED", finalizedAt: new Date() } });
    return { found: found.length, stillNeeded, extras: extras.length, created };
  });
}
