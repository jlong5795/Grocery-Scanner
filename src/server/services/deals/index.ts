import { env } from "~/env";

import { flippAdapter } from "./flipp";
import { mockAdapter } from "./mock";
import type { StoreAdapter } from "./types";

export type { StoreAdapter, StoreOffer } from "./types";

/** Resolve a Store.adapterKey to an adapter, or null if the key is unknown. */
export function getAdapter(adapterKey: string): StoreAdapter | null {
  if (adapterKey === "mock" || adapterKey.startsWith("mock:")) return mockAdapter(adapterKey);
  if (adapterKey.startsWith("flipp:")) {
    return flippEnabled() ? flippAdapter(adapterKey, env.HOUSEHOLD_POSTAL_CODE) : null;
  }
  return null;
}

/**
 * Flipp is an unofficial endpoint: fine for a private deployment, not for a
 * product people pay for. On unless sign-ups are open; DEALS_FLIPP overrides.
 */
export function flippEnabled() {
  return env.DEALS_FLIPP ? env.DEALS_FLIPP === "true" : !env.ALLOW_SIGNUPS;
}

export const ADAPTER_HELP =
  'Use "flipp:<store name as it appears on Flipp>" (e.g. "flipp:Kroger"), or "mock" for fake prices while testing.';
