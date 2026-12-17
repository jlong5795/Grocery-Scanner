"use client";

import { useState } from "react";

import { Button, Card, EmptyState, ErrorNote, LinkButton, PageHeader, Spinner } from "~/app/_components/ui";
import { type RouterOutputs, api } from "~/trpc/react";

const RETAILER = "walmart" as const;
const STORE = "Walmart";

type Line = RouterOutputs["cart"]["preview"]["lines"][number];

/**
 * Phase 2: fill a Walmart cart from the open list. The app never places the
 * order: it opens the store with the items in the cart, and the shopper
 * reviews and checks out there.
 */
export default function CartPage() {
  const utils = api.useUtils();
  const preview = api.cart.preview.useQuery({ retailer: RETAILER });
  const pending = api.cart.pending.useQuery({ retailer: RETAILER });
  const stats = api.cart.stats.useQuery();
  const refresh = () =>
    Promise.all([
      utils.cart.preview.invalidate(),
      utils.cart.pending.invalidate(),
      utils.cart.stats.invalidate(),
      utils.groceryList.getOpen.invalidate(),
    ]);
  const build = api.cart.build.useMutation({
    onSuccess: async (handoff) => {
      window.open(handoff.url, "_blank", "noopener");
      await refresh();
    },
  });
  const confirm = api.cart.confirm.useMutation({ onSuccess: refresh });

  if (preview.isLoading) return <div className="p-6"><Spinner label="Loading list…" /></div>;
  const lines = preview.data?.lines ?? [];
  const linked = lines.filter((l) => l.product);

  return (
    <main className="flex flex-col gap-3 pb-40">
      <PageHeader title={`${STORE} cart`} action={<LinkButton variant="ghost" href="/list">List</LinkButton>} />

      <p className="px-4 text-muted">
        Link each item to a {STORE} product once; it&apos;s remembered. Then open {STORE} with everything in your cart,
        check it, and check out there.
      </p>

      {pending.data && (
        <div className="px-4">
          <Card className="flex flex-col gap-2 border-2 border-brand">
            <p className="font-semibold">Did you check out on {STORE}?</p>
            <p className="text-sm text-muted">
              {pending.data.lineCount} {pending.data.lineCount === 1 ? "item" : "items"} went into the cart. Saying yes checks them off the list. Or wait until it arrives and check your haul from the home screen.
            </p>
            <div className="flex gap-2">
              <Button disabled={confirm.isPending} onClick={() => confirm.mutate({ handoffId: pending.data!.id })}>
                Yes, I placed the order
              </Button>
              <Button variant="secondary" onClick={() => window.open(pending.data!.url, "_blank", "noopener")}>
                Open cart again
              </Button>
            </div>
          </Card>
        </div>
      )}

      {lines.length === 0 ? (
        <EmptyState>Nothing left to buy on the list.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-2 px-4">
          {lines.map((l) => (
            <CartLine key={l.itemId} line={l} onChange={refresh} />
          ))}
        </ul>
      )}

      {stats.data && stats.data.handoffs > 0 && (
        <p className="px-4 text-sm text-muted">
          {stats.data.confirmed} {stats.data.confirmed === 1 ? "order" : "orders"} from the app&apos;s cart ·{" "}
          {stats.data.weeksInARow} {stats.data.weeksInARow === 1 ? "week" : "weeks"} in a row
        </p>
      )}

      <div className="bottom-safe fixed inset-x-0 bottom-16 z-10 mx-auto flex max-w-lg flex-col gap-2 px-4 pb-3">
        {build.error && <ErrorNote>{build.error.message}</ErrorNote>}
        <Button
          size="lg"
          className="w-full shadow-lg"
          disabled={build.isPending || linked.length === 0}
          onClick={() => build.mutate({ retailer: RETAILER })}
        >
          {linked.length === 0
            ? `Link an item to open ${STORE}`
            : `Open ${STORE} with ${linked.length} ${linked.length === 1 ? "item" : "items"}`}
        </Button>
        {linked.length > 0 && linked.length < lines.length && (
          <p className="text-center text-sm text-muted">
            {lines.length - linked.length} not linked: add those on {STORE} yourself, or link them first.
          </p>
        )}
      </div>
    </main>
  );
}

function CartLine({ line, onChange }: { line: Line; onChange: () => Promise<unknown> }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const link = api.cart.link.useMutation({
    onSuccess: async () => {
      setEditing(false);
      setValue("");
      await onChange();
    },
  });
  const unlink = api.cart.unlink.useMutation({ onSuccess: onChange });

  return (
    <li>
      <Card className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-lg font-semibold">
              {line.label}
              {line.quantity > 1 && <span className="font-normal text-muted"> × {line.quantity}</span>}
            </p>
            {line.product ? (
              <a href={line.product.url ?? "#"} target="_blank" rel="noopener" className="text-sm text-brand underline">
                {line.product.title ?? "Linked product"} · #{line.product.externalId}
              </a>
            ) : (
              <p className="text-sm text-warn">Not linked to a product</p>
            )}
            {line.quantityText && line.quantity === 1 && line.quantityText.trim() !== "1" && (
              <p className="text-sm text-muted">You noted &ldquo;{line.quantityText}&rdquo;: 1 goes in the cart.</p>
            )}
          </div>
          {!editing && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              {line.product ? "Change" : "Link"}
            </Button>
          )}
        </div>

        {editing && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              link.mutate({ retailer: RETAILER, itemId: line.itemId, product: value });
            }}
          >
            <a href={line.searchUrl} target="_blank" rel="noopener" className="text-sm font-semibold text-brand underline">
              Search {STORE} for &ldquo;{line.label}&rdquo;
            </a>
            <input
              value={value}
              autoFocus
              onChange={(e) => setValue(e.target.value)}
              placeholder={`Paste the ${STORE} product link`}
              aria-label={`${STORE} product link`}
              className="rounded-xl border border-line px-3 py-2"
            />
            {link.error && <ErrorNote>{link.error.message}</ErrorNote>}
            <div className="flex gap-2">
              <Button type="submit" disabled={link.isPending || !value.trim()}>
                Save
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              {line.product && (
                <Button
                  type="button"
                  variant="ghost"
                  className="ml-auto text-danger"
                  onClick={() => unlink.mutate({ productId: line.product!.id })}
                >
                  Unlink
                </Button>
              )}
            </div>
          </form>
        )}
      </Card>
    </li>
  );
}
