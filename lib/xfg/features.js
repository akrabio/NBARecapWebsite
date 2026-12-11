// xFG feature extraction (docs/xfg-model-plan.md §5). Pure, dependency-free
// apart from the replay normalizer and court geometry, browser-safe.
//
// The ONE implementation of the model's inputs: scripts/xfg/export-shots.mjs
// uses it to write the training CSV, and lib/xfg/score.js uses it to score
// live games, so training and serving features can't drift apart.
//
// Every feature comes from the shot's own location and type, or from events
// BEFORE it. Nothing that depends on the outcome is allowed: not the assist,
// the block, scoreValue/scoringPlay, any later event, and not type 282
// ("Heave Jump Shot"), which ESPN only ever puts on misses.

import { normalizeGame, periodStartSec } from "../replay/normalize.js";
import { EVENT_KINDS as K } from "../replay/types.js";
import { BASKET, CORNER3_MAX_Y, LANE, RIM_RADIUS_FT, distanceFromBasket, toCourtFeet } from "../player/coords.js";

/** Bump whenever a feature changes meaning. model.json records the version it was trained on. */
export const FEATURE_VERSION = 2; // 2: rebound-based features measured from the missed shot

/** Heave: at least this far from the basket ... */
export const HEAVE_MIN_FT = 36;
/** ... with at most this much left in the period. See docs/xfg-coverage-audit.md, finding 3. */
export const HEAVE_MAX_SEC_LEFT = 3;

/** Seconds into a possession the clock is treated as having used after an offensive rebound (24 - 14 reset). */
export const OREB_RESET_ELAPSED = 10;
/** secSincePossStart is clipped to this. */
export const MAX_POSS_SEC = 30;
/** secLeftPeriod is capped here: only the end of a period matters. */
export const MAX_SEC_LEFT = 60;
/** Score margin is clipped to +/- this. */
export const MAX_MARGIN = 25;
/**
 * Missed shot to putback, in seconds. Measured from the MISS, not the rebound:
 * ESPN stamps rebounds ~2 s after the miss up to 2025-26 and at the miss's own
 * clock from 2026-27, while the miss -> next shot gap is the same in every
 * season (docs/xfg-coverage-audit.md, finding 7).
 */
export const PUTBACK_MAX_SEC = 5;

export const ZONES = Object.freeze(["rim", "paint", "mid", "corner3", "ab3"]);
export const FAMILIES = Object.freeze([
  "jumper", "pullup", "stepback", "fadeaway", "floater", "hook",
  "layup", "drivingLayup", "dunk", "alleyOop", "tip",
]);
export const POSS_STARTS = Object.freeze(["liveTurnover", "dreb", "oppMake", "deadBall", "periodStart", "unknown"]);

/**
 * Numeric feature columns, in order. `type_*` one-hots are not listed here:
 * the id list is learned from the training corpus and frozen in model.json,
 * so rows carry the raw `typeId` and `vectorize` expands it.
 */
export const BASE_FEATURES = Object.freeze([
  "x", "y", "dist", "angle", "isThree",
  ...ZONES.map((z) => `zone_${z}`),
  ...FAMILIES.map((f) => `fam_${f}`),
  "putback", "secSincePossStart",
  ...POSS_STARTS.map((p) => `possStart_${p}`),
  "secLeftPeriod", "period", "margin", "home",
]);

/** Columns that must never be features (they encode the result). Checked by tests and by train.py. */
export const FORBIDDEN_COLUMNS = Object.freeze(["made", "assisted", "blocked", "scoreValue", "scoringPlay", "points", "andOne", "heave"]);

// ---- Shot family -------------------------------------------------------------

