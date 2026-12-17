/**
 * Compare vision models on labelled kitchen photos (phase 1: misses and cost
 * per scan, and whether a cheaper model is good enough).
 *
 *   npm run eval:vision -- <photo dir> [--models claude-opus-5,claude-sonnet-5-5,claude-haiku-5-5]
 *
 * <photo dir> holds .jpg/.png photos and a labels.json naming what is really
 * in each one, as you'd write it on a list:
 *
 *   { "pantry-1.jpg": ["Jif Creamy Peanut Butter", "Cheerios", "Barilla Spaghetti"] }
 *
 * Every model sees the same prompt the app uses, with an empty catalog. Each
 * photo costs one API call per model, billed to ANTHROPIC_API_KEY. Results are
 * printed and written to <photo dir>/eval-<timestamp>.json.
 */
import fs from "node:fs";
import path from "node:path";

import Anthropic from "@anthropic-ai/sdk";

import { costMicros, formatMicros } from "../src/server/domain/cost";
import { MIN_CONFIDENCE } from "../src/server/domain/inventory";
import { type PhotoScore, scorePhoto, totals } from "../src/server/domain/evalScore";
import { detectWithModel } from "../src/server/services/vision-core";

const DEFAULT_MODELS = ["claude-opus-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

function args() {
  const argv = process.argv.slice(2);
  const dir = argv.find((a) => !a.startsWith("--"));
  const i = argv.indexOf("--models");
  const models = i >= 0 ? (argv[i + 1] ?? "").split(",").filter(Boolean) : DEFAULT_MODELS;
  if (!dir) {
    console.error("Usage: npm run eval:vision -- <photo dir> [--models a,b,c]");
    process.exit(1);
  }
  return { dir: path.resolve(dir), models };
}

async function main() {
  const { dir, models } = args();
  const labels = JSON.parse(fs.readFileSync(path.join(dir, "labels.json"), "utf8")) as Record<string, string[]>;
  const photos = Object.keys(labels).map((file, index) => {
    const bytes = fs.readFileSync(path.join(dir, file));
    const mediaType = file.toLowerCase().endsWith(".png") ? ("image/png" as const) : ("image/jpeg" as const);
    return { file, photo: { index, bytes, mediaType } };
  });
  const client = new Anthropic();
  const report: Record<string, unknown> = {};

  for (const model of models) {
    const scores: (PhotoScore & { file: string })[] = [];
    let cost: number | null = 0;
    let failures = 0;
    for (const { file, photo } of photos) {
      try {
        const { detections, usage } = await detectWithModel(client, model, photo, []);
        const c = costMicros(usage);
        cost = cost == null || c == null ? null : cost + c;
        const names = detections.filter((d) => d.confidence >= MIN_CONFIDENCE).map((d) => d.name);
        scores.push({ file, ...scorePhoto(names, labels[file]!) });
      } catch (err) {
        failures++;
        console.error(`  ${model} ${file}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const t = totals(scores);
    const pct = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)}%`);
    console.log(
      `${model}: recall ${pct(t.recall)} (${t.hits}/${t.expected}), precision ${pct(t.precision)}, ` +
        `cost ${formatMicros(cost)} for ${scores.length} photos` +
        (cost != null && scores.length ? ` (${formatMicros(Math.round(cost / scores.length))}/photo)` : "") +
        (failures ? `, ${failures} failed` : ""),
    );
    for (const s of scores) {
      if (s.missed.length) console.log(`    ${s.file} missed: ${s.missed.join(", ")}`);
      if (s.extra.length) console.log(`    ${s.file} extra:  ${s.extra.join(", ")}`);
    }
    report[model] = { ...t, costMicros: cost, failures, photos: scores };
  }

  const out = path.join(dir, `eval-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(`\nWrote ${out}`);
}

void main();
