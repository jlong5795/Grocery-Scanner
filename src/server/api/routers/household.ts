import { z } from "zod";

import { authedProcedure, createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { env } from "~/env";
import { db } from "~/server/db";
import {
  createHousehold,
  joinHousehold,
  regenerateInviteCode,
  removeMember,
} from "~/server/services/households";

export const householdRouter = createTRPCRouter({
  me: protectedProcedure.query(({ ctx }) =>
    db.user.findUniqueOrThrow({
      where: { id: ctx.session.user.id },
      select: { id: true, name: true, email: true },
    }),
  ),

  /** The caller's household, its members, and (for everyone in it) the invite code. */
  current: protectedProcedure.query(async ({ ctx }) => {
    const household = await db.household.findUniqueOrThrow({
      where: { id: ctx.householdId },
      include: {
        members: {
          orderBy: { createdAt: "asc" },
          include: { user: { select: { id: true, name: true, email: true, image: true } } },
        },
      },
    });
    const me = household.members.find((m) => m.userId === ctx.session.user.id);
    return { ...household, isOwner: me?.role === "OWNER" };
  }),

  create: authedProcedure
    .input(z.object({ name: z.string().min(1).max(80) }))
    .mutation(({ ctx, input }) => createHousehold(db, ctx.session.user.id, input.name, env.FREE_SCAN_CREDITS)),

  join: authedProcedure
    .input(z.object({ code: z.string().min(4).max(40) }))
    .mutation(({ ctx, input }) => joinHousehold(db, ctx.session.user.id, input.code)),

  regenerateInvite: protectedProcedure.mutation(({ ctx }) =>
    regenerateInviteCode(db, ctx.householdId, ctx.session.user.id),
  ),

  removeMember: protectedProcedure
    .input(z.object({ userId: z.string() }))
    .mutation(({ ctx, input }) => removeMember(db, ctx.householdId, ctx.session.user.id, input.userId)),
});