// ESPN type id -> family. Surveyed in docs/xfg-coverage-audit.md (2021-22 to 2026-27).
const FAMILY_BY_TYPE = {
  92: "jumper", 113: "jumper", 122: "jumper", 134: "jumper",
  131: "pullup", 133: "pullup", 146: "pullup",
  132: "stepback", 147: "stepback",
  114: "fadeaway", 121: "fadeaway", 135: "fadeaway", 136: "fadeaway", 137: "fadeaway", 148: "fadeaway",
  130: "floater", 144: "floater", 145: "floater",
  93: "hook", 119: "hook", 120: "hook", 123: "hook", 139: "hook", 140: "hook",
  95: "layup", 109: "layup", 112: "layup", 124: "layup", 127: "layup", 129: "layup", 141: "layup", 142: "layup",
  110: "drivingLayup", 126: "drivingLayup", 128: "drivingLayup",
  96: "dunk", 115: "dunk", 116: "dunk", 117: "dunk", 151: "dunk", 152: "dunk", 153: "dunk",
  111: "alleyOop", 118: "alleyOop", 143: "alleyOop", 149: "alleyOop",
  94: "tip", 125: "tip", 138: "tip", 150: "tip",
  282: "jumper", // heave; rows are dropped from training, scored as a constant
};

// Fallback for ids not in the table, checked in order against type.text.
const FAMILY_RULES = [
  [/alley ?oop/i, "alleyOop"],
  [/tip|putback/i, "tip"],
  [/dunk/i, "dunk"],
  [/float/i, "floater"],
  [/hook/i, "hook"],
  [/driving.*(layup|finger roll|reverse)|(layup|finger roll).*driving/i, "drivingLayup"],
  [/layup|finger roll|reverse/i, "layup"],
  [/step ?back/i, "stepback"],
  [/pull ?up/i, "pullup"],
  [/fade ?away|turnaround/i, "fadeaway"],
];

/** Shot family for an ESPN type id / text. Unknown jump-shot-like types are "jumper". */
export function shotFamily(typeId, typeText) {
  const known = FAMILY_BY_TYPE[typeId];
  if (known) return known;
  const rule = FAMILY_RULES.find(([re]) => re.test(String(typeText ?? "")));
  return rule ? rule[1] : "jumper";
}

// ---- Geometry ----------------------------------------------------------------

/** Corner lane or beyond 23.75 ft: a three by position. Used only when ESPN gives no value. */
export function threeByGeometry(loc) {
  if (distanceFromBasket(loc) >= 23.75) return true;
  return loc.y <= CORNER3_MAX_Y && (loc.x <= 3 || loc.x >= 47);
}

export function zoneOf(loc, isThree) {
  if (isThree) return loc.y < CORNER3_MAX_Y ? "corner3" : "ab3";
  if (distanceFromBasket(loc) < RIM_RADIUS_FT) return "rim";
  if (Math.abs(loc.x - BASKET.x) <= LANE.halfWidth && loc.y <= LANE.maxY) return "paint";
  return "mid";
}

/** Degrees from the basket's center line, mirrored: 0 straight on, 90 along the baseline, >90 behind it. */
export function angleOf(loc) {
  return (Math.atan2(Math.abs(loc.x - BASKET.x), loc.y - BASKET.y) * 180) / Math.PI;
}

/** Heave by location and clock, never by type (type 282 is only ever a miss). */
export function isHeave(dist, secLeftPeriod) {
  return dist >= HEAVE_MIN_FT && secLeftPeriod != null && secLeftPeriod <= HEAVE_MAX_SEC_LEFT;
}

// ---- Extraction --------------------------------------------------------------

const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const clip = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** "2024-25" from ESPN's season year (the year the season ends). */
export function seasonKey(year) {
  return Number.isInteger(year) ? `${year - 1}-${String(year).slice(-2)}` : null;
}

// Last free throw of a regular trip ("... free throw 2 of 2"). Technical and
// flagrant free throws don't hand the ball over.
function lastRegularFreeThrow(e) {
  if (e.detail.ftKind !== "regular") return false;
  const m = /free throw (\d+) of (\d+)/i.exec(e.text ?? "");
  return m ? m[1] === m[2] : false;
}

