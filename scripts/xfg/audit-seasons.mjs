#!/usr/bin/env node
// xFG Phase 0: per-season coverage audit (docs/xfg-model-plan.md §3).
//
//   node scripts/xfg/audit-seasons.mjs [--games 40] [--seasons 2021-22,2026-27] [--no-write]
//
// Samples N final games per season (regular season + playoffs, spread evenly
// across the calendar), fetches their ESPN summaries, and reports per season:
//   1. valid-coordinate share of FGA (gate >= 99%)
//   2. type id -> text table with counts and make rates
//   3. stated distance vs coordinate distance residuals, plus a basket-y refit
//   4. 3PA / 2PA arc check
//   5. pointsAttempted coverage, and how well a text fallback would label value
//   +  FGA reconciliation against the box score (non-heave)
//
// Summaries are cached gzipped under ml/data/audit/ (or read from the corpus
// in ml/data/raw/), scoreboards under ml/data/scoreboard/, so reruns make no
// requests. Writes docs/xfg-coverage-audit.md unless --no-write.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeGame } from "../../lib/replay/normalize.js";
import { EVENT_KINDS } from "../../lib/replay/types.js";
import { BASKET, isSentinel, toCourtFeet } from "../../lib/player/coords.js";
import { DATA, ROOT, SEASONS, SEASON_TYPES, addDays, fetchSummary, makeFetcher, readGz, scoreboard as getScoreboard, seasonWindow, writeGz, ymd } from "./espn.mjs";

const CACHE = join(DATA, "audit");
const REPORT = join(ROOT, "docs", "xfg-coverage-audit.md");
const SAMPLED_TYPES = new Set([SEASON_TYPES.regular, SEASON_TYPES.playoffs]); // no play-in
const GATE = 0.99;

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const GAMES = Number(arg("games", 40));
const seasonList = arg("seasons", Object.keys(SEASONS).join(",")).split(",");
const write = !process.argv.includes("--no-write");

// ---- Fetching (cached, polite) ---------------------------------------------

const fetchJson = makeFetcher();
const scoreboard = (date) => getScoreboard(fetchJson, date);

// Prefer the full corpus copy if fetch-corpus.mjs already has the game.
async function summary(season, id) {
  for (const file of [join(DATA, "raw", season, `${id}.json.gz`), join(CACHE, season, `${id}.json.gz`)])
    if (existsSync(file)) return readGz(file);
  const data = await fetchSummary(fetchJson, id);
  writeGz(join(CACHE, season, `${id}.json.gz`), data);
  return data;
}

// N dates spread evenly over the window; step forward past empty days
// (All-Star break, off days). One game per date, rotating the pick.
async function sampleGames(key) {
  const s = seasonWindow(key);
  const { start, end } = s;
  const span = Math.round((end - start) / 86400000);
  const picked = new Map();
  for (let i = 0; i < GAMES; i++) {
    const base = addDays(start, Math.round((i * span) / Math.max(1, GAMES - 1)));
    for (let step = 0; step < 6; step++) {
      const date = addDays(base, step);
      if (date > end) break;
      const ok = (await scoreboard(date)).filter(
        (e) => e.season?.year === s.year && SAMPLED_TYPES.has(e.season?.type) && e.status?.completed && !picked.has(e.id),
      );
      if (!ok.length) continue;
      const e = ok[i % ok.length];
      picked.set(e.id, { id: e.id, date: ymd(date), type: e.season.type, name: e.name });
      break;
    }
  }
  return [...picked.values()];
}

// ---- Per-season analysis ---------------------------------------------------

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "-");
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const sd = (a) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((v) => (v - m) ** 2)));
};
const textValue = (t) => (/\bthree point/i.test(t ?? "") ? 3 : 2);

