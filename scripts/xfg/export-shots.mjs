#!/usr/bin/env node
// xFG Phase 2: corpus -> feature CSV (docs/xfg-model-plan.md §5).
//
//   node scripts/xfg/export-shots.mjs --season 2024-25 [--season 2025-26 ...]
//
// Reads ml/data/raw/{season}/*.json.gz (fetch-corpus.mjs), runs extractShots
// (lib/xfg/features.js, the same code that scores live games) and writes
// ml/data/shots-{season}.csv. The first line is a comment with the feature
// version; train.py refuses a CSV whose version doesn't match.
//
// Also prints the drop counts, the heave make rate, and the shot-type
// leakage check: any type with >= 50 non-heave attempts and a 0% or 100%
// make rate.

import { createWriteStream, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BASE_FEATURES, FEATURE_VERSION, extractShots } from "../../lib/xfg/features.js";
import { DATA, readGz } from "./espn.mjs";

const ID_COLUMNS = ["eventId", "sourcePlayId", "season", "seasonType", "date", "shooterId", "teamId"];
const LABEL_COLUMNS = ["made", "value", "heave"];
const COLUMNS = [...ID_COLUMNS, ...LABEL_COLUMNS, "typeId", ...BASE_FEATURES];

const seasons = process.argv.flatMap((a, i) => (process.argv[i - 1] === "--season" ? [a] : []));
if (!seasons.length) {
  console.error("usage: export-shots.mjs --season 2024-25 [--season ...]");
  process.exit(1);
}

const csvCell = (v) => {
  if (v == null) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

for (const season of seasons) {
  const dir = join(DATA, "raw", season);
  if (!existsSync(dir)) throw new Error(`no corpus at ${dir}; run fetch-corpus.mjs --season ${season}`);
  const files = readdirSync(dir).filter((f) => f.endsWith(".json.gz")).sort();
  const outFile = join(DATA, `shots-${season}.csv`);
  const out = createWriteStream(outFile);
  out.write(`# featureVersion=${FEATURE_VERSION} season=${season} games=${files.length} exportedAt=${new Date().toISOString()}\n`);
  out.write(COLUMNS.join(",") + "\n");

  const issues = {};
  const types = new Map();
  let rows = 0;
  let heaves = 0;
  let heaveMakes = 0;
  let failed = 0;
  for (const f of files) {
    let result;
    try {
      result = extractShots(readGz(join(dir, f)));
    } catch (err) {
      failed++;
      console.error(`  ${f}: ${err.message}`);
      continue;
    }
    for (const [k, v] of Object.entries(result.issues)) issues[k] = (issues[k] ?? 0) + v;
    for (const r of result.shots) {
      out.write(COLUMNS.map((c) => csvCell(r[c])).join(",") + "\n");
      rows++;
      if (r.heave) {
        heaves++;
        heaveMakes += r.made;
        continue;
      }
      const t = types.get(r.typeId) ?? { n: 0, made: 0 };
      t.n++;
      t.made += r.made;
      types.set(r.typeId, t);
    }
  }
  await new Promise((r) => out.end(r));

  const suspicious = [...types].filter(([, t]) => t.n >= 50 && (t.made === 0 || t.made === t.n));
  console.log(
    `${season}: ${files.length} games${failed ? ` (${failed} failed)` : ""}, ${rows} rows -> ${outFile}\n` +
      `  issues ${JSON.stringify(issues)}\n` +
      `  heaves ${heaves}, made ${heaveMakes} (${heaves ? ((100 * heaveMakes) / heaves).toFixed(1) : "-"}%)\n` +
      `  leakage check (>= 50 attempts, 0% or 100%): ${suspicious.length ? suspicious.map(([id, t]) => `${id} ${t.made}/${t.n}`).join(", ") : "none"}`,
  );
}
