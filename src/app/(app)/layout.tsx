import { redirect } from "next/navigation";

import { BottomNav } from "~/app/_components/bottom-nav";
import { PushSync } from "~/app/_components/push-sync";
import { currentHousehold } from "~/server/householdSession";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const current = await currentHousehold();
  if (!current) redirect("/signin");
  if (!current.householdId) redirect("/welcome");

  return (
    <div className="pb-nav mx-auto min-h-dvh max-w-lg">
      {children}
      <BottomNav />
      <PushSync />
    </div>
  );
}
