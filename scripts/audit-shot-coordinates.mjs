#!/usr/bin/env node
// Offline audit of ESPN shot coordinates for the player page (plan §4, Phase 0).
//
//   node scripts/audit-shot-coordinates.mjs [--verbose]
//
// Reads tests/fixtures/replay/*.json (ESPN summaries, see manifest.json).
// Never fetches. Classification comes from normalizeGame; coordinates come
// from the raw summary.plays[] joined by sourcePlayId. Reports:
//   1. FGA/FGM per player vs the box score FG line
//   2. usable coordinate share and sentinel values
//   3. basket offset fit from "N-foot" play text, with residuals
//   4. 3PA/2PA vs the arc
//   5. home vs away, 1st vs 2nd half (side-flip check)
//   6. ESPN shot-chart spot-check (manual; prints candidate shots)

import { readFileSync } from "node:fs";
import { normalizeGame } from "../lib/replay/normalize.js";
import { EVENT_KINDS } from "../lib/replay/types.js";
import { BASKET, isSentinel, toCourtFeet } from "../lib/player/coords.js";

const verbose = process.argv.includes("--verbose");
const dir = new URL("../tests/fixtures/replay/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", dir), "utf8"));
const ids = Object.keys(manifest.fixtures);

const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "-");
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
const stats = (arr) => {
  if (!arr.length) return { n: 0 };
  const s = [...arr].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / s.length);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, mean, sd, min: s[0], p50: q(0.5), p90: q(0.9), p99: q(0.99), max: s[s.length - 1] };
};
const showStats = (label, st) =>
  console.log(
    `  ${label}: n=${st.n} mean=${fmt(st.mean)} sd=${fmt(st.sd)} min=${fmt(st.min)} p50=${fmt(st.p50)} p90=${fmt(st.p90)} p99=${fmt(st.p99)} max=${fmt(st.max)}`,
  );

// ---- Collect ----------------------------------------------------------------

const shots = []; // one row per normalized FIELD_GOAL event
const fgMismatches = [];
let boxTotals = { fga: 0, fgm: 0 };
let pbpTotals = { fga: 0, fgm: 0 };
const rawCoordValues = new Map();
const outOfRange = [];

for (const id of ids) {
  const summary = JSON.parse(readFileSync(new URL(manifest.fixtures[id].file, dir), "utf8"));
  const n = normalizeGame(summary);
  const homeId = n.teams?.home?.id;
  const names = Object.fromEntries((n.players ?? []).map((p) => [p.id, p.name]));

  // Raw plays by id; >1 distinct payload => ambiguous.
  const raw = new Map();
  for (const p of summary.plays ?? []) {
    const k = String(p.id);
    const list = raw.get(k) ?? [];
    if (!list.some((q) => JSON.stringify(q) === JSON.stringify(p))) list.push(p);
    raw.set(k, list);
    if (p.shootingPlay && p.coordinate && isSentinel(p.coordinate)) {
      const key = `${p.coordinate.x},${p.coordinate.y}`;
      rawCoordValues.set(key, (rawCoordValues.get(key) ?? 0) + 1);
    }
  }

  // Box score FG line.
  const box = {};
  for (const g of summary.boxscore?.players ?? []) {
    const st = g.statistics?.[0];
    const i = (st?.labels ?? st?.names ?? []).indexOf("FG");
    for (const a of st?.athletes ?? []) {
      const [m, att] = String(a.stats?.[i] ?? "").split("-").map(Number);
      if (Number.isFinite(att)) box[String(a.athlete.id)] = { fgm: m, fga: att };
    }
  }

  const pbp = {};
  for (const e of n.events) {
    if (e.kind !== EVENT_KINDS.FIELD_GOAL) continue;
    const shooter = e.roles?.shooter ?? null;
    const plays = raw.get(String(e.sourcePlayId)) ?? [];
    const ambiguous = plays.length !== 1;
    const coordinate = plays.length === 1 ? plays[0].coordinate : null;
    const court = ambiguous ? null : toCourtFeet(coordinate);
    if (!ambiguous && coordinate && !isSentinel(coordinate) && !court) outOfRange.push({ id, playId: e.sourcePlayId, coordinate, text: e.text });
    const m = /(\d+)-foot/.exec(e.text ?? "");
    shots.push({
      gameId: id,
      playId: e.sourcePlayId,
      shooter,
      home: e.teamId === homeId,
      period: e.period,
      made: e.detail.made,
      value: e.detail.attemptValue,
      heave: e.detail.heave,
      blocked: e.detail.blocked,
      text: e.text,
      ambiguous,
      coordinate,
      court,
      statedFt: m ? Number(m[1]) : null,
    });
    if (shooter) {
      const r = (pbp[shooter] ??= { fga: 0, fgm: 0 });
      r.fga += 1;
      if (e.detail.made) r.fgm += 1;
    }
  }

  for (const pid of new Set([...Object.keys(box), ...Object.keys(pbp)])) {
    const b = box[pid] ?? { fga: 0, fgm: 0 };
    const p = pbp[pid] ?? { fga: 0, fgm: 0 };
    boxTotals.fga += b.fga;
    boxTotals.fgm += b.fgm;
    pbpTotals.fga += p.fga;
    pbpTotals.fgm += p.fgm;
    if (b.fga !== p.fga || b.fgm !== p.fgm) fgMismatches.push({ id, pid, name: names[pid] ?? "?", box: b, pbp: p });
  }
  const noShooter = n.events.filter((e) => e.kind === EVENT_KINDS.FIELD_GOAL && !e.roles?.shooter).length;
  if (noShooter) console.log(`[${id}] ${noShooter} field goals without a verified shooter`);
}