function analyzeSeason(key, games) {
  const shots = [];
  const types = new Map();
  let boxMismatchGames = 0;
  let duplicateIds = 0;
  for (const g of games) {
    const n = normalizeGame(g.summary);
    const raw = new Map();
    for (const p of g.summary.plays ?? []) {
      const k = String(p.id);
      if (raw.has(k)) duplicateIds++;
      else raw.set(k, p);
    }
    let pbpFga = 0;
    for (const e of n.events) {
      if (e.kind !== EVENT_KINDS.FIELD_GOAL) continue;
      const p = raw.get(String(e.sourcePlayId)) ?? {};
      const coord = p.coordinate;
      const court = toCourtFeet(coord);
      const typeId = String(p.type?.id ?? "?");
      const stated = /(\d+)-foot/.exec(e.text ?? "");
      const pa = Number(p.pointsAttempted);
      shots.push({
        gameId: g.id,
        typeId,
        made: e.detail.made,
        heave: e.detail.heave,
        value: e.detail.attemptValue,
        pointsAttempted: pa === 2 || pa === 3 ? pa : null,
        rawPointsAttempted: p.pointsAttempted,
        textValue: textValue(e.text),
        text: e.text,
        sentinel: isSentinel(coord),
        court,
        statedFt: stated ? Number(stated[1]) : null,
      });
      const t = types.get(typeId) ?? { text: p.type?.text ?? "?", n: 0, made: 0 };
      t.n++;
      if (e.detail.made) t.made++;
      types.set(typeId, t);
      if (!(e.detail.heave && !e.detail.made)) pbpFga++;
    }
    let boxFga = 0;
    for (const team of g.summary.boxscore?.players ?? []) {
      const st = team.statistics?.[0];
      const i = (st?.labels ?? st?.names ?? []).indexOf("FG");
      for (const a of st?.athletes ?? []) {
        const att = Number(String(a.stats?.[i] ?? "").split("-")[1]);
        if (Number.isFinite(att)) boxFga += att;
      }
    }
    if (boxFga !== pbpFga) boxMismatchGames++;
  }

  // 1. Coordinates
  const valid = shots.filter((s) => s.court);
  const nonHeave = shots.filter((s) => !s.heave);
  const validNonHeave = nonHeave.filter((s) => s.court);
  const sentinel = shots.filter((s) => s.sentinel).length;

  // 3. Residuals (stated vs coordinate distance)
  const dist = (s) => Math.hypot(s.court.x - BASKET.x, s.court.y - BASKET.y);
  const withDist = valid.filter((s) => s.statedFt != null && !s.heave);
  const res = withDist.map((s) => dist(s) - s.statedFt);
  let fitY = { y: 0, e: Infinity };
  for (let y = -3; y <= 3; y += 0.05) {
    const e = withDist.reduce((a, s) => a + (Math.hypot(s.court.x - 25, s.court.y - BASKET.y - y) - s.statedFt) ** 2, 0);
    if (e < fitY.e) fitY = { y, e };
  }

  // 4. Arc
  const known = valid.filter((s) => s.value != null && !s.heave);
  const threes = known.filter((s) => s.value === 3);
  const twos = known.filter((s) => s.value === 2);
  const threesInside = threes.filter((s) => dist(s) < 22);
  const twosOutside = twos.filter((s) => dist(s) > 23.75 && s.court.y > 14);
  const twosCorner = twos.filter((s) => s.court.y <= 14 && (s.court.x < 3 || s.court.x > 47));

  // 5. Attempt value
  const withPa = shots.filter((s) => s.pointsAttempted != null);
  const unknownValue = shots.filter((s) => s.value == null);
  const knownVal = shots.filter((s) => s.value != null && !s.heave);
  const textAgree = knownVal.filter((s) => s.textValue === s.value).length;
  // Geometry fallback: beyond 22 ft (corner) / 23.75 ft (above the break) => 3.
  const geoValue = (s) => (s.court ? (dist(s) >= 23.75 || (s.court.y <= 14 && (s.court.x <= 3 || s.court.x >= 47)) ? 3 : 2) : null);
  const geoAgree = knownVal.filter((s) => s.court && geoValue(s) === s.value).length;
  const paRawValues = {};
  for (const s of shots) paRawValues[String(s.rawPointsAttempted)] = (paRawValues[String(s.rawPointsAttempted)] ?? 0) + 1;
  // Makes give value via scoreValue; misses rely on text when pointsAttempted is absent.
  const missesNoPa = shots.filter((s) => !s.made && s.pointsAttempted == null);
  const missTextThree = missesNoPa.filter((s) => s.textValue === 3).length;

  return {
    key,
    games: games.length,
    regular: games.filter((g) => g.type === 2).length,
    playoffs: games.filter((g) => g.type === 3).length,
    from: games[0]?.date,
    to: games.at(-1)?.date,
    fga: shots.length,
    heaves: shots.length - nonHeave.length,
    validShare: valid.length / shots.length,
    validNonHeaveShare: validNonHeave.length / nonHeave.length,
    sentinel,
    outOfRange: shots.filter((s) => !s.sentinel && !s.court).length,
    duplicateIds,
    boxMismatchGames,
    types,
    resN: res.length,
    resMean: mean(res),
    resSd: sd(res),
    resBig: res.filter((r) => Math.abs(r) > 3).length,
    fitY: fitY.y,
    threes: threes.length,
    twos: twos.length,
    threesInside: threesInside.length,
    twosOutside: twosOutside.length,
    twosCorner: twosCorner.length,
    paShare: withPa.length / shots.length,
    paRawValues,
    unknownValue: unknownValue.length,
    textAgree: knownVal.length ? textAgree / knownVal.length : NaN,
    geoAgree: knownVal.length ? geoAgree / knownVal.length : NaN,
    knownVal: knownVal.length,
    missesNoPa: missesNoPa.length,
    missTextThree,
    fgPct: shots.filter((s) => s.made && !s.heave).length / nonHeave.length,
  };
}

