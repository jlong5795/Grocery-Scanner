import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { CART_RETAILERS } from "~/server/services/carts";
import {
  cartPreview,
  cartStats,
  confirmHandoff,
  createHandoff,
  linkProduct,
  unlinkProduct,
} from "~/server/services/carts/service";

const retailer = z.enum(CART_RETAILERS);

export const cartRouter = createTRPCRouter({
  preview: protectedProcedure
    .input(z.object({ retailer }))
    .query(({ ctx, input }) => cartPreview(ctx.db, input.retailer)),

  link: protectedProcedure
    .input(z.object({ retailer, itemId: z.string(), product: z.string().min(1).max(2000), title: z.string().max(200).optional() }))
    .mutation(({ ctx, input }) => linkProduct(ctx.db, input)),

  unlink: protectedProcedure
    .input(z.object({ productId: z.string() }))
    .mutation(({ ctx, input }) => unlinkProduct(ctx.db, input.productId)),

  /** Build the cart link; the client opens it. */
  build: protectedProcedure
    .input(z.object({ retailer }))
    .mutation(({ ctx, input }) => createHandoff(ctx.db, input.retailer, ctx.session.user.id)),

  confirm: protectedProcedure
    .input(z.object({ handoffId: z.string() }))
    .mutation(({ ctx, input }) => confirmHandoff(ctx.db, input.handoffId, ctx.session.user.id)),

  /** The latest hand-off not yet confirmed, so the page can ask "did you check out?". */
  pending: protectedProcedure.input(z.object({ retailer })).query(({ ctx, input }) =>
    ctx.db.cartHandoff.findFirst({
      where: { retailer: input.retailer, confirmedAt: null },
      orderBy: { createdAt: "desc" },
    }),
  ),

  stats: protectedProcedure.query(({ ctx }) => cartStats(ctx.db)),
});