// ---- 1. FG reconciliation ---------------------------------------------------

console.log("\n== 1. FGA/FGM per player vs box score ==");
console.log(`  totals box ${boxTotals.fgm}/${boxTotals.fga}  pbp ${pbpTotals.fgm}/${pbpTotals.fga}`);
console.log(`  mismatches: ${fgMismatches.length}`);
for (const m of fgMismatches)
  console.log(`  ${m.id} ${m.pid} ${m.name}: box ${m.box.fgm}-${m.box.fga} pbp ${m.pbp.fgm}-${m.pbp.fga}`);

// Missed heaves are the suspected cause: re-reconcile without them.
const heaveMisses = {};
for (const s of shots) if (s.heave && !s.made && s.shooter) heaveMisses[`${s.gameId}:${s.shooter}`] = (heaveMisses[`${s.gameId}:${s.shooter}`] ?? 0) + 1;
const unexplained = fgMismatches.filter((m) => m.box.fgm !== m.pbp.fgm || m.pbp.fga - m.box.fga !== (heaveMisses[`${m.id}:${m.pid}`] ?? 0));
const heaveMissTotal = Object.values(heaveMisses).reduce((a, b) => a + b, 0);
console.log(`  missed heaves: ${heaveMissTotal}; mismatches not explained by missed heaves: ${unexplained.length}`);
for (const m of unexplained) console.log(`    UNEXPLAINED ${m.id} ${m.pid} ${m.name}`);
console.log(`  allowlist: ${JSON.stringify(fgMismatches.map((m) => [m.id, m.pid]))}`);

// ---- 2. Usable share --------------------------------------------------------

console.log("\n== 2. Usable coordinates ==");
const usable = shots.filter((s) => s.court);
const sentinel = shots.filter((s) => s.coordinate && isSentinel(s.coordinate));
const missing = shots.filter((s) => !s.ambiguous && !s.coordinate);
const amb = shots.filter((s) => s.ambiguous);
console.log(`  FGA ${shots.length}; usable ${usable.length} (${pct(usable.length, shots.length)})`);
console.log(`  sentinel ${sentinel.length}, missing ${missing.length}, ambiguous ${amb.length}, out of range ${outOfRange.length}`);
console.log(`  sentinel values on shooting plays: ${JSON.stringify(Object.fromEntries(rawCoordValues))}`);
for (const o of outOfRange) console.log(`  out of range ${o.id} ${o.playId} ${JSON.stringify(o.coordinate)} "${o.text}"`);
const rawX = stats(shots.filter((s) => s.coordinate && !isSentinel(s.coordinate)).map((s) => s.coordinate.x));
const rawY = stats(shots.filter((s) => s.coordinate && !isSentinel(s.coordinate)).map((s) => s.coordinate.y));
showStats("raw x", rawX);
showStats("raw y", rawY);
const heaves = shots.filter((s) => s.heave);
console.log(`  heaves ${heaves.length}: ${heaves.map((s) => JSON.stringify(s.coordinate)).join(" ")}`);

