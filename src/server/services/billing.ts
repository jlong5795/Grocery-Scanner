import { TRPCError } from "@trpc/server";

import type { PrismaClient } from "../../../generated/prisma";
import { decryptSecret, encryptSecret } from "~/server/secrets";

/**
 * Paying for scans (phase 3). A household either brings its own Anthropic key
 * (free: its own account pays) or spends scan credits, one per photo. Credits
 * live in an append-only ledger; the balance is the sum.
 *
 * These functions take the unscoped client and an explicit householdId:
 * households and the ledger aren't reachable through the scoped client.
 */

export async function creditBalance(db: PrismaClient, householdId: string) {
  const r = await db.creditEntry.aggregate({ where: { householdId }, _sum: { delta: true } });
  return r._sum.delta ?? 0;
}

export function grantCredits(db: PrismaClient, householdId: string, amount: number, note?: string) {
  return db.creditEntry.create({ data: { householdId, delta: amount, reason: "GRANT", note } });
}

export type ScanFunding =
  | { kind: "own-key"; apiKey: string }
  | { kind: "exempt" }
  | { kind: "credits"; charged: number };

/**
 * Decide how a scan is paid for, and charge credits if that's how. Throws
 * when the household is out of credits. Locks the household row so two scans
 * started at once can't both spend the last credits.
 */
export async function fundScan(
  db: PrismaClient,
  householdId: string,
  scanId: string,
  photos: number,
  encryptionKey: Buffer | null,
): Promise<ScanFunding> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Household" WHERE "id" = ${householdId} FOR UPDATE`;
    const h = await tx.household.findUniqueOrThrow({ where: { id: householdId } });
    if (h.anthropicKeyEnc) {
      if (!encryptionKey) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Your saved Anthropic key can't be read on this server. Add it again in Settings.",
        });
      }
      try {
        return { kind: "own-key", apiKey: decryptSecret(h.anthropicKeyEnc, encryptionKey) };
      } catch {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Your saved Anthropic key can't be read on this server. Add it again in Settings.",
        });
      }
    }
    if (h.billingExempt) return { kind: "exempt" };

    const balance = await creditBalance(tx as unknown as PrismaClient, householdId);
    if (balance < photos) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message:
          balance === 0
            ? `You're out of scan credits. Add your own Anthropic key in Settings to keep scanning.`
            : `This scan needs ${photos} credits (one per photo) and you have ${balance}. Remove some photos, or add your own Anthropic key in Settings.`,
      });
    }
    await tx.creditEntry.create({ data: { householdId, delta: -photos, reason: "SCAN", scanId } });
    return { kind: "credits", charged: photos };
  });
}

/** A scan that failed gets its credits back. Safe to call more than once. */
export async function refundScan(db: PrismaClient, householdId: string, scanId: string) {
  const entries = await db.creditEntry.findMany({ where: { householdId, scanId } });
  const net = entries.reduce((n, e) => n + e.delta, 0);
  if (net >= 0) return 0;
  await db.creditEntry.create({ data: { householdId, delta: -net, reason: "REFUND", scanId } });
  return -net;
}

export type KeyCheck = (apiKey: string) => Promise<void>;

export async function saveHouseholdKey(
  db: PrismaClient,
  householdId: string,
  apiKey: string,
  encryptionKey: Buffer | null,
  check: KeyCheck,
) {
  if (!encryptionKey) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This server isn't set up to store keys (APP_ENCRYPTION_KEY)." });
  }
  const key = apiKey.trim();
  if (!/^sk-ant-[\w-]{10,}$/.test(key)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "That doesn't look like an Anthropic API key (it starts with sk-ant-)." });
  }
  await check(key);
  return db.household.update({
    where: { id: householdId },
    data: { anthropicKeyEnc: encryptSecret(key, encryptionKey), anthropicKeyHint: key.slice(-4) },
    select: { anthropicKeyHint: true },
  });
}

export function removeHouseholdKey(db: PrismaClient, householdId: string) {
  return db.household.update({
    where: { id: householdId },
    data: { anthropicKeyEnc: null, anthropicKeyHint: null },
  });
}
