/**
 * Phase 1 scorecard: how much fixing does a scan need, and what does it cost?
 *
 * A correction is anything a person had to fix:
 *   - a flagged detection they rejected (the model saw something that isn't there)
 *   - a detection they renamed (right object, wrong product)
 *   - an item marked "not spotted" that they still have (the model missed it)
 * Confirming a flagged detection unchanged isn't a correction, just a tap.
 */
import { AUTO_ACCEPT_CONFIDENCE } from "./inventory";

export interface ScanForQuality {
  id: string;
  storageType: "REFRIGERATED" | "DRY";
  kind?: "PANTRY" | "HAUL";
  finalizedAt: Date | null;
  photoCount: number;
  model: string | null;
  costMicros: number | null;
  detections: { status: "PENDING_REVIEW" | "CONFIRMED" | "REJECTED"; confidence: number; originalName: string | null }[];
  missReviews: { outcome: "GONE" | "STILL_HAVE" | "SNOOZED" | "IGNORED" }[];
}

export interface ScanQuality {
  id: string;
  storageType: ScanForQuality["storageType"];
  kind: "PANTRY" | "HAUL";
  finalizedAt: Date | null;
  model: string | null;
  photos: number;
  detected: number;
  autoAccepted: number;
  flagged: number;
  rejected: number;
  renamed: number;
  flaggedMissing: number;
  stillHad: number;
  ranOut: number;
  corrections: number;
  costMicros: number | null;
}

export function summarizeScan(scan: ScanForQuality): ScanQuality {
  const count = <T>(xs: readonly T[], f: (x: T) => boolean) => xs.filter(f).length;
  const rejected = count(scan.detections, (d) => d.status === "REJECTED");
  const renamed = count(scan.detections, (d) => d.status === "CONFIRMED" && d.originalName != null);
  const stillHad = count(scan.missReviews, (m) => m.outcome === "STILL_HAVE");
  return {
    id: scan.id,
    storageType: scan.storageType,
    kind: scan.kind ?? "PANTRY",
    finalizedAt: scan.finalizedAt,
    model: scan.model,
    photos: scan.photoCount,
    detected: scan.detections.length,
    autoAccepted: count(scan.detections, (d) => d.confidence > AUTO_ACCEPT_CONFIDENCE),
    flagged: count(scan.detections, (d) => d.confidence <= AUTO_ACCEPT_CONFIDENCE),
    rejected,
    renamed,
    flaggedMissing: scan.missReviews.length,
    stillHad,
    ranOut: count(scan.missReviews, (m) => m.outcome === "GONE"),
    corrections: rejected + renamed + stillHad,
    costMicros: scan.costMicros,
  };
}

const median = (xs: number[]) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

export function rollupQuality(rows: readonly ScanQuality[]) {
  const costs = rows.map((r) => r.costMicros).filter((c): c is number => c != null);
  const photos = rows.reduce((n, r) => n + r.photos, 0);
  const costed = rows.filter((r) => r.costMicros != null);
  return {
    scans: rows.length,
    medianCorrections: median(rows.map((r) => r.corrections)),
    medianCostMicros: median(costs),
    costPerPhotoMicros:
      costed.length > 0
        ? Math.round(costs.reduce((a, b) => a + b, 0) / costed.reduce((n, r) => n + r.photos, 0))
        : null,
    totalPhotos: photos,
  };
}
