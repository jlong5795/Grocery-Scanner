import { TRPCError } from "@trpc/server";
import { SCOPED_HOUSEHOLD } from "~/server/householdDb";

import type { MissOutcome, Prisma, PrismaClient } from "../../../generated/prisma";
import { costMicros } from "~/server/domain/cost";
import { rollupQuality, summarizeScan } from "~/server/domain/scanQuality";
import { bestMatch, normalizeFingerprint } from "~/server/domain/fingerprint";
import {
  type RawDetection,
  computeNotSpotted,
  dedupeAcrossPhotos,
  reviewBand,
} from "~/server/domain/inventory";
import type { DetectResult, PhotoInput } from "./vision-core";

/**
 * Scan pipeline (spec Flow A + sections 5 and 6):
 *   processScan  photos -> vision -> cross-photo dedup -> catalog match -> Detection rows
 *   reviewScan   user confirms / rejects / renames 0.70-0.85 confidence detections
 *   finalizeScan confirmed detections update the catalog; the missing-item rule runs
 */

export type DetectFn = (photo: PhotoInput, knownFingerprints: readonly string[]) => Promise<DetectResult>;
export type ReadPhotoFn = (key: string) => Promise<{ bytes: Buffer; contentType: string } | null>;

const VISION_CONCURRENCY = 4;

async function mapConcurrent<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

export async function processScan(
  db: PrismaClient,
  scanId: string,
  deps: { detect: DetectFn; readPhoto: ReadPhotoFn },
) {
  const scan = await db.scan.findUniqueOrThrow({
    where: { id: scanId },
    include: { photos: { orderBy: { createdAt: "asc" } } },
  });

  try {
    if (scan.photos.length === 0) throw new Error("Take at least one photo before processing.");
    await db.scan.update({ where: { id: scanId }, data: { status: "PROCESSING", error: null } });
    await db.detection.deleteMany({ where: { scanId } });

    const catalog = await db.pantryItem.findMany({ select: { id: true, fingerprint: true } });
    const known = catalog.map((c) => c.fingerprint);

    const perPhoto = await mapConcurrent(
      scan.photos.map((p, index) => ({ p, index })),
      VISION_CONCURRENCY,
      async ({ p, index }) => {
        const file = await deps.readPhoto(p.url);
        if (!file) throw new Error(`Photo ${index + 1} could not be read from storage.`);
        const mediaType = file.contentType === "image/png" ? "image/png" : "image/jpeg";
        return deps.detect({ index, bytes: file.bytes, mediaType }, known);
      },
    );

    const kept = dedupeAcrossPhotos(
      perPhoto.flatMap((r) => r.detections).filter((d) => reviewBand(d.confidence) !== "drop"),
    );
    const usage = summarizeUsage(perPhoto);

    await db.detection.createMany({
      data: kept.map((d) => {
        const fingerprint = normalizeFingerprint(d.fingerprint);
        return {
          scanId,
          photoId: scan.photos[d.photoIndex]!.id,
          fingerprint,
          name: d.name,
          brand: d.brand,
          category: d.category,
          confidence: d.confidence,
          boundingBox: d.boundingBox,
          matchedItemId: bestMatch(fingerprint, catalog, (c) => c.fingerprint)?.item.id ?? null,
          status: reviewBand(d.confidence) === "accept" ? "CONFIRMED" : "PENDING_REVIEW",
        };
      }),
    });

    await db.scan.update({ where: { id: scanId }, data: { status: "REVIEW", ...usage } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Scan processing failed.";
    console.error(`[scan ${scanId}]`, err);
    await db.scan.update({ where: { id: scanId }, data: { status: "FAILED", error: message } });
  }
}

/** Sum token use and cost over every vision call in a scan. */
export function summarizeUsage(results: readonly DetectResult[]) {
  let inputTokens = 0;
  let outputTokens = 0;
  let cost: number | null = 0;
  const models = new Set<string>();
  for (const { usage } of results) {
    models.add(usage.model);
    inputTokens += usage.inputTokens + (usage.cacheWriteTokens ?? 0) + (usage.cacheReadTokens ?? 0);
    outputTokens += usage.outputTokens;
    const c = costMicros(usage);
    cost = cost == null || c == null ? null : cost + c;
  }
  return {
    model: [...models].sort().join(", ") || null,
    visionCalls: results.length,
    inputTokens,
    outputTokens,
    costMicros: cost,
  };
}

export interface ReviewDecision {
  detectionId: string;
  action: "confirm" | "reject";
  /** Corrected product name; re-derives the fingerprint and catalog match. */
  name?: string;
}

export async function reviewScan(db: PrismaClient, scanId: string, decisions: ReviewDecision[]) {
  const scan = await db.scan.findUniqueOrThrow({
    where: { id: scanId },
    include: { detections: { select: { id: true, name: true, originalName: true } } },
  });
  if (scan.status !== "REVIEW") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "This scan isn't awaiting review." });
  }
  const catalog = await db.pantryItem.findMany({ select: { id: true, fingerprint: true } });
  const byId = new Map(scan.detections.map((d) => [d.id, d]));

  await db.$transaction(
    decisions.map((d) => {
      const data: Prisma.DetectionUpdateInput = {
        status: d.action === "confirm" ? "CONFIRMED" : "REJECTED",
      };
      const name = d.name?.trim();
      const current = byId.get(d.detectionId);
      if (name && current && name !== current.name) {
        // Keep the model's first answer so renames can be counted as corrections.
        data.originalName = current.originalName ?? current.name;
        const fingerprint = normalizeFingerprint(name);
        const match = bestMatch(fingerprint, catalog, (c) => c.fingerprint)?.item.id;
        data.name = name;
        data.fingerprint = fingerprint;
        data.matchedItem = match ? { connect: { id: match } } : { disconnect: true };
      }
      return db.detection.update({ where: { id: d.detectionId, scanId }, data });
    }),
  );
}

