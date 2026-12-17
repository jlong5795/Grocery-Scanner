import { MATCH_THRESHOLD, fingerprintSimilarity, labelCoverage, normalizeFingerprint } from "./fingerprint";

/**
 * Haul check: compare a photo of the groceries just bought with the list they
 * were bought from. Pure, so the review screen can recompute it as the person
 * rejects or renames detections, and the server applies the same answer.
 */

export interface HaulListItem {
  id: string;
  label: string;
  sourceItemId: string | null;
}

export interface HaulDetection {
  id: string;
  name: string;
  fingerprint: string;
  matchedItemId: string | null;
}

export interface HaulComparison<L extends HaulListItem, D extends HaulDetection> {
  found: { item: L; detection: D }[];
  missing: L[];
  extras: D[];
}

/** How sure we are that this detection is this list item; 0 = not it. */
export function haulScore(item: HaulListItem, d: HaulDetection): number {
  if (item.sourceItemId && item.sourceItemId === d.matchedItemId) return 3;
  const label = normalizeFingerprint(item.label);
  const similarity = fingerprintSimilarity(label, d.fingerprint);
  if (similarity >= MATCH_THRESHOLD) return 1 + similarity;
  return labelCoverage(label, d.fingerprint) === 1 ? 1 : 0;
}

/** One detection per list item, best matches first. */
export function compareHaul<L extends HaulListItem, D extends HaulDetection>(
  items: readonly L[],
  detections: readonly D[],
): HaulComparison<L, D> {
  const pairs: { item: L; detection: D; score: number }[] = [];
  for (const item of items) {
    for (const detection of detections) {
      const score = haulScore(item, detection);
      if (score > 0) pairs.push({ item, detection, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);

  const usedItems = new Set<string>();
  const usedDetections = new Set<string>();
  const found: { item: L; detection: D }[] = [];
  for (const p of pairs) {
    if (usedItems.has(p.item.id) || usedDetections.has(p.detection.id)) continue;
    usedItems.add(p.item.id);
    usedDetections.add(p.detection.id);
    found.push({ item: p.item, detection: p.detection });
  }
  return {
    found,
    missing: items.filter((i) => !usedItems.has(i.id)),
    extras: detections.filter((d) => !usedDetections.has(d.id)),
  };
}

const COLD =
  /\b(dairy|milk|yogh?urt|cheese|eggs?|cream|meat|poultry|chicken|beef|pork|turkey|sausage|bacon|ham|fish|seafood|salmon|shrimp|deli|produce|fruit|berries|vegetables?|lettuce|salad|frozen|ice cream|refrigerated|tofu|juice|hummus|butter)\b/;
const SHELF = /\b(canned|dried|dry|shelf[- ]stable|peanut butter|almond butter|powdered|instant|uht|snacks?|cereal|chips)\b/;

/**
 * Where a newly bought item probably lives, for items the catalog hasn't seen.
 * A haul photo shows both fridge and pantry food; later pantry scans correct
 * the guess, since a scan moves an item to where it was last seen.
 */
export function guessStorage(category: string | null, name: string): "REFRIGERATED" | "DRY" {
  const text = `${category ?? ""} ${name}`.toLowerCase();
  if (SHELF.test(text)) return "DRY";
  return COLD.test(text) ? "REFRIGERATED" : "DRY";
}
