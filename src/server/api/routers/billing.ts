import { z } from "zod";

import { env } from "~/env";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { db } from "~/server/db";
import { parseEncryptionKey } from "~/server/secrets";
import { creditBalance, removeHouseholdKey, saveHouseholdKey } from "~/server/services/billing";
import { deleteHousehold, deleteScanPhotos } from "~/server/services/privacy";
import { deletePhoto } from "~/server/services/storage";
import { checkAnthropicKey } from "~/server/services/vision";

/** How the household pays for scans, and deleting its data. */
export const billingRouter = createTRPCRouter({
  status: protectedProcedure.query(async ({ ctx }) => {
    const h = await db.household.findUniqueOrThrow({
      where: { id: ctx.householdId },
      select: { anthropicKeyHint: true, billingExempt: true },
    });
    const [balance, storedPhotos] = await Promise.all([
      creditBalance(db, ctx.householdId),
      ctx.db.scanPhoto.count({ where: { deletedAt: null } }),
    ]);
    return {
      ownKeyHint: h.anthropicKeyHint,
      exempt: h.billingExempt,
      balance,
      canStoreKeys: !!parseEncryptionKey(env.APP_ENCRYPTION_KEY),
      storedPhotos,
      retentionDays: env.PHOTO_RETENTION_DAYS ?? null,
    };
  }),

  setKey: protectedProcedure
    .input(z.object({ apiKey: z.string().min(10).max(300) }))
    .mutation(({ ctx, input }) =>
      saveHouseholdKey(db, ctx.householdId, input.apiKey, parseEncryptionKey(env.APP_ENCRYPTION_KEY), checkAnthropicKey),
    ),

  removeKey: protectedProcedure.mutation(async ({ ctx }) => {
    await removeHouseholdKey(db, ctx.householdId);
  }),

  history: protectedProcedure.query(({ ctx }) =>
    db.creditEntry.findMany({
      where: { householdId: ctx.householdId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ),

  deletePhotos: protectedProcedure.mutation(async ({ ctx }) => ({
    deleted: await deleteScanPhotos(ctx.db, deletePhoto),
  })),

  deleteHousehold: protectedProcedure
    .input(z.object({ confirmName: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const h = await db.household.findUniqueOrThrow({ where: { id: ctx.householdId } });
      if (input.confirmName.trim() !== h.name) {
        throw new Error(`Type the household's name, ${h.name}, to confirm.`);
      }
      return deleteHousehold(db, ctx.householdId, ctx.session.user.id, deletePhoto);
    }),
});
