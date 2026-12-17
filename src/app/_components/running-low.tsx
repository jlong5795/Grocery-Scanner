"use client";

import { api } from "~/trpc/react";

import { Button, Card } from "./ui";

function dueText(dueInDays: number) {
  if (dueInDays < -1) return `usually out ${-dueInDays} days ago`;
  if (dueInDays <= 0) return "usually out about now";
  if (dueInDays === 1) return "usually out tomorrow";
  return `usually out in ${dueInDays} days`;
}

/** Home screen: items the household rebuys on a pattern and is about to run out of. */
export function RunningLow() {
  const utils = api.useUtils();
  const suggestions = api.pantryItem.rebuySuggestions.useQuery();
  const refresh = async () => {
    await Promise.all([utils.pantryItem.rebuySuggestions.invalidate(), utils.groceryList.getOpen.invalidate()]);
  };
  const add = api.groceryList.addItem.useMutation({ onSuccess: refresh });
  const snooze = api.pantryItem.snoozeRebuy.useMutation({ onSuccess: refresh });

  const items = suggestions.data ?? [];
  if (items.length === 0) return null;

  return (
    <Card className="flex flex-col gap-3">
      <div>
        <p className="text-lg font-bold">Running low soon</p>
        <p className="text-sm text-muted">Based on how often you buy them.</p>
      </div>
      <ul className="flex flex-col gap-3">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{i.displayName}</p>
              <p className="text-sm text-muted">
                Every ~{i.intervalDays} days · {dueText(i.dueInDays)}
              </p>
            </div>
            <Button
              disabled={add.isPending}
              onClick={() => add.mutate({ label: i.displayName, sourceItemId: i.id })}
            >
              Add
            </Button>
            <Button variant="ghost" disabled={snooze.isPending} onClick={() => snooze.mutate({ itemId: i.id })}>
              Not yet
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
