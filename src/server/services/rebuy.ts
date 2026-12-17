import type { PrismaClient } from "../../../generated/prisma";
import { rebuyPattern, shouldSuggest } from "~/server/domain/rebuy";

import { getOpenList } from "./lists";

const DAY = 86_400_000;

/** Catalog items likely to run out soon, most urgent first (spec: phase 2, running low). */
export async function rebuySuggestions(db: PrismaClient, now = new Date()) {
  const [items, open] = await Promise.all([
    db.pantryItem.findMany({
      where: { ignored: false, status: "IN_STOCK" },
      select: {
        id: true,
        displayName: true,
        status: true,
        ignored: true,
        rebuySnoozedUntil: true,
        representativePhotoUrl: true,
        listItems: { where: { checkedAt: { not: null } }, select: { checkedAt: true } },
      },
    }),
    getOpenList(db),
  ]);
  const listed = new Set(
    open
      ? (
          await db.groceryListItem.findMany({
            where: { listId: open.id, checkedAt: null, sourceItemId: { not: null } },
            select: { sourceItemId: true },
          })
        ).map((i) => i.sourceItemId!)
      : [],
  );

  return items
    .map((item) => {
      const pattern = shouldSuggest(
        {
          ...item,
          onOpenList: listed.has(item.id),
          purchaseDates: item.listItems.map((l) => l.checkedAt!),
        },
        now,
      );
      return pattern && { id: item.id, displayName: item.displayName, photoUrl: item.representativePhotoUrl, ...pattern };
    })
    .filter((s) => s != null)
    .sort((a, b) => a.dueInDays - b.dueInDays);
}

/** "Not yet": hide the suggestion for half the item's rebuy interval (at least 3 days). */
export async function snoozeRebuy(db: PrismaClient, itemId: string, now = new Date()) {
  const item = await db.pantryItem.findUniqueOrThrow({
    where: { id: itemId },
    select: { listItems: { where: { checkedAt: { not: null } }, select: { checkedAt: true } } },
  });
  const p = rebuyPattern(item.listItems.map((l) => l.checkedAt!), now);
  const days = Math.max(3, Math.round((p?.intervalDays ?? 6) / 2));
  return db.pantryItem.update({
    where: { id: itemId },
    data: { rebuySnoozedUntil: new Date(now.getTime() + days * DAY) },
  });
}