// ---- 3. Basket offset fit ---------------------------------------------------

console.log("\n== 3. Basket fit vs stated distance ==");
const withDist = shots.filter((s) => s.coordinate && !isSentinel(s.coordinate) && !s.ambiguous && s.statedFt != null);
const distAt = (s, cx, cy) => Math.hypot(s.coordinate.x - cx, s.coordinate.y - cy);
const sse = (cx, cy) => withDist.reduce((a, s) => a + (distAt(s, cx, cy) - s.statedFt) ** 2, 0);
let best = { cx: 25, cy: 0, e: Infinity };
for (let cx = 23; cx <= 27; cx += 0.05)
  for (let cy = -3; cy <= 6; cy += 0.05) {
    const e = sse(cx, cy);
    if (e < best.e) best = { cx, cy, e };
  }
const bestY = (() => {
  let b = { cy: 0, e: Infinity };
  for (let cy = -3; cy <= 6; cy += 0.05) {
    const e = sse(25, cy);
    if (e < b.e) b = { cy, e };
  }
  return b;
})();
console.log(`  shots with stated distance: ${withDist.length}`);
console.log(`  free fit basket (ESPN frame): x=${fmt(best.cx)} y=${fmt(best.cy)} rmse=${fmt(Math.sqrt(best.e / withDist.length))}`);
console.log(`  fit with x fixed at 25: y=${fmt(bestY.cy)} rmse=${fmt(Math.sqrt(bestY.e / withDist.length))}`);
// ESPN text distances look truncated (floor), so also score each candidate by
// how often floor(distance) reproduces the stated feet, and by the
// half-foot-centred RMSE.
const floorHit = (cy) => withDist.filter((s) => Math.floor(distAt(s, 25, cy)) === s.statedFt).length;
const roundHit = (cy) => withDist.filter((s) => Math.round(distAt(s, 25, cy)) === s.statedFt).length;
const sseFloor = (cy) => withDist.reduce((a, s) => a + (distAt(s, 25, cy) - s.statedFt - 0.5) ** 2, 0);
for (const cy of [-0.5, 0, 0.25, 0.5, 0.8, 1, 1.5, 2])
  console.log(
    `    candidate y=${cy}: rmse=${fmt(Math.sqrt(sse(25, cy) / withDist.length))} floor-rmse=${fmt(Math.sqrt(sseFloor(cy) / withDist.length))} floor-match=${pct(floorHit(cy), withDist.length)} round-match=${pct(roundHit(cy), withDist.length)}`,
  );
console.log(`  raw y minimum over all FGA (baseline check): ${rawY.min}`);
// Residuals using the module's transform (basket at BASKET in court feet).
const res = withDist
  .filter((s) => s.court)
  .map((s) => ({ s, r: Math.hypot(s.court.x - BASKET.x, s.court.y - BASKET.y) - s.statedFt }));
showStats("residual (module transform, ft)", stats(res.map((r) => r.r)));
showStats("|residual|", stats(res.map((r) => Math.abs(r.r))));
const big = res.filter((r) => Math.abs(r.r) > 3);
console.log(`  |residual| > 3 ft: ${big.length}`);
for (const { s, r } of big.slice(0, verbose ? Infinity : 15))
  console.log(`    ${s.gameId} ${s.playId} ${JSON.stringify(s.coordinate)} r=${fmt(r, 1)} "${s.text}"`);
