"use server";

import { TRPCError } from "@trpc/server";
import { redirect } from "next/navigation";

import { env } from "~/env";
import { db } from "~/server/db";
import { currentHousehold } from "~/server/householdSession";
import { createHousehold, joinHousehold } from "~/server/services/households";

async function run(fn: (userId: string) => Promise<unknown>) {
  const current = await currentHousehold();
  if (!current) redirect("/signin");
  try {
    await fn(current.session.user.id);
  } catch (err) {
    if (err instanceof TRPCError) redirect(`/welcome?error=${encodeURIComponent(err.message)}`);
    throw err;
  }
  redirect("/");
}

export async function createHouseholdAction(form: FormData) {
  await run((userId) => createHousehold(db, userId, String(form.get("name") ?? ""), env.FREE_SCAN_CREDITS));
}

export async function joinHouseholdAction(form: FormData) {
  await run((userId) => joinHousehold(db, userId, String(form.get("code") ?? "")));
}
