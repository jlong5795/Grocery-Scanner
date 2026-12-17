import type { PrismaClient } from "../../generated/prisma";

/**
 * A Prisma client that can only see one household's data.
 *
 * Every query on a household-owned model gets the household added to its
 * filter, and every create gets householdId filled in. Child models (photos,
 * detections, list items...) are filtered through their parent. Services take
 * this client exactly as they took the unscoped one, so the scoping lives in
 * one place instead of every query.
 *
 * Prisma's types still ask for householdId on create, so code that creates a
 * household-owned row passes SCOPED_HOUSEHOLD, which this client replaces with
 * the real id. Through an unscoped client that placeholder matches no household
 * and the insert fails, so a forgotten scope can't write data anywhere.
 *
 * What it does not cover: ids passed to relation connects or foreign-key
 * fields (a store id, a catalog item id) are checked by the callers that take
 * them from the client.
 */

/** Placeholder householdId for creates; see above. */
export const SCOPED_HOUSEHOLD = "(household from scoped client)";

/** Models with their own householdId column. */
const OWNED = ["scan", "pantryItem", "groceryList", "store", "storeProduct", "cartHandoff"] as const;

/** Models that belong to a household through a parent, and the filter that says so. */
const CHILDREN = {
  scanPhoto: (h: string) => ({ scan: { householdId: h } }),
  detection: (h: string) => ({ scan: { householdId: h } }),
  missReview: (h: string) => ({ item: { householdId: h } }),
  groceryListItem: (h: string) => ({ list: { householdId: h } }),
  substitutionRequest: (h: string) => ({ groceryItem: { list: { householdId: h } } }),
  dealMatch: (h: string) => ({ store: { householdId: h } }),
  department: (h: string) => ({ store: { householdId: h } }),
} as const;

const WHERE_OPS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "upsert",
]);

type Args = Record<string, unknown> & { where?: object; data?: unknown; create?: object };

export function householdDb(db: PrismaClient, householdId: string): PrismaClient {
  const owned = (operation: string, args: Args) => {
    const a: Args = { ...(args ?? {}) };
    if (WHERE_OPS.has(operation)) a.where = { ...(a.where ?? {}), householdId };
    if (operation === "create") a.data = { ...(a.data as object), householdId };
    if (operation === "createMany" || operation === "createManyAndReturn") {
      const rows = Array.isArray(a.data) ? a.data : [a.data];
      a.data = rows.map((r: object) => ({ ...r, householdId }));
    }
    if (operation === "upsert") a.create = { ...(a.create ?? {}), householdId };
    return a;
  };

  const child = (filter: object) => (operation: string, args: Args) => {
    const a: Args = { ...(args ?? {}) };
    // Creates name their parent by id; callers load that parent through this
    // client first, which is what proves it belongs to the household.
    if (WHERE_OPS.has(operation)) a.where = { ...(a.where ?? {}), ...filter };
    return a;
  };

  const query: Record<string, { $allOperations: (p: { operation: string; args: Args; query: (a: Args) => unknown }) => unknown }> = {};
  for (const model of OWNED) {
    query[model] = { $allOperations: ({ operation, args, query: run }) => run(owned(operation, args)) };
  }
  for (const [model, filter] of Object.entries(CHILDREN)) {
    const scope = child(filter(householdId));
    query[model] = { $allOperations: ({ operation, args, query: run }) => run(scope(operation, args)) };
  }

  // Query extensions don't change any types, so the result is used as a plain client.
  return db.$extends({ query: query as never }) as unknown as PrismaClient;
}