// ---- Run --------------------------------------------------------------------

const results = [];
for (const key of seasonList) {
  const before = fetchJson.requests;
  const picked = await sampleGames(key);
  const games = [];
  for (const g of picked) {
    try {
      games.push({ ...g, summary: await summary(key, g.id) });
    } catch (err) {
      console.error(`  ${key} ${g.id}: ${err.message}`);
    }
  }
  const r = analyzeSeason(key, games);
  results.push(r);
  console.log(
    `${key}: ${r.games} games (${r.regular} RS, ${r.playoffs} PO) ${r.fga} FGA | coords ${pct(r.validShare * r.fga, r.fga)} | pointsAttempted ${(100 * r.paShare).toFixed(1)}% | resid ${fmt(r.resMean)}±${fmt(r.resSd)} | arc ${r.threesInside}/${r.twosOutside}/${r.twosCorner} | ${fetchJson.requests - before} requests`,
  );
}

// ---- Report -----------------------------------------------------------------

const passes = (r) => r.validShare >= GATE;
const lines = [];
const L = (s = "") => lines.push(s);
L("# xFG coverage audit (Phase 0)");
L();
L(`Generated by \`node scripts/xfg/audit-seasons.mjs\` on ${new Date().toISOString().slice(0, 10)}. Plan: [xfg-model-plan.md](xfg-model-plan.md) §3.`);
L(`Sample: up to ${GAMES} final games per season (regular season and playoffs, no play-in), on dates spread evenly from opening night to the Finals, or to yesterday for the current season.`);
L("Raw summaries are cached under `ml/data/audit/` and are not committed.");
L();
L("## Summary");
L();
L("| season | games (RS/PO) | FGA | valid coords | gate ≥ 99% | pointsAttempted set | unknown value (FGA) | resid mean ± sd (ft) | basket y refit | arc 3s<22 / 2s>23.75 / 2s corner | box FGA mismatch games |");
L("|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of results)
  L(
    `| ${r.key} | ${r.games} (${r.regular}/${r.playoffs}) | ${r.fga} | ${pct(r.validShare * r.fga, r.fga)} | ${passes(r) ? "pass" : "**fail**"} | ${(100 * r.paShare).toFixed(1)}% | ${r.unknownValue} | ${fmt(r.resMean)} ± ${fmt(r.resSd)} | ${fmt(r.fitY)} | ${r.threesInside} / ${r.twosOutside} / ${r.twosCorner} | ${r.boxMismatchGames} |`,
  );
L();
L("- **valid coords**: FGA (heaves included) whose coordinate is not a sentinel and is in bounds after `toCourtFeet`.");
L("- **pointsAttempted set**: FGA where ESPN's `pointsAttempted` is 2 or 3. Without it, `normalizeGame` can only label the value of makes (from `scoreValue`).");
L("- **resid**: coordinate distance minus the stated \"N-foot\" distance. About +0.6 ± 0.5 is the baseline seen in the player-page audit (stated distances are truncated).");
L("- **basket y refit**: least-squares shift of the basket in y (ft) against stated distances. A season far from the others means ESPN's coordinate frame moved.");
L("- **arc**: on FGA with a known value. All three should be 0.");
L("- **box FGA mismatch games**: games where non-heave play-by-play FGA differ from the box score total.");
L();
L("## Attempt value (item 5)");
L();
L("When `pointsAttempted` is missing, a miss needs another way to be labelled 2 or 3. Two fallbacks, scored on non-heave FGA whose value is known (`pointsAttempted`, or `scoreValue` on makes):");
L();
L("| season | raw pointsAttempted values | text rule agrees | geometry rule agrees | misses without pointsAttempted | of those, text says 3 |");
L("|---|---|---|---|---|---|");
for (const r of results)
  L(
    `| ${r.key} | ${Object.entries(r.paRawValues).map(([k, v]) => `${k}: ${v}`).join(", ")} | ${pct(r.textAgree, 1)} | ${pct(r.geoAgree, 1)} | ${r.missesNoPa} | ${r.missTextThree} |`,
  );
L();
L("- **text rule**: 3 if the play text contains \"three point\", else 2.");
L("- **geometry rule**: 3 if ≥ 23.75 ft from the basket, or in the corner lane (x ≤ 3 or x ≥ 47, y ≤ 14), else 2.");
L();
L("## Shot types (item 2)");
L();
L("FGA per `type.id` across the sampled seasons, with the overall make rate. Types with ≥ 20 attempts and a 0% or 100% make rate are flagged for the leakage check in plan §5.");
L();
L(`| id | text | ${results.map((r) => r.key).join(" | ")} | total | FG% | flag |`);
L(`|---|---|${results.map(() => "---").join("|")}|---|---|---|`);
const allTypes = new Map();
for (const r of results)
  for (const [id, t] of r.types) {
    const a = allTypes.get(id) ?? { texts: new Set(), n: 0, made: 0, per: {} };
    a.texts.add(t.text);
    a.n += t.n;
    a.made += t.made;
    a.per[r.key] = t.n;
    allTypes.set(id, a);
  }
for (const [id, a] of [...allTypes].sort((x, y) => y[1].n - x[1].n)) {
  const flag = a.n >= 20 && (a.made === 0 || a.made === a.n) ? "**check**" : "";
  L(`| ${id} | ${[...a.texts].join(" / ")} | ${results.map((r) => a.per[r.key] ?? 0).join(" | ")} | ${a.n} | ${pct(a.made, a.n)} | ${flag} |`);
}
const newIds = results.map((r) => ({ key: r.key, ids: [...r.types.keys()].filter((id) => results.some((o) => o !== r) && results.filter((o) => o.types.has(id)).length === 1) }));
L();
L("Type ids seen in only one season: " + (newIds.filter((x) => x.ids.length).map((x) => `${x.key}: ${x.ids.join(", ")}`).join("; ") || "none") + ".");
L();
L("## Verdict");
L();
const passing = results.filter(passes).map((r) => r.key);
L(`Seasons passing the coordinate gate: ${passing.join(", ") || "none"}.`);
L();

// Anything after the MANUAL marker in an existing report is hand-written and kept.
const MANUAL = "<!-- manual: kept across regenerations -->";
if (write) {
  const old = existsSync(REPORT) ? readFileSync(REPORT, "utf8") : "";
  const kept = old.includes(MANUAL) ? old.slice(old.indexOf(MANUAL)) : `${MANUAL}\n`;
  writeFileSync(REPORT, lines.join("\n") + "\n" + kept);
  console.log(`\nwrote ${REPORT} (${fetchJson.requests} requests this run)`);
} else console.log(lines.join("\n"));
