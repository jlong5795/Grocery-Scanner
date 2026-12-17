import { randomBytes } from "node:crypto";

import { TRPCError } from "@trpc/server";

import type { PrismaClient } from "../../../generated/prisma";

/**
 * Households (phase 3). Each person belongs to one household; a household's
 * catalog, stores, lists and scans are visible only to its members.
 */

// No 0/O/1/I/L: invite codes get read aloud and typed on phones.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function newInviteCode(): string {
  const bytes = randomBytes(10);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function normalizeInviteCode(code: string) {
  return code.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

/**
 * The household a signed-in user acts in, or null if they have none yet.
 *
 * Emails on the HOUSEHOLD_EMAILS allowlist (the app's original single
 * household) join the oldest household automatically, so an existing
 * deployment keeps working without anyone handing out invite codes.
 */
export async function resolveHousehold(
  db: PrismaClient,
  user: { id: string; email?: string | null },
  allowlist: readonly string[],
): Promise<string | null> {
  const membership = await db.membership.findUnique({ where: { userId: user.id } });
  if (membership) return membership.householdId;

  const email = user.email?.toLowerCase();
  if (!email || !allowlist.includes(email)) return null;

  const oldest = await db.household.findFirst({ orderBy: { createdAt: "asc" } });
  if (oldest) {
    await db.membership.create({ data: { userId: user.id, householdId: oldest.id } });
    return oldest.id;
  }
  // The allowlist is the app's original household: it scans without credits.
  const created = await createHousehold(db, user.id, "Our household");
  await db.household.update({ where: { id: created.id }, data: { billingExempt: true } });
  return created.id;
}

export async function createHousehold(db: PrismaClient, userId: string, name: string, freeCredits = 0) {
  const trimmed = name.trim();
  if (!trimmed) throw new TRPCError({ code: "BAD_REQUEST", message: "Give your household a name." });
  if (await db.membership.findUnique({ where: { userId } })) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "You're already in a household." });
  }
  return db.household.create({
    data: {
      name: trimmed.slice(0, 80),
      inviteCode: newInviteCode(),
      members: { create: { userId, role: "OWNER" } },
      credits: freeCredits > 0 ? { create: { delta: freeCredits, reason: "GRANT", note: "Welcome credits" } } : undefined,
    },
  });
}

export async function joinHousehold(db: PrismaClient, userId: string, code: string) {
  if (await db.membership.findUnique({ where: { userId } })) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "You're already in a household." });
  }
  const household = await db.household.findUnique({ where: { inviteCode: normalizeInviteCode(code) } });
  if (!household) {
    throw new TRPCError({ code: "NOT_FOUND", message: "That invite code doesn't match a household. Check it and try again." });
  }
  await db.membership.create({ data: { userId, householdId: household.id } });
  return household;
}

/** Owners only: a new code, so earlier invites stop working. */
export async function regenerateInviteCode(db: PrismaClient, householdId: string, userId: string) {
  await assertOwner(db, householdId, userId);
  return db.household.update({ where: { id: householdId }, data: { inviteCode: newInviteCode() } });
}

/** Owners only. An owner can't remove themselves; leaving is separate. */
export async function removeMember(db: PrismaClient, householdId: string, ownerId: string, userId: string) {
  await assertOwner(db, householdId, ownerId);
  if (userId === ownerId) throw new TRPCError({ code: "BAD_REQUEST", message: "You can't remove yourself." });
  await db.membership.deleteMany({ where: { householdId, userId } });
}

async function assertOwner(db: PrismaClient, householdId: string, userId: string) {
  const m = await db.membership.findUnique({ where: { userId } });
  if (!m || m.householdId !== householdId || m.role !== "OWNER") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Only the household's owner can do that." });
  }
}
