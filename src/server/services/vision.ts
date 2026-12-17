import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { env } from "~/env";

import { type DetectResult, type PhotoInput, detectWithModel, friendlyError } from "./vision-core";

export type { DetectResult, PhotoInput } from "./vision-core";

let serverClient: Anthropic | undefined;
function getClient(apiKey: string | null) {
  // A household's own key gets its own client; the server key's is shared.
  if (apiKey) return new Anthropic({ apiKey });
  serverClient ??= new Anthropic();
  return serverClient;
}

/**
 * VISION_MODEL="fake" (development only) returns canned items so the scan flow
 * can be tried, and tested end to end, without an API key. The first scan finds
 * three items, one flagged for review. Once the catalog has items, it plays a
 * later week: the cereal is still there, ketchup is new, the rest has gone.
 */
function fakeDetect(photo: PhotoInput, known: readonly string[]): DetectResult {
  const box = { xMin: 100, yMin: 100, xMax: 400, yMax: 600 };
  const item = (name: string, confidence: number) => ({
    photoIndex: photo.index,
    fingerprint: name.toLowerCase(),
    name,
    brand: name.split(" ")[0] ?? null,
    category: null,
    confidence,
    boundingBox: box,
  });
  const detections =
    known.length > 0
      ? [item("Cheerios Original", 0.9), item("Heinz Ketchup", 0.88)]
      : photo.index === 0
        ? [item("Jif Creamy Peanut Butter", 0.95), item("Cheerios Original", 0.92), item("Barilla Spaghetti", 0.78)]
        : [item("Cheerios Original", 0.9)];
  return { detections, usage: { model: "fake", inputTokens: 1500, outputTokens: 300 } };
}

/**
 * The app's vision call with the configured model, on the household's own
 * Anthropic key when it has one, else the server's.
 */
export function visionDetector(apiKey: string | null) {
  return async (photo: PhotoInput, knownFingerprints: readonly string[]): Promise<DetectResult> => {
    if (env.VISION_MODEL === "fake" && env.NODE_ENV !== "production") return fakeDetect(photo, knownFingerprints);
    if (!apiKey && !env.ANTHROPIC_API_KEY) {
      throw new Error("Item recognition isn't set up: ANTHROPIC_API_KEY is missing on the server.");
    }
    try {
      return await detectWithModel(getClient(apiKey), env.VISION_MODEL, photo, knownFingerprints);
    } catch (err) {
      throw friendlyError(err, apiKey ? "your" : "the server's");
    }
  };
}

/** Check a key works before saving it: one free models lookup, no tokens. */
export async function checkAnthropicKey(apiKey: string) {
  if (env.VISION_MODEL === "fake" && env.NODE_ENV !== "production") return;
  try {
    await new Anthropic({ apiKey }).models.retrieve(env.VISION_MODEL);
  } catch (err) {
    throw friendlyError(err, "that");
  }
}
