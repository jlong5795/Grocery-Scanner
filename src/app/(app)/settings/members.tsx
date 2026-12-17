"use client";

import { useState } from "react";

import { Button } from "~/app/_components/ui";
import { api } from "~/trpc/react";

import { Section } from "./section";

export function MembersSection() {
  const utils = api.useUtils();
  const household = api.household.current.useQuery();
  const me = api.household.me.useQuery();
  const refresh = () => utils.household.current.invalidate();
  const regenerate = api.household.regenerateInvite.useMutation({ onSuccess: refresh });
  const remove = api.household.removeMember.useMutation({ onSuccess: refresh });
  const [copied, setCopied] = useState(false);
  const h = household.data;
  if (!h) return null;

  const code = h.inviteCode.replace(/(.{5})(?=.)/g, "$1-");

  return (
    <Section title={h.name} hint="Everyone here shares the catalog, stores and shopping list.">
      <ul className="flex flex-col gap-2">
        {h.members.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate">
              {m.user.name ?? m.user.email}
              {m.userId === me.data?.id && <span className="text-muted"> (you)</span>}
            </span>
            {m.role === "OWNER" ? (
              <span className="text-sm text-muted">Owner</span>
            ) : (
              h.isOwner && (
                <button
                  className="text-sm font-semibold text-danger"
                  onClick={() => {
                    if (confirm(`Remove ${m.user.name ?? m.user.email} from ${h.name}?`)) {
                      remove.mutate({ userId: m.userId });
                    }
                  }}
                >
                  Remove
                </button>
              )
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <p className="text-sm text-muted">Invite someone: they sign in, choose “Join”, and enter this code.</p>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-xl bg-canvas px-3 py-2 text-lg font-bold tracking-widest">{code}</code>
          <Button
            variant="secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(h.inviteCode).then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        {h.isOwner && (
          <button
            className="self-start text-sm font-semibold text-muted underline"
            disabled={regenerate.isPending}
            onClick={() => regenerate.mutate()}
          >
            New code (old one stops working)
          </button>
        )}
      </div>
    </Section>
  );
}
