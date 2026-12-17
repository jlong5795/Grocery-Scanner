import "server-only";

import { cache } from "react";

import { env } from "~/env";
import { auth } from "~/server/auth";
import { db } from "~/server/db";
import { householdDb } from "~/server/householdDb";
import { resolveHousehold } from "~/server/services/households";

/**
 * For route handlers and server components: the signed-in user, their
 * household and a client scoped to it. null when signed out or not in a household.
 */
export const currentHousehold = cache(async () => {
  const session = await auth();
  if (!session?.user) return null;
  const householdId = await resolveHousehold(db, session.user, env.HOUSEHOLD_EMAILS);
  if (!householdId) return { session, householdId: null, db: null } as const;
  return { session, householdId, db: householdDb(db, householdId) } as const;
});
