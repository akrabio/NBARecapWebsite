#!/usr/bin/env node
// xFG drift check and season offset (docs/xfg-model-plan.md §10). Run monthly.
//
//   node scripts/xfg/fetch-corpus.mjs --season 2026-27     # pick up new games first
//   node scripts/xfg/drift.mjs --season 2026-27 [--write]
//
// Scores every game of the season on disk with the committed model (no
// offset), compares mean xFG with actual FG%, overall and per zone, and fits
// the one logit offset that makes the season's mean xFG equal its FG%. With
// --write it stores that offset in lib/xfg/model.json under
// seasonOffsets[season], so xFG is measured against this season's shooting.
//
// If a single zone is off by much more than the rest after the offset, the
// offset isn't enough (rule change or an ESPN coordinate change): retrain.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractShots, vectorize } from "../../lib/xfg/features.js";
import { assertCompatible, predictRaw } from "../../lib/xfg/score.js";
import { DATA, ROOT, readGz } from "./espn.mjs";

const MODEL = join(ROOT, "lib", "xfg", "model.json");
const MIN_SHOTS = 5000;

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const season = arg("season");
if (!season) {
  console.error("usage: drift.mjs --season 2026-27 [--write]");
  process.exit(1);
}
const write = process.argv.includes("--write");

const model = JSON.parse(readFileSync(MODEL, "utf8"));
assertCompatible(model);
if (model.calibration) throw new Error("model has a calibration layer; fit the offset in Python instead (export.py)");

const dir = join(DATA, "raw", season);
const rows = [];
let lastDate = "";
for (const f of readdirSync(dir).filter((f) => f.endsWith(".json.gz"))) {
  for (const r of extractShots(readGz(join(dir, f))).shots) {
    if (r.heave) continue;
    const zone = ["rim", "paint", "mid", "corner3", "ab3"].find((z) => r[`zone_${z}`]);
    const p = predictRaw(vectorize(r, model.features, model.typeIds), model);
    rows.push({ z: Math.log(p / (1 - p)), made: r.made, zone });
    if (r.date > lastDate) lastDate = r.date;
  }
}
if (rows.length < MIN_SHOTS) {
  console.log(`${season}: only ${rows.length} shots on disk; need ${MIN_SHOTS} before fitting an offset`);
  process.exit(0);
}

const sig = (z) => 1 / (1 + Math.exp(-z));
const meanP = (list, b) => list.reduce((a, r) => a + sig(r.z + b), 0) / list.length;
const fg = (list) => list.reduce((a, r) => a + r.made, 0) / list.length;

// Bisection: mean(sigmoid(z + b)) is increasing in b.
const target = fg(rows);
let lo = -1;
let hi = 1;
for (let i = 0; i < 60; i++) {
  const mid = (lo + hi) / 2;
  if (meanP(rows, mid) < target) lo = mid;
  else hi = mid;
}
const offset = Math.round(((lo + hi) / 2) * 1e6) / 1e6;
const current = model.seasonOffsets?.[season]?.logit ?? 0;

const pp = (v) => `${v >= 0 ? "+" : ""}${(100 * v).toFixed(2)} pp`;
console.log(`${season}: ${rows.length.toLocaleString()} shots through ${lastDate}, FG% ${(100 * target).toFixed(2)}`);
console.log(`  no offset:      mean xFG ${(100 * meanP(rows, 0)).toFixed(2)}  (actual ${pp(target - meanP(rows, 0))})`);
console.log(`  stored offset:  ${current}  (actual ${pp(target - meanP(rows, current))})`);
console.log(`  fitted offset:  ${offset}`);
console.log("  per zone, after the fitted offset (actual - xFG):");
for (const z of ["rim", "paint", "mid", "corner3", "ab3"]) {
  const g = rows.filter((r) => r.zone === z);
  console.log(`    ${z.padEnd(8)} n=${String(g.length).padStart(6)}  ${pp(fg(g) - meanP(g, offset))}`);
}

if (write) {
  model.seasonOffsets = { ...model.seasonOffsets, [season]: { logit: offset, through: lastDate, shots: rows.length } };
  writeFileSync(MODEL, JSON.stringify(model) + "\n");
  console.log(`wrote seasonOffsets["${season}"] to ${MODEL}`);
} else console.log("dry run; pass --write to store the fitted offset");
