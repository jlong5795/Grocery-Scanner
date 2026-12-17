"use client";

import { useState } from "react";

import { Button, ErrorNote } from "~/app/_components/ui";
import { api } from "~/trpc/react";

import { Section } from "./section";

const REASONS = { GRANT: "Added", PURCHASE: "Bought", SCAN: "Scan", REFUND: "Refund" } as const;

export function BillingSection() {
  const utils = api.useUtils();
  const status = api.billing.status.useQuery();
  const history = api.billing.history.useQuery();
  const refresh = () => utils.billing.invalidate();
  const setKey = api.billing.setKey.useMutation({ onSuccess: () => { setDraft(""); void refresh(); } });
  const removeKey = api.billing.removeKey.useMutation({ onSuccess: refresh });
  const [draft, setDraft] = useState("");
  const s = status.data;
  if (!s) return null;

  const summary = s.exempt
    ? "Scans on this household are covered by the app's own key."
    : s.ownKeyHint
      ? "Scans use your own Anthropic key, so they don't use credits."
      : `${s.balance} scan credit${s.balance === 1 ? "" : "s"} left. Each photo uses one.`;

  return (
    <Section title="Scanning" hint={summary}>
      {s.ownKeyHint ? (
        <div className="flex items-center justify-between gap-2">
          <span>
            Your key <code className="rounded bg-canvas px-1">…{s.ownKeyHint}</code>
          </span>
          <button
            className="text-sm font-semibold text-danger"
            onClick={() => confirm("Stop using your own key? Scans will use credits again.") && removeKey.mutate()}
          >
            Remove
          </button>
        </div>
      ) : s.canStoreKeys ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setKey.mutate({ apiKey: draft.trim() });
          }}
        >
          <label className="text-sm text-muted" htmlFor="api-key">
            Use your own Anthropic API key and pay Anthropic directly. It's checked, then stored encrypted.
          </label>
          <input
            id="api-key"
            type="password"
            autoComplete="off"
            className="rounded-xl border border-line bg-canvas px-3 py-2"
            placeholder="sk-ant-…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="submit" variant="secondary" disabled={!draft.trim() || setKey.isPending}>
            {setKey.isPending ? "Checking…" : "Save key"}
          </Button>
          {setKey.error && <ErrorNote>{setKey.error.message}</ErrorNote>}
        </form>
      ) : (
        <p className="text-sm text-muted">Own keys are off on this server (APP_ENCRYPTION_KEY is not set).</p>
      )}
      {!!history.data?.length && (
        <details className="border-t border-line pt-3">
          <summary className="cursor-pointer text-sm font-semibold">Credit history</summary>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {history.data.map((e) => (
              <li key={e.id} className="flex justify-between gap-2">
                <span>
                  {REASONS[e.reason]}
                  {e.note ? ` · ${e.note}` : ""}
                </span>
                <span className="text-muted">
                  {e.delta > 0 ? `+${e.delta}` : e.delta} · {e.createdAt.toLocaleDateString()}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}
