import { currentHousehold } from "~/server/householdSession";
import { readPhoto } from "~/server/services/storage";

/**
 * Scan photos are private: only members of the household that took them can
 * load them. Keys look like scans/<scanId>/<file>; the scan must be visible
 * through the household-scoped client.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const current = await currentHousehold();
  if (!current) return new Response("Unauthorized", { status: 401 });
  if (!current.db) return new Response("Not found", { status: 404 });

  const { key } = await params;
  const path = key.join("/");
  const photoRow = await current.db.scanPhoto.findFirst({ where: { url: path }, select: { id: true } });
  if (!photoRow) return new Response("Not found", { status: 404 });
  const photo = await readPhoto(path);
  if (!photo) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(photo.bytes), {
    headers: {
      "Content-Type": photo.contentType,
      "Cache-Control": "private, max-age=86400, immutable",
    },
  });
}