// Residual by stated distance bucket (rounding of integer coords dominates near the rim).
for (const [lo, hi] of [[0, 4], [5, 14], [15, 22], [23, 30], [31, 99]]) {
  const b = res.filter(({ s }) => s.statedFt >= lo && s.statedFt <= hi).map((x) => x.r);
  showStats(`residual stated ${lo}-${hi}ft`, stats(b));
}

// ---- 4. Arc sanity ----------------------------------------------------------

console.log("\n== 4. Three-point arc ==");
const dist = (s) => Math.hypot(s.court.x - BASKET.x, s.court.y - BASKET.y);
const threesInside = usable.filter((s) => s.value === 3 && dist(s) < 22);
const twosOutside = usable.filter((s) => s.value === 2 && dist(s) > 23.75 && s.court.y > 14);
const twosCorner = usable.filter((s) => s.value === 2 && s.court.y <= 14 && (s.court.x < 3 || s.court.x > 47));
console.log(`  3PA ${usable.filter((s) => s.value === 3).length}, inside 22 ft: ${threesInside.length}`);
for (const s of threesInside) console.log(`    ${s.gameId} ${s.playId} ${JSON.stringify(s.coordinate)} d=${fmt(dist(s), 1)} "${s.text}"`);
console.log(`  2PA ${usable.filter((s) => s.value === 2).length}, outside 23.75 ft above the break: ${twosOutside.length}`);
for (const s of twosOutside) console.log(`    ${s.gameId} ${s.playId} ${JSON.stringify(s.coordinate)} d=${fmt(dist(s), 1)} "${s.text}"`);
console.log(`  2PA in the corner lane (x<3 or x>47, y<=14): ${twosCorner.length}`);
for (const s of twosCorner) console.log(`    ${s.gameId} ${s.playId} ${JSON.stringify(s.coordinate)} "${s.text}"`);
showStats("3PA distance", stats(usable.filter((s) => s.value === 3 && !s.heave).map(dist)));

// ---- 5. Side flip -----------------------------------------------------------

console.log("\n== 5. Side flip (home/away, half) ==");
const groups = {
  "home H1": (s) => s.home && s.period <= 2,
  "home H2": (s) => s.home && s.period >= 3,
  "away H1": (s) => !s.home && s.period <= 2,
  "away H2": (s) => !s.home && s.period >= 3,
};
const nonHeave = shots.filter((s) => s.coordinate && !isSentinel(s.coordinate) && !s.ambiguous && !s.heave);
for (const [label, f] of Object.entries(groups)) {
  const g = nonHeave.filter(f);
  const y = stats(g.map((s) => s.coordinate.y));
  const x = stats(g.map((s) => s.coordinate.x));
  const far = g.filter((s) => s.coordinate.y > 47).length;
  console.log(`  ${label}: n=${g.length} mean x=${fmt(x.mean)} mean y=${fmt(y.mean)} max y=${fmt(y.max)} y>47: ${far}`);
}
for (const id of ids) {
  const g = nonHeave.filter((s) => s.gameId === id);
  const per = [1, 2, 3, 4].map((p) => fmt(stats(g.filter((s) => s.period === p).map((s) => s.coordinate.y)).mean, 1));
  console.log(`    ${id} mean y by Q: ${per.join(" ")}`);
}
// Stated-distance residual per group: a flip would show as large residuals in one group only.
for (const [label, f] of Object.entries(groups))
  showStats(`|residual| ${label}`, stats(res.filter(({ s }) => f(s)).map((r) => Math.abs(r.r))));

// ---- 6. Shot chart spot-check ----------------------------------------------

console.log("\n== 6. ESPN shot chart spot-check (manual) ==");
console.log("  Fixtures carry no rendered shot chart. Compare these against espn.com/nba/game/_/gameId/<id> (Shot Chart tab):");
const spot = usable.filter((s) => s.gameId === ids[0] && s.statedFt != null).slice(0, 5);
for (const s of spot)
  console.log(`    ${s.gameId} P${s.period} ${s.playId} espn ${JSON.stringify(s.coordinate)} -> court (${s.court.x}, ${s.court.y}) "${s.text}"`);