/**
 * One row per field-goal attempt in an ESPN summary.
 *
 * Row = ids (not features) + label + BASE_FEATURES + typeId.
 * Heaves are kept with `heave: 1` so the constant heave rate can be computed;
 * training drops them. Rows that can't be featurized are dropped and counted
 * in `issues` by reason.
 *
 * @param {object} summary ESPN summary (header, boxscore, plays, format)
 * @returns {{ shots: object[], issues: Record<string, number> }}
 */
export function extractShots(summary) {
  const n = normalizeGame(summary);
  const issues = {};
  const drop = (code) => (issues[code] = (issues[code] ?? 0) + 1);
  const shots = [];
  if (!n.teams) {
    drop("no_teams");
    return { shots, issues };
  }

  const comp = summary?.header?.competitions?.[0];
  const seasonYear = summary?.header?.season?.year;
  const meta = {
    eventId: n.espnGameId,
    season: seasonKey(seasonYear),
    seasonType: summary?.header?.season?.type ?? null,
    date: typeof comp?.date === "string" ? comp.date.slice(0, 10) : null,
  };
  const homeId = n.teams.home.id;
  const other = (teamId) => (teamId === homeId ? n.teams.away.id : homeId);

  // Raw plays by id for coordinates (normalized events don't carry them).
  // Ids that occur with different payloads are ambiguous and not used.
  const raw = new Map();
  const ambiguous = new Set();
  for (const p of summary?.plays ?? []) {
    const k = String(p?.id);
    const prev = raw.get(k);
    if (prev && JSON.stringify(prev.coordinate) !== JSON.stringify(p.coordinate)) ambiguous.add(k);
    else raw.set(k, p);
  }

  // Possession state, walked in event order.
  let period = null;
  let possTeam = null;
  let possStartElapsed = null; // gameElapsedSec when the current possession's clock started
  let possKind = "unknown";
  let lastScore = { home: 0, away: 0 };
  let prev = null; // previous event that isn't a substitution / timeout / review
  let lastOreb = null; // { teamId, missElapsed } for the offensive rebound just before a shot

  const gain = (teamId, elapsed, kind) => {
    possTeam = teamId;
    possStartElapsed = elapsed;
    possKind = kind;
  };

  for (const e of n.events) {
    if (e.period != null && e.period !== period) {
      period = e.period;
      gain(null, periodStartSec(period, n.format), "periodStart");
      prev = null;
    }

    if (e.kind === K.FIELD_GOAL) {
      const row = shotRow(e);
      if (row) shots.push(row);
      if (e.detail.made && e.teamId) gain(other(e.teamId), e.gameElapsedSec, "oppMake");
    } else if (e.kind === K.REBOUND && e.teamId) {
      // Rebound clocks moved between seasons; the miss's clock didn't. Anchor on
      // the miss when the rebound directly follows one.
      const missed = prev && (prev.kind === K.FIELD_GOAL || prev.kind === K.FREE_THROW) && !prev.detail.made && prev.gameElapsedSec != null;
      const anchor = missed ? prev.gameElapsedSec : e.gameElapsedSec;
      if (e.detail.offensive) {
        // Same possession: the shot clock resets to 14, the way it started is kept.
        possTeam = e.teamId;
        possStartElapsed = anchor == null ? null : anchor - OREB_RESET_ELAPSED;
      } else gain(e.teamId, anchor, "dreb");
    } else if (e.kind === K.TURNOVER && e.teamId) {
      gain(other(e.teamId), e.gameElapsedSec, e.roles?.stealer ? "liveTurnover" : "deadBall");
    } else if (e.kind === K.FREE_THROW && e.detail.made && e.teamId && lastRegularFreeThrow(e)) {
      gain(other(e.teamId), e.gameElapsedSec, "oppMake");
    } else if (e.kind === K.JUMP_BALL) {
      gain(null, e.gameElapsedSec, "deadBall");
    }

    if (e.scoreAfter?.home != null && e.scoreAfter?.away != null) lastScore = e.scoreAfter;
    if (![K.SUBSTITUTION, K.TIMEOUT, K.REVIEW].includes(e.kind)) {
      const missed = prev && prev.kind === K.FIELD_GOAL && !prev.detail.made && prev.gameElapsedSec != null;
      lastOreb = e.kind === K.REBOUND && e.detail.offensive && missed ? { teamId: e.teamId, missElapsed: prev.gameElapsedSec } : null;
      prev = e;
    }
  }

  function shotRow(e) {
    const p = raw.get(String(e.sourcePlayId));
    if (!p || ambiguous.has(String(e.sourcePlayId))) return void drop("no_raw_play");
    const loc = toCourtFeet(p.coordinate);
    if (!loc) return void drop("no_coordinates");
    if (!e.teamId) return void drop("no_team");
    if (e.clockRemainingSec == null || e.gameElapsedSec == null || e.period == null) return void drop("no_clock");

    const dist = distanceFromBasket(loc);
    const isThree = e.detail.attemptValue != null ? e.detail.attemptValue === 3 : threeByGeometry(loc);
    if (e.detail.attemptValue == null) drop("value_from_geometry"); // counted, not dropped
    const zone = zoneOf(loc, isThree);
    const fam = shotFamily(e.source.typeId, e.source.typeText);

    // Possession clock. A null owner (period start, jump ball) goes to the
    // shooter's team. If the reconstruction says the other team has the ball,
    // an event is missing: how the possession started is "unknown", and the
    // clock runs from the last change we saw.
    const ours = possTeam == null || possTeam === e.teamId;
    const kind = ours ? possKind : "unknown";
    const since = possStartElapsed == null ? MAX_POSS_SEC : clip(e.gameElapsedSec - possStartElapsed, 0, MAX_POSS_SEC);
    if (!ours) drop("possession_mismatch"); // counted, not dropped

    // Directly after the team's own offensive rebound of a missed field goal, soon after the miss.
    const putback = lastOreb != null && lastOreb.teamId === e.teamId && e.gameElapsedSec - lastOreb.missElapsed <= PUTBACK_MAX_SEC;

    const home = e.teamId === homeId;
    const own = home ? lastScore.home : lastScore.away;
    const opp = home ? lastScore.away : lastScore.home;
    const secLeft = e.clockRemainingSec;

    const row = {
      eventId: meta.eventId,
      sourcePlayId: e.sourcePlayId,
      season: meta.season,
      seasonType: meta.seasonType,
      date: meta.date,
      shooterId: e.roles?.shooter ?? null,
      teamId: e.teamId,
      made: e.detail.made ? 1 : 0,
      value: isThree ? 3 : 2,
      heave: isHeave(dist, secLeft) ? 1 : 0,
      typeId: e.source.typeId,
      x: loc.x,
      y: round(loc.y),
      dist: round(dist),
      angle: round(angleOf(loc)),
      isThree: isThree ? 1 : 0,
      putback: putback ? 1 : 0,
      secSincePossStart: round(since, 2),
      secLeftPeriod: round(Math.min(secLeft, MAX_SEC_LEFT), 2),
      period: Math.min(e.period, 5),
      margin: clip(own - opp, -MAX_MARGIN, MAX_MARGIN),
      home: home ? 1 : 0,
    };
    for (const z of ZONES) row[`zone_${z}`] = z === zone ? 1 : 0;
    for (const f of FAMILIES) row[`fam_${f}`] = f === fam ? 1 : 0;
    for (const s of POSS_STARTS) row[`possStart_${s}`] = s === kind ? 1 : 0;
    return row;
  }

  return { shots, issues };
}

/**
 * Model input vector for a row, in `features` order. `type_<id>` columns
 * one-hot the row's typeId against the frozen id list; `type_other` is set
 * when the id isn't in it. Shared by score.js; train.py mirrors it.
 */
export function vectorize(row, features, typeIds) {
  const known = new Set(typeIds);
  return features.map((name) => {
    if (name === "type_other") return known.has(row.typeId) ? 0 : 1;
    if (name.startsWith("type_")) return row.typeId === name.slice(5) ? 1 : 0;
    const v = row[name];
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`feature ${name} is ${v}`);
    return v;
  });
}
