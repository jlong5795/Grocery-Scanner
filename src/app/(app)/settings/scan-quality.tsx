"use client";

import { STORAGE_LABEL } from "~/app/_components/format";
import { formatMicros } from "~/server/domain/cost";
import { api } from "~/trpc/react";

import { Section } from "./section";

/**
 * Phase 1 scorecard. The goal: a weekly scan needs only a few corrections,
 * at a cost per scan we'd be happy to charge for.
 */
export function ScanQualitySection() {
  const quality = api.scan.quality.useQuery();
  const data = quality.data;

  return (
    <Section
      title="Scan quality"
      hint="Corrections are items you rejected or renamed in review, plus items marked missing that you still had."
    >
      {!data || data.rows.length === 0 ? (
        <p className="text-muted">No saved scans yet.</p>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-2 text-center">
            <Stat label="Corrections / scan" value={data.summary.medianCorrections?.toString() ?? "–"} />
            <Stat label="Cost / scan" value={formatMicros(data.summary.medianCostMicros)} />
            <Stat label="Cost / photo" value={formatMicros(data.summary.costPerPhotoMicros)} />
          </dl>
          <p className="text-sm text-muted">Medians over the last {data.summary.scans} scans.</p>
          <ul className="flex flex-col divide-y divide-line">
            {data.rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 py-2">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">
                    {r.kind === "HAUL" ? "Haul" : STORAGE_LABEL[r.storageType]} · {r.finalizedAt?.toLocaleDateString()}
                  </span>
                  <span className={r.corrections > 3 ? "font-semibold text-danger" : ""}>
                    {r.corrections} {r.corrections === 1 ? "correction" : "corrections"}
                  </span>
                </div>
                <span className="text-sm text-muted">
                  {r.photos} {r.photos === 1 ? "photo" : "photos"} · {r.detected} found ({r.flagged} flagged) · {r.rejected} rejected ·{" "}
                  {r.renamed} renamed · {r.stillHad} of {r.flaggedMissing} "missing" still there ·{" "}
                  {formatMicros(r.costMicros)}
                  {r.model ? ` · ${r.model}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-canvas p-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-lg font-bold">{value}</dd>
    </div>
  );
}
