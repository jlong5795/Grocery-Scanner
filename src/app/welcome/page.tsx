import { redirect } from "next/navigation";

import { currentHousehold } from "~/server/householdSession";

import { createHouseholdAction, joinHouseholdAction } from "./actions";

/** First stop for someone signed in without a household: start one, or join with a code. */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const current = await currentHousehold();
  if (!current) redirect("/signin");
  if (current.householdId) redirect("/");
  const { error } = await searchParams;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6 py-10">
      <div>
        <h1 className="text-3xl font-bold">Welcome</h1>
        <p className="mt-2 text-muted">
          Pantry Scanner keeps one catalog and shopping list per household. Start yours, or join the one someone
          invited you to.
        </p>
      </div>

      {error && (
        <p className="rounded-xl bg-warn-soft p-4 text-warn" role="alert">
          {error}
        </p>
      )}

      <form
        className="flex flex-col gap-3 rounded-2xl bg-surface p-4"
        action={createHouseholdAction}
      >
        <label htmlFor="name" className="font-semibold">
          Start a household
        </label>
        <input
          id="name"
          name="name"
          required
          maxLength={80}
          placeholder="e.g. The Smiths"
          className="rounded-xl border border-line px-3 py-3 text-lg"
        />
        <button className="rounded-2xl bg-brand px-6 py-3 text-lg font-semibold text-white">Create</button>
      </form>

      <form
        className="flex flex-col gap-3 rounded-2xl bg-surface p-4"
        action={joinHouseholdAction}
      >
        <label htmlFor="code" className="font-semibold">
          Join with an invite code
        </label>
        <input
          id="code"
          name="code"
          required
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="e.g. KM7Q2-XR4PD"
          className="rounded-xl border border-line px-3 py-3 text-lg tracking-widest"
        />
        <button className="rounded-2xl border border-line px-6 py-3 text-lg font-semibold">Join</button>
      </form>
    </main>
  );
}