type Tx = Prisma.TransactionClient;
type ScanWithDetections = Prisma.ScanGetPayload<{ include: { detections: { include: { photo: true } } } }>;
type ConfirmedDetection = ScanWithDetections["detections"][number];

/** Load a scan for saving, refusing one that isn't ready. */
export async function scanForFinalize(tx: Tx, scanId: string): Promise<ScanWithDetections> {
  const scan = await tx.scan.findUniqueOrThrow({
    where: { id: scanId },
    include: { detections: { include: { photo: true } } },
  });
  if (scan.status !== "REVIEW") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "This scan isn't awaiting review." });
  }
  if (scan.detections.some((d) => d.status === "PENDING_REVIEW")) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Confirm or reject every flagged item before saving.",
    });
  }
  return scan;
}

/**
 * Confirmed detections update the catalog: matched items are back in stock,
 * unknown ones become new catalog items. `storageFor` says where an item
 * lives (null = leave an existing item where it is). Returns the catalog item
 * each confirmed detection resolved to.
 */
export async function applyConfirmedDetections(
  tx: Tx,
  scan: ScanWithDetections,
  now: Date,
  storageFor: (d: ConfirmedDetection, existing: boolean) => "REFRIGERATED" | "DRY" | null,
) {
  const seen = new Set<string>();
  const resolved = new Map<string, string>();
  let created = 0;
  const catalog = await tx.pantryItem.findMany({ select: { id: true, fingerprint: true } });

  for (const d of scan.detections.filter((x) => x.status === "CONFIRMED")) {
    // Re-match: the catalog may have changed since processing, or an earlier
    // detection in this loop may have just created the item.
    const itemId = d.matchedItemId ?? bestMatch(d.fingerprint, catalog, (c) => c.fingerprint)?.item.id;

    if (itemId) {
      if (!seen.has(itemId)) {
        const storageType = storageFor(d, true);
        await tx.pantryItem.update({
          where: { id: itemId },
          data: { lastSeenAt: now, status: "IN_STOCK", ...(storageType ? { storageType } : {}) },
        });
      }
      seen.add(itemId);
      resolved.set(d.id, itemId);
      if (!d.matchedItemId) {
        await tx.detection.update({ where: { id: d.id }, data: { matchedItemId: itemId } });
      }
      continue;
    }

    const item = await tx.pantryItem.create({
      data: {
        householdId: SCOPED_HOUSEHOLD,
        fingerprint: d.fingerprint,
        storageType: storageFor(d, false) ?? scan.storageType,
        displayName: d.name,
        brand: d.brand,
        category: d.category,
        lastSeenAt: now,
        status: "IN_STOCK",
        representativePhotoUrl: d.photo.url,
      },
    });
    catalog.push({ id: item.id, fingerprint: item.fingerprint });
    seen.add(item.id);
    resolved.set(d.id, item.id);
    created++;
    await tx.detection.update({ where: { id: d.id }, data: { matchedItemId: item.id } });
  }
  return { seen, resolved, created };
}

export async function finalizeScan(db: PrismaClient, scanId: string) {
  return db.$transaction(async (tx) => {
    const scan = await scanForFinalize(tx, scanId);
    if (scan.kind !== "PANTRY") {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Save a haul check from its own screen." });
    }
    const now = new Date();
    const { seen, created } = await applyConfirmedDetections(tx, scan, now, () => scan.storageType);

    const candidates = await tx.pantryItem.findMany({
      where: { storageType: scan.storageType },
      select: { id: true, storageType: true, ignored: true, status: true },
    });
    const notSpotted = computeNotSpotted(scan.storageType, candidates, seen);
    if (notSpotted.length > 0) {
      await tx.pantryItem.updateMany({
        where: { id: { in: notSpotted } },
        data: { status: "NOT_SPOTTED", flaggedByScanId: scanId },
      });
    }

    await tx.scan.update({
      where: { id: scanId },
      data: { status: "FINALIZED", finalizedAt: now },
    });

    return { seen: seen.size, created, notSpotted: notSpotted.length };
  });
}

/**
 * Record a person's answer to the "not spotted" review, charged to the scan
 * that flagged the item. Only answers to an open flag count; changing an item
 * from Settings later doesn't.
 */
export async function recordMissOutcome(
  db: PrismaClient | Prisma.TransactionClient,
  item: { id: string; status: string; flaggedByScanId: string | null },
  outcome: MissOutcome,
) {
  if (item.status !== "NOT_SPOTTED" && item.status !== "SNOOZED") return;
  await db.missReview.create({
    data: { itemId: item.id, scanId: item.flaggedByScanId, outcome },
  });
}

/** Per-scan scorecard for the last `limit` finalized scans, newest first. */
export async function scanQualityReport(db: PrismaClient, limit = 20) {
  const scans = await db.scan.findMany({
    where: { status: "FINALIZED" },
    orderBy: { finalizedAt: "desc" },
    take: limit,
    include: {
      _count: { select: { photos: true } },
      detections: { select: { status: true, confidence: true, originalName: true } },
      missReviews: { select: { outcome: true } },
    },
  });
  const rows = scans.map((s) =>
    summarizeScan({
      id: s.id,
      storageType: s.storageType,
      kind: s.kind,
      finalizedAt: s.finalizedAt,
      photoCount: s._count.photos,
      model: s.model,
      costMicros: s.costMicros,
      detections: s.detections,
      missReviews: s.missReviews,
    }),
  );
  return { rows, summary: rollupQuality(rows) };
}
