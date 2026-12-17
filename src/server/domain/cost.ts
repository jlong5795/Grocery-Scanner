/**
 * What a vision call costs. Prices are Anthropic first-party list prices in USD
 * per million tokens (checked 2026-12). Unknown models return null rather than
 * a guess, so the quality report can say "cost unknown" instead of lying.
 *
 * Costs are stored as integer micro-dollars (1e-6 USD): a cent is 10,000.
 */

interface Price {
  input: number;
  output: number;
}

export const MODEL_PRICES: Record<string, Price> = {
  "claude-fable-5-2": { input: 8, output: 40 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};

export interface TokenUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Cache writes bill at 1.25x input, reads at 0.1x. */
  cacheWriteTokens?: number;
  cacheReadTokens?: number;
}

/** Strip a date or context suffix ("claude-x-20260101", "claude-x[1m]") to find the price. */
function priceFor(model: string): Price | null {
  const base = model.replace(/\[.*\]$/, "").replace(/-\d{8}$/, "");
  return MODEL_PRICES[base] ?? null;
}

export function costMicros(usage: TokenUsage): number | null {
  const price = priceFor(usage.model);
  if (!price) return null;
  const inputEquivalent =
    usage.inputTokens +
    (usage.cacheWriteTokens ?? 0) * 1.25 +
    (usage.cacheReadTokens ?? 0) * 0.1;
  // $/MTok * tokens / 1e6 = $; * 1e6 = micro-dollars. The two cancel.
  return Math.round(inputEquivalent * price.input + usage.outputTokens * price.output);
}

export function formatMicros(micros: number | null): string {
  if (micros == null) return "unknown";
  const dollars = micros / 1e6;
  if (dollars < 0.01) return `${(micros / 1e4).toFixed(2)}¢`;
  return `$${dollars.toFixed(dollars < 1 ? 3 : 2)}`;
}
