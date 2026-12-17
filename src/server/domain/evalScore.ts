/**
 * Scoring for scripts/eval-vision.ts: compare what a model found in one photo
 * with a hand-written list of what is really there.
 */
import { bestMatch, normalizeFingerprint } from "./fingerprint";

export interface PhotoScore {
  found: number;
  expected: number;
  hits: number;
  /** Labelled items the model didn't report. */
  missed: string[];
  /** Reported items that match no label. */
  extra: string[];
}

export function scorePhoto(found: readonly string[], expected: readonly string[]): PhotoScore {
  const remaining = expected.map((e) => ({ label: e, fp: normalizeFingerprint(e) }));
  const extra: string[] = [];
  let hits = 0;
  for (const f of found) {
    const m = bestMatch(normalizeFingerprint(f), remaining, (r) => r.fp);
    if (m) {
      hits++;
      remaining.splice(remaining.indexOf(m.item), 1);
    } else {
      extra.push(f);
    }
  }
  return { found: found.length, expected: expected.length, hits, missed: remaining.map((r) => r.label), extra };
}

export function totals(scores: readonly PhotoScore[]) {
  const sum = (k: "found" | "expected" | "hits") => scores.reduce((n, s) => n + s[k], 0);
  const found = sum("found");
  const expected = sum("expected");
  const hits = sum("hits");
  return {
    found,
    expected,
    hits,
    precision: found ? hits / found : null,
    recall: expected ? hits / expected : null,
  };
}
