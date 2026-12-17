"use client";

import { useRouter } from "next/navigation";

import { ErrorNote } from "~/app/_components/ui";
import { api } from "~/trpc/react";

import { Section } from "./section";

export function PrivacySection() {
  const router = useRouter();
  const utils = api.useUtils();
  const status = api.billing.status.useQuery();
  const household = api.household.current.useQuery();
  const deletePhotos = api.billing.deletePhotos.useMutation({ onSuccess: () => utils.billing.status.invalidate() });
  const deleteHousehold = api.billing.deleteHousehold.useMutation({
    onSuccess: () => router.replace("/welcome"),
  });
  const s = status.data;
  const h = household.data;
  if (!s || !h) return null;

  return (
    <Section
      title="Privacy"
      hint={
        s.retentionDays
          ? `Kitchen photos are deleted ${s.retentionDays} days after a scan is finished.`
          : "Kitchen photos are kept until you delete them."
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span>
          {s.storedPhotos} photo{s.storedPhotos === 1 ? "" : "s"} stored
        </span>
        <button
          className="text-sm font-semibold text-danger disabled:opacity-40"
          disabled={!s.storedPhotos || deletePhotos.isPending}
          onClick={() =>
            confirm("Delete every kitchen photo? Your catalog and lists stay as they are.") && deletePhotos.mutate()
          }
        >
          Delete all photos
        </button>
      </div>
      {h.isOwner && (
        <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
          <span className="text-sm text-muted">Delete {h.name} and everything in it, for everyone.</span>
          <button
            className="shrink-0 text-sm font-semibold text-danger"
            onClick={() => {
              const typed = prompt(`This can't be undone. Type ${h.name} to delete it.`);
              if (typed) deleteHousehold.mutate({ confirmName: typed });
            }}
          >
            Delete household
          </button>
        </div>
      )}
      {deleteHousehold.error && <ErrorNote>{deleteHousehold.error.message}</ErrorNote>}
      <a className="text-sm font-semibold text-brand" href="/privacy">
        Read the privacy policy
      </a>
    </Section>
  );
}
