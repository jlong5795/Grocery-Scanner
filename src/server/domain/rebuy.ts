/**
 * Running low (phase 2): learn how often the household rebuys each item and
 * suggest it shortly before it's likely to run out, instead of waiting for a
 * scan to notice it's gone.
 *
 * A purchase is a list item, linked to a catalog item, checked off on a trip.
 * The rebuy interval is the median gap between purchases, so one odd trip
 * (a party, a holiday) doesn't skew it. Purchases within a day of each other
 * count as one trip.
 */

const DAY = 24 * 60 * 60 * 1000;

/** Fewer purchases than this and there's no pattern to go on. */
export const MIN_PURCHASES = 3;
/** Suggest this share of the interval early, so it lands on the trip before it runs out. */
export const LEAD_FRACTION = 0.2;
export const MIN_LEAD_DAYS = 2;

export interface RebuyPattern {
  purchases: number;
  intervalDays: number;
  lastBoughtAt: Date;
  dueAt: Date;
  /** Days until due; negative when overdue. */
  dueInDays: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

export function rebuyPattern(purchaseDates: readonly Date[], now: Date): RebuyPattern | null {
  const trips: Date[] = [];
  for (const d of [...purchaseDates].sort((a, b) => a.getTime() - b.getTime())) {
    const last = trips.at(-1);
    if (!last || d.getTime() - last.getTime() >= DAY) trips.push(d);
  }
  if (trips.length < MIN_PURCHASES) return null;

  const gaps = trips.slice(1).map((d, i) => (d.getTime() - trips[i]!.getTime()) / DAY);
  const intervalDays = Math.round(median(gaps));
  const lastBoughtAt = trips.at(-1)!;
  const dueAt = new Date(lastBoughtAt.getTime() + intervalDays * DAY);
  return {
    purchases: trips.length,
    intervalDays,
    lastBoughtAt,
    dueAt,
    dueInDays: Math.round((dueAt.getTime() - now.getTime()) / DAY),
  };
}

export interface RebuyCandidate {
  id: string;
  ignored: boolean;
  status: "IN_STOCK" | "NOT_SPOTTED" | "SNOOZED" | "OUT";
  rebuySnoozedUntil: Date | null;
  onOpenList: boolean;
  purchaseDates: readonly Date[];
}

/** Whether to suggest this item now, and the pattern behind it. */
export function shouldSuggest(item: RebuyCandidate, now: Date): RebuyPattern | null {
  if (item.ignored || item.onOpenList) return null;
  // NOT_SPOTTED / SNOOZED / OUT already have their own path to the list.
  if (item.status !== "IN_STOCK") return null;
  if (item.rebuySnoozedUntil && item.rebuySnoozedUntil > now) return null;
  const p = rebuyPattern(item.purchaseDates, now);
  if (!p) return null;
  const leadDays = Math.max(MIN_LEAD_DAYS, p.intervalDays * LEAD_FRACTION);
  return p.dueInDays <= leadDays ? p : null;
}
