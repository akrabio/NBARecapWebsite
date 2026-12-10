#!/usr/bin/env node
// xFG Phase 1: download a season of ESPN summaries (docs/xfg-model-plan.md §4).
//
//   node scripts/xfg/fetch-corpus.mjs --season 2024-25 [--types 2,3] [--concurrency 2] [--limit N] [--dry-run]
//
// 1. Lists event ids from the scoreboard, one request per day from opening
//    night to the Finals (or yesterday). Keeps final games of the requested
//    season types (2 regular season, 3 playoffs; 5 is the play-in).
// 2. Fetches each summary, keeps header/boxscore/plays/format, and writes it
//    gzipped to ml/data/raw/{season}/{eventId}.json.gz. Existing files are
//    skipped, so runs resume, and rerunning during a season adds new games.
// 3. Each worker waits >= 500 ms between its requests and backs off on 429/5xx.
// 4. Writes ml/data/raw/{season}/manifest.json: every event, fetch time, failures.
//
// Raw ESPN data stays local (ml/data/ is gitignored) and is never committed.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isFinalStatus } from "../../lib/replay/normalize.js";
import { DATA, addDays, fetchSummary, makeFetcher, scoreboard, seasonWindow, writeGz, ymd } from "./espn.mjs";

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const season = arg("season");
if (!season) {
  console.error("usage: fetch-corpus.mjs --season 2024-25 [--types 2,3] [--concurrency 2] [--limit N] [--dry-run]");
  process.exit(1);
}
const types = new Set(arg("types", "2,3").split(",").map(Number));
const concurrency = Math.max(1, Math.min(4, Number(arg("concurrency", 2))));
const limit = Number(arg("limit", Infinity));
const dryRun = process.argv.includes("--dry-run");

const win = seasonWindow(season);
const dir = join(DATA, "raw", season);
const manifestFile = join(dir, "manifest.json");
const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, "utf8")) : { season, events: {} };
const fileFor = (id) => join(dir, `${id}.json.gz`);

// ---- 1. Event ids -----------------------------------------------------------

const listFetch = makeFetcher();
const events = [];
const seen = new Set();
const skippedTypes = {};
for (let d = win.start; d <= win.end; d = addDays(d, 1)) {
  for (const e of await scoreboard(listFetch, d)) {
    if (e.season?.year !== win.year || seen.has(e.id)) continue;
    seen.add(e.id);
    if (!types.has(e.season?.type)) {
      skippedTypes[e.season?.type] = (skippedTypes[e.season?.type] ?? 0) + 1;
      continue;
    }
    if (!isFinalStatus(e.status)) continue;
    events.push({ id: e.id, date: ymd(d), type: e.season.type, name: e.name });
  }
}
const missing = events.filter((e) => !existsSync(fileFor(e.id)));
const todo = missing.slice(0, limit);
console.log(
  `${season}: ${events.length} final games of type ${[...types].join(",")} from ${ymd(win.start)} to ${ymd(win.end)} ` +
    `(${listFetch.requests} scoreboard requests; other types skipped: ${JSON.stringify(skippedTypes)}). ` +
    `${events.length - missing.length} already on disk, ${todo.length} to fetch.`,
);
for (const e of events) manifest.events[e.id] = { ...manifest.events[e.id], ...e };

// ---- 2. Summaries -----------------------------------------------------------

const failures = [];
let done = 0;
const t0 = Date.now();

function check(summary) {
  if (!isFinalStatus(summary.header?.competitions?.[0]?.status?.type)) return "not final";
  if (!Array.isArray(summary.plays) || summary.plays.length < 100) return `only ${summary.plays?.length ?? 0} plays`;
  if (!summary.boxscore?.players?.length) return "no box score";
  return null;
}

async function worker() {
  const fetchJson = makeFetcher({ spacingMs: 500 });
  while (todo.length) {
    const e = todo.shift();
    try {
      const summary = await fetchSummary(fetchJson, e.id);
      const problem = check(summary);
      if (problem) throw new Error(problem);
      writeGz(fileFor(e.id), summary);
      manifest.events[e.id] = { ...manifest.events[e.id], fetchedAt: new Date().toISOString(), plays: summary.plays.length, error: undefined };
    } catch (err) {
      failures.push({ id: e.id, error: err.message });
      manifest.events[e.id] = { ...manifest.events[e.id], error: err.message };
    }
    done++;
    if (done % 25 === 0) {
      const rate = done / ((Date.now() - t0) / 1000);
      console.log(`  ${done} fetched, ${failures.length} failed, ~${Math.round(todo.length / rate / 60)} min left`);
      saveManifest();
    }
  }
}

function saveManifest() {
  if (dryRun) return;
  const onDisk = Object.values(manifest.events).filter((e) => existsSync(fileFor(e.id))).length;
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    manifestFile,
    JSON.stringify({ ...manifest, updatedAt: new Date().toISOString(), onDisk, failures: Object.values(manifest.events).filter((e) => e.error).map((e) => ({ id: e.id, error: e.error })) }, null, 1),
  );
}

if (dryRun) {
  console.log("dry run: nothing fetched");
} else {
  await Promise.all(Array.from({ length: concurrency }, worker));
  saveManifest();
  console.log(`${season}: fetched ${done - failures.length}, failed ${failures.length}, in ${Math.round((Date.now() - t0) / 1000)} s`);
  for (const f of failures) console.log(`  FAILED ${f.id}: ${f.error}`);
}
