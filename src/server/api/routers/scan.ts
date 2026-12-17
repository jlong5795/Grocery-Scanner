import { after } from "next/server";
import { z } from "zod";
import { SCOPED_HOUSEHOLD } from "~/server/householdDb";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { finalizeScan, processScan, reviewScan, scanQualityReport } from "~/server/services/scans";
import { deleteScanPhotos } from "~/server/services/privacy";
import { deletePhoto, photoUrl, readPhoto } from "~/server/services/storage";
import { env } from "~/env";
import { db as rawDb } from "~/server/db";
import { parseEncryptionKey } from "~/server/secrets";
import { fundScan, refundScan } from "~/server/services/billing";
import { finalizeHaul, haulListItems, haulSuggestion, startHaul } from "~/server/services/haul";
import { visionDetector } from "~/server/services/vision";

const storageType = z.enum(["REFRIGERATED", "DRY"]);

export const scanRouter = createTRPCRouter({
  /** Start a scan. Photos are uploaded to /api/scans/[scanId]/photos. */
  start: protectedProcedure
    .input(z.object({ storageType }))
    .mutation(({ ctx, input }) =>
      ctx.db.scan.create({
        data: { householdId: SCOPED_HOUSEHOLD, storageType: input.storageType, createdById: ctx.session.user.id },
      }),
    ),

  /** Start a haul check against the list just shopped (or none, if there isn't one). */
  startHaul: protectedProcedure.mutation(({ ctx }) => startHaul(ctx.db, ctx.session.user.id)),

  /** Whether the home screen should offer a haul check. */
  haulSuggestion: protectedProcedure.query(({ ctx }) => haulSuggestion(ctx.db)),

  get: protectedProcedure.input(z.object({ scanId: z.string() })).query(async ({ ctx, input }) => {
    const scan = await ctx.db.scan.findUniqueOrThrow({
      where: { id: input.scanId },
      include: {
        photos: { orderBy: { createdAt: "asc" } },
        detections: {
          orderBy: { confidence: "asc" },
          include: { matchedItem: { select: { id: true, displayName: true } } },
        },
      },
    });
    const haul = scan.kind === "HAUL" ? await haulListItems(ctx.db, scan) : null;
    return {
      ...scan,
      list: haul && {
        status: haul.list.status,
        items: haul.items.map((i) => ({ id: i.id, label: i.label, sourceItemId: i.sourceItemId, checkedAt: i.checkedAt })),
      },
      photos: scan.photos.map((p) => ({ ...p, src: p.deletedAt ? null : photoUrl(p.url) })),
    };
  }),

  /** Last finalized scan per storage type, for the home screen. */
  latest: protectedProcedure.query(async ({ ctx }) => {
    const [fridge, dry] = await Promise.all(
      (["REFRIGERATED", "DRY"] as const).map((t) =>
        ctx.db.scan.findFirst({
          where: { storageType: t, status: "FINALIZED", kind: "PANTRY" },
          orderBy: { finalizedAt: "desc" },
          select: { finalizedAt: true },
        }),
      ),
    );
    return { REFRIGERATED: fridge?.finalizedAt ?? null, DRY: dry?.finalizedAt ?? null };
  }),

  /** Queue the vision pipeline; the client polls `get` until status is REVIEW or FAILED. */
  process: protectedProcedure
    .input(z.object({ scanId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const scan = await ctx.db.scan.findUniqueOrThrow({
        where: { id: input.scanId },
        include: { _count: { select: { photos: true } } },
      });
      // Charge before queueing, so an out-of-credits scan says so right away.
      const funding = await fundScan(
        rawDb,
        ctx.householdId,
        scan.id,
        scan._count.photos,
        parseEncryptionKey(env.APP_ENCRYPTION_KEY),
      );
      try {
        await ctx.db.scan.update({
          where: { id: input.scanId, status: { in: ["UPLOADING", "FAILED"] } },
          data: { status: "PROCESSING", error: null },
        });
      } catch (err) {
        await refundScan(rawDb, ctx.householdId, scan.id);
        throw err;
      }
      const apiKey = funding.kind === "own-key" ? funding.apiKey : null;
      after(async () => {
        await processScan(ctx.db, input.scanId, { detect: visionDetector(apiKey), readPhoto });
        const done = await ctx.db.scan.findUnique({ where: { id: input.scanId }, select: { status: true } });
        if (done?.status === "FAILED") await refundScan(rawDb, ctx.householdId, input.scanId);
      });
      return { status: "PROCESSING" as const };
    }),

  review: protectedProcedure
    .input(
      z.object({
        scanId: z.string(),
        decisions: z.array(
          z.object({
            detectionId: z.string(),
            action: z.enum(["confirm", "reject"]),
            name: z.string().max(200).optional(),
          }),
        ),
      }),
    )
    .mutation(({ ctx, input }) => reviewScan(ctx.db, input.scanId, input.decisions)),

  /** Phase 1 scorecard: corrections and cost per finalized scan. */
  quality: protectedProcedure
    .input(z.object({ limit: z.number().int().min(1).max(100).default(20) }).optional())
    .query(({ ctx, input }) => scanQualityReport(ctx.db, input?.limit)),

  /** Save a haul check: check off what's home, put what's missing back on the list. */
  finalizeHaul: protectedProcedure
    .input(
      z.object({
        scanId: z.string(),
        missing: z.array(z.object({ listItemId: z.string(), got: z.boolean() })).max(500),
      }),
    )
    .mutation(({ ctx, input }) => finalizeHaul(ctx.db, input.scanId, ctx.session.user.id, input.missing)),

  /** Commit catalog updates and compute the "not spotted" list. */
  finalize: protectedProcedure
    .input(z.object({ scanId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const result = await finalizeScan(ctx.db, input.scanId);
      const days = env.PHOTO_RETENTION_DAYS;
      if (days) {
        const olderThan = new Date(Date.now() - days * 86_400_000);
        after(() => deleteScanPhotos(ctx.db, deletePhoto, { olderThan }).then(() => undefined));
      }
      return result;
    }),
});
