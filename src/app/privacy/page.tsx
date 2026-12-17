import { env } from "~/env";

export const metadata = { title: "Privacy · Pantry Scanner" };

/**
 * DRAFT. Written to match what the code does today; the operator must review
 * it, fill in who they are and how to reach them, and get it checked before
 * opening sign-ups.
 */
export default function PrivacyPage() {
  const days = env.PHOTO_RETENTION_DAYS;
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-10 leading-relaxed">
      <h1 className="text-3xl font-bold">Privacy</h1>
      <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">Draft: not yet reviewed.</p>

      <h2 className="text-xl font-bold">What we keep</h2>
      <ul className="list-disc pl-6">
        <li>Your name and email from your sign-in, and which household you belong to.</li>
        <li>The photos you take of your pantry, fridge and cupboards.</li>
        <li>What the app found in them, your catalog, stores, shopping lists and what you bought.</li>
        <li>If you add your own Anthropic API key: the key, encrypted, and its last four characters.</li>
      </ul>

      <h2 className="text-xl font-bold">Who sees it</h2>
      <p>
        Everyone in your household sees your household's photos, catalog and lists. Nobody outside it does.
        Photos are sent to Anthropic to recognise the items in them; Anthropic's commercial terms say it does
        not train its models on that data. We don't sell your data or show you ads.
      </p>
      <p>
        When you choose to order, the app opens the store's website with the items you picked. The store sees
        that order as it would any other; you check out on their site, and we never see your payment details.
      </p>

      <h2 className="text-xl font-bold">How long</h2>
      <p>
        {days
          ? `Photos are deleted ${days} days after you finish reviewing a scan.`
          : "Photos are kept until you delete them."}{" "}
        In Settings → Privacy you can delete all photos at any time. A household's owner can delete the
        household, which removes its photos, catalog, lists and history for everyone in it.
      </p>

      <h2 className="text-xl font-bold">Questions</h2>
      <p>Contact the person who runs this app.</p>
    </main>
  );
}
