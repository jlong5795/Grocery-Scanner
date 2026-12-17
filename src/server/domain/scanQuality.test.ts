import { describe, expect, it } from "vitest";

import { rollupQuality, summarizeScan, type ScanForQuality } from "./scanQuality";

const base: ScanForQuality = {
  id: "s1",
  storageType: "DRY",
  finalizedAt: new Date(),
  photoCount: 4,
  model: "claude-opus-5",
  costMicros: 40_000,
  detections: [],
  missReviews: [],
};

describe("summarizeScan", () => {
  it("counts rejects, renames and still-have answers as corrections", () => {
    const q = summarizeScan({
      ...base,
      detections: [
        { status: "CONFIRMED", confidence: 0.95, originalName: null },
        { status: "CONFIRMED", confidence: 0.8, originalName: null },
        { status: "CONFIRMED", confidence: 0.8, originalName: "rice" },
        { status: "REJECTED", confidence: 0.75, originalName: null },
      ],
      missReviews: [{ outcome: "GONE" }, { outcome: "STILL_HAVE" }, { outcome: "SNOOZED" }],
    });
    expect(q).toMatchObject({
      detected: 4,
      autoAccepted: 1,
      flagged: 3,
      rejected: 1,
      renamed: 1,
      stillHad: 1,
      ranOut: 1,
      flaggedMissing: 3,
      corrections: 3,
    });
  });
});

describe("rollupQuality", () => {
  it("takes medians and skips unknown costs", () => {
    const rows = [
      summarizeScan({ ...base, costMicros: 10_000, photoCount: 2 }),
      summarizeScan({ ...base, costMicros: null }),
      summarizeScan({ ...base, costMicros: 30_000, photoCount: 2 }),
    ];
    const r = rollupQuality(rows);
    expect(r.scans).toBe(3);
    expect(r.medianCostMicros).toBe(20_000);
    expect(r.costPerPhotoMicros).toBe(10_000);
    expect(r.medianCorrections).toBe(0);
  });

  it("handles no scans", () => {
    expect(rollupQuality([])).toMatchObject({ scans: 0, medianCorrections: null, costPerPhotoMicros: null });
  });
});
