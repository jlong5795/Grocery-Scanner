import { TRPCError } from "@trpc/server";

import type { PrismaClient } from "../../../generated/prisma";

/**
 * Deleting what people gave us (phase 3: rules for home photos).
 *
 * Scan photos can be deleted any time; the scan's history (what was found,
 * corrections, cost) stays, without the pictures. A household's owner can
 * delete the whole household: every scan, photo, list and catalog item.
 */

export type DeleteFile = (key: string) => Promise<void>;

/** Delete stored scan photos (all, or older than a date) through a household-scoped client. */
export async function deleteScanPhotos(
  db: PrismaClient,
  deleteFile: DeleteFile,
  opts: { olderThan?: Date } = {},
) {
  const photos = await db.scanPhoto.findMany({
    where: { deletedAt: null, ...(opts.olderThan ? { createdAt: { lt: opts.olderThan } } : {}) },
    select: { id: true, url: true },
  });
  for (const p of photos) await deleteFile(p.url);
  if (photos.length === 0) return 0;
  const keys = photos.map((p) => p.url);
  await db.scanPhoto.updateMany({ where: { id: { in: photos.map((p) => p.id) } }, data: { deletedAt: new Date() } });
  await db.pantryItem.updateMany({
    where: { representativePhotoUrl: { in: keys } },
    data: { representativePhotoUrl: null },
  });
  return photos.length;
}

/** Owner only: delete the household and everything in it, photos first. */
export async function deleteHousehold(
  raw: PrismaClient,
  householdId: string,
  userId: string,
  deleteFile: DeleteFile,
) {
  const m = await raw.membership.findUnique({ where: { userId } });
  if (!m || m.householdId !== householdId || m.role !== "OWNER") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Only the household's owner can delete it." });
  }
  const photos = await raw.scanPhoto.findMany({
    where: { deletedAt: null, scan: { householdId } },
    select: { url: true },
  });
  for (const p of photos) await deleteFile(p.url);
  await raw.household.delete({ where: { id: householdId } });
  return { photos: photos.length };
}
