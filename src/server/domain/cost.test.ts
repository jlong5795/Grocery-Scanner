import { describe, expect, it } from "vitest";

import { costMicros, formatMicros } from "./cost";

describe("costMicros", () => {
  it("prices input and output tokens", () => {
    // 2,000 in * $5/M + 500 out * $25/M = $0.0225
    expect(costMicros({ model: "claude-opus-5", inputTokens: 2000, outputTokens: 500 })).toBe(22_500);
  });

  it("bills cache writes at 1.25x and reads at 0.1x", () => {
    expect(
      costMicros({ model: "claude-haiku-5-5", inputTokens: 0, outputTokens: 0, cacheWriteTokens: 1000, cacheReadTokens: 10_000 }),
    ).toBe(Math.round(1250 * 0.1 + 1000 * 0.1));
  });

  it("ignores date suffixes and returns null for unknown models", () => {
    expect(costMicros({ model: "claude-sonnet-5-5-20261101", inputTokens: 1000, outputTokens: 0 })).toBe(2000);
    expect(costMicros({ model: "some-other-model", inputTokens: 1, outputTokens: 1 })).toBeNull();
  });
});

describe("formatMicros", () => {
  it("shows cents under a cent and dollars above", () => {
    expect(formatMicros(5_000)).toBe("0.50¢");
    expect(formatMicros(25_000)).toBe("$0.025");
    expect(formatMicros(1_500_000)).toBe("$1.50");
    expect(formatMicros(null)).toBe("unknown");
  });
});
