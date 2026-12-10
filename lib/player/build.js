// Player game payload for the box-score player page (plan §5). Pure: reads an
// ESPN summary, never mutates it, returns plain JSON for a client component.
//
// Sources: the stat line is the box score row (authoritative). Shots, period
// points and stints come from the play-by-play via normalizeGame; coordinates
// are joined from the raw play by sourcePlayId (see
// docs/player-page-shot-coordinates.md).

import { getTeamColors } from "@/utils/teamColors";
import { normalizeGame, gameElapsedSec } from "@/lib/replay/normalize";
import { lineupTimeline } from "@/lib/replay/lineups";
import { EVENT_KINDS as K, REASON_CODES as R } from "@/lib/replay/types";
import { BASKET, CORNER3_MAX_Y, LANE, RIM_RADIUS_FT, distanceFromBasket, toCourtFeet } from "./coords.js";
import { periodLabel, shotTypeLabel } from "./labels.js";
import {
  astToRatio,
  athleteLine,
  didNotPlay,
  effectiveFg,
  gameScore,
  pointsShare,
  teamTotalsLine,
  trueShooting,
  usageRate,
} from "./metrics.js";

/**
 * @typedef {import("./metrics.js").StatLine} StatLine
 *
 * @typedef {Object} PlayerGame
 * @property {string|null} espnGameId
 * @property {boolean} final
 * @property {{ year: number|null, type: number|null }} season  header.season (type 2 = regular, 3 = playoffs)
 * @property {string|null} gameDate  ISO timestamp of tip-off (header competition date)
 * @property {{ id: string, name: string, shortName: string, jersey: string|null, position: string|null,
 *   headshot: string|null, teamId: string, starter: boolean, didNotPlay: boolean }} player
 * @property {{ id: string, abbr: string|null, name: string|null, color: string, side: "home"|"away",
 *   score: number|null, periods: (number|null)[] }} team   color: OKLCH from utils/teamColors
 * @property {{ id: string, abbr: string|null, name: string|null, score: number|null }} opponent
 * @property {StatLine|null} line  box-score row; null when the player did not play
 * @property {{ ts: number|null, efg: number|null, usg: number|null, gmsc: number|null, astTo: number|null,
 *   ptsShare: number|null, paintPts: number|null, assistedPct: number|null, gmscTeamRank: number|null }} advanced
 *   Units: ts, efg, ptsShare, assistedPct are FRACTIONS 0–1 (3 decimals); usg is a PERCENTAGE (1 decimal);
 *   gmsc 1 decimal; astTo 2 decimals. gmscTeamRank: 1 = best Game Score on his team. All null on a DNP.
 * @property {{ period: number, label: string, pts: number, teamPts: number|null }[]} periods  includes OT
 * @property {Shot[]} shots  field-goal attempts in game order, missed heaves included (heave: true)
 * @property {{ key: "rim"|"mid"|"corner3"|"ab3", made: number, att: number }[]} zones
 *   located shots only, missed heaves excluded
 * @property {{ startSec: number, endSec: number, plusMinus: number }[]|null} stints
 *   game-elapsed seconds (OT periods are 300 s); null when lineups are unverified or don't reconcile
 * @property {{ id: string, name: string, headshot: string|null, teamId: string, pts: number|null,
 *   reb: number|null, ast: number|null, gmsc: number|null }[]} others  everyone else who played, gmsc desc
 * @property {{ shotsListed: number, shotsPlotted: number, fgaBox: number|null, mismatch: boolean }} coverage
 *   shotsListed excludes missed heaves (ESPN's box FGA doesn't count them).
 *
 * @typedef {Object} Shot
 * @property {string} playId     ESPN play id
 * @property {number|null} period
 * @property {string|null} clock  display clock ("7:42", "38.2")
 * @property {number|null} clockSec  seconds remaining in the period
 * @property {boolean} made
 * @property {2|3|null} value
 * @property {string} type       ESPN play.type.text ("Driving Layup Shot")
 * @property {string} typeLabel  Hebrew label (lib/player/labels.js)
 * @property {string} text       raw play text
 * @property {number|null} distanceFt  from location, 1 decimal
 * @property {{ id: string, name: string }|null} assister
 * @property {{ id: string, name: string }|null} blocker
 * @property {boolean} heave
 * @property {{ x: number, y: number }|null} location  court feet (coords.js frame); null when unusable/ambiguous
 * @property {boolean} offMap    location beyond MAP_CROP_FT (listed, not plotted)
 */

/** Shot map crop: feet from the baseline the renderer draws. */
export const MAP_CROP_FT = 35;

/** Zone geometry (court feet); defined in coords.js so dependency-free code can share it. */
export { RIM_RADIUS_FT, CORNER3_MAX_Y, LANE };
const ZONE_KEYS = ["rim", "mid", "corner3", "ab3"];

const isNum = (n) => typeof n === "number" && Number.isFinite(n);
const round = (n, digits) => (isNum(n) ? Math.round(n * 10 ** digits) / 10 ** digits : null);
const str = (v) => (v == null || v === "" ? null : String(v));
const intOrNull = (v) => {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) ? n : null;
};

function isoDate(value) {
  const d = new Date(value ?? "");
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function formatClock(sec) {
  if (!isNum(sec)) return null;
  if (sec < 60) return String(round(sec, 1));
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Box rows: [{ teamId, statistics, entry, id, line, gmsc }]. */
function boxRows(summary) {
  const rows = [];
  for (const group of summary?.boxscore?.players ?? []) {
    const teamId = str(group?.team?.id);
    const statistics = group?.statistics?.[0];
    for (const entry of statistics?.athletes ?? []) {
      const id = str(entry?.athlete?.id);
      if (!id) continue;
      const line = athleteLine(statistics, entry);
      rows.push({ teamId, statistics, entry, id, line, gmsc: line ? gameScore(line) : null });
    }
  }
  return rows;
}

/** Team totals for USG%, with ESPN's total turnovers (incl. team TOs) when present. */
function teamLineFor(summary, teamId, statistics) {
  const line = teamTotalsLine(statistics);
  if (!line) return null;
  const team = (summary?.boxscore?.teams ?? []).find((t) => str(t?.team?.id) === teamId);
  const total = (team?.statistics ?? []).find((s) => s?.name === "totalTurnovers");
  const to = intOrNull(total?.displayValue);
  return to == null ? line : { ...line, to };
}

/** Raw plays grouped by id (distinct content only). */
function playsById(plays) {
  const map = new Map();
  for (const p of Array.isArray(plays) ? plays : []) {
    const id = str(p?.id);
    if (!id) continue;
    const list = map.get(id) ?? [];
    const key = JSON.stringify([p.sequenceNumber, p.text, p.clock?.displayValue, p.coordinate]);
    if (!list.some((x) => x.key === key)) list.push({ key, play: p });
    map.set(id, list);
  }
  return map;
}

function zoneOf(shot) {
  const loc = shot.location;
  if (!loc || !shot.value) return null;
  if (shot.value === 3) return loc.y < CORNER3_MAX_Y ? "corner3" : "ab3";
  return distanceFromBasket(loc) < RIM_RADIUS_FT ? "rim" : "mid";
}

const inLane = (loc) => Math.abs(loc.x - BASKET.x) <= LANE.halfWidth && loc.y <= LANE.maxY;

/** Missed heaves are in the play-by-play but not in ESPN's box FGA. */
export const countsInBox = (shot) => !(shot.heave && !shot.made);

// Events that don't move the "time of the foul" anchor for free throws.
const FT_TRANSPARENT = new Set([K.SUBSTITUTION, K.FREE_THROW, K.TIMEOUT, K.REVIEW]);

/**
 * On-court stints for one player from the lineup timeline. Null when the
 * team's lineup is invalid at any point or the result fails reconciliation
 * against the box line (minutes within 1, +/- exact).
 *
 * Plus/minus follows the box score's convention (verified on the fixtures):
 * free-throw points count for the five on court at the last event before the
 * free throws that isn't a sub, timeout or review (normally the foul), so a
 * player subbed in at the free throws gets none of them. One known source
 * quirk (401810791, subs logged after a challenge-overturned foul) fails
 * reconciliation and correctly yields null.
 */
export function buildStints(normalized, athleteId, teamId, line, timeline = lineupTimeline(normalized)) {
  if (!line || !normalized?.teams) return null;
  const side = normalized.teams.home.id === teamId ? "home" : normalized.teams.away.id === teamId ? "away" : null;
  if (!side) return null;
  const opp = side === "home" ? "away" : "home";
  const valid = (state) => state?.teams?.[teamId]?.valid === true;
  if (!valid(timeline.initial)) return null;

  const stints = [];
  let on = timeline.initial.teams[teamId].onCourt.includes(athleteId);
  let anchorOn = on; // on court at the foul (see above)
  if (on) stints.push({ startSec: 0, endSec: null, plusMinus: 0 });
  let elapsed = 0;
  let diff = 0;
  let lastPeriod = 1;
  const events = normalized.events;
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    const state = timeline.states[i];
    if (!valid(state)) return null;
    if (isNum(event.gameElapsedSec)) elapsed = event.gameElapsedSec;
    if (isNum(event.period)) lastPeriod = Math.max(lastPeriod, event.period);
    const nowOn = state.teams[teamId].onCourt.includes(athleteId);
    if (nowOn && !on) stints.push({ startSec: elapsed, endSec: null, plusMinus: 0 });
    if (!nowOn && on) stints[stints.length - 1].endSec = elapsed;
    on = nowOn;
    if (!FT_TRANSPARENT.has(event.kind)) anchorOn = on;

    const s = event.scoreAfter;
    if (isNum(s?.[side]) && isNum(s?.[opp])) {
      const delta = s[side] - s[opp] - diff;
      diff += delta;
      const credited = event.kind === K.FREE_THROW ? anchorOn : on;
      if (delta && credited && stints.length) stints[stints.length - 1].plusMinus += delta;
    }
  }
  if (on) {
    const end = gameElapsedSec(lastPeriod, 0, normalized.format);
    stints[stints.length - 1].endSec = isNum(end) ? end : elapsed;
  }

  // Out and back in at the same clock (e.g. around free throws) is one stint.
  const merged = [];
  for (const st of stints) {
    const prev = merged[merged.length - 1];
    if (prev && prev.endSec === st.startSec) {
      prev.endSec = st.endSec;
      prev.plusMinus += st.plusMinus;
    } else merged.push({ ...st });
  }
  const out = merged.filter((st) => st.endSec > st.startSec || st.plusMinus !== 0);

  const seconds = out.reduce((a, st) => a + (st.endSec - st.startSec), 0);
  const pm = out.reduce((a, st) => a + st.plusMinus, 0);
  if (!isNum(line.min) || Math.abs(seconds / 60 - line.min) > 1) return null;
  if (!isNum(line.pm) || pm !== line.pm) return null;
  return out.map((st) => ({ startSec: round(st.startSec, 1), endSec: round(st.endSec, 1), plusMinus: st.plusMinus }));
}

/**
 * Player page payload for one athlete in one game.
 * @param {object} summary  ESPN summary (header, boxscore, plays, format)
 * @param {string|number} athleteId
 * @returns {PlayerGame|null} null when the athlete is not in the box score
 */
export function buildPlayerGame(summary, athleteId) {
  const pid = str(athleteId);
  if (!pid) return null;
  const rows = boxRows(summary);
  const row = rows.find((r) => r.id === pid);
  if (!row) return null;

  const normalized = normalizeGame(summary);
  const comp = summary?.header?.competitions?.[0];
  const competitors = Array.isArray(comp?.competitors) ? comp.competitors : [];
  const teamId = row.teamId;
  const mine = competitors.find((c) => str(c?.id ?? c?.team?.id) === teamId);
  const theirs = competitors.find((c) => c !== mine);
  const side = mine?.homeAway === "away" ? "away" : "home";
  const teamName = mine?.team?.displayName ?? null;
  const teamPeriods = (mine?.linescores ?? []).map((l) => intOrNull(l?.displayValue ?? l?.value));
  const teamScore = intOrNull(mine?.score);

  const a = row.entry.athlete ?? {};
  const dnp = didNotPlay(row.entry);
  const line = row.line;
  const nameOf = new Map(rows.map((r) => [r.id, r.entry.athlete?.displayName ?? null]));
  const person = (id) => (id ? { id, name: nameOf.get(id) ?? null } : null);

  // Shots.
  const raw = playsById(summary?.plays);
  const idCount = new Map();
  for (const e of normalized.events) idCount.set(e.sourcePlayId, (idCount.get(e.sourcePlayId) ?? 0) + 1);
  const shots = [];
  const pointsByPeriod = new Map();
  const addPts = (period, pts) => isNum(period) && pointsByPeriod.set(period, (pointsByPeriod.get(period) ?? 0) + pts);
  for (const e of normalized.events) {
    if (e.roles?.shooter !== pid) continue;
    if (e.kind === K.FREE_THROW) {
      if (e.detail?.made) addPts(e.period, e.detail.points ?? 1);
      continue;
    }
    if (e.kind !== K.FIELD_GOAL) continue;
    if (e.detail?.made) addPts(e.period, e.detail.points ?? e.detail.attemptValue ?? 0);
    const candidates = raw.get(e.sourcePlayId) ?? [];
    const ambiguous = idCount.get(e.sourcePlayId) > 1 || candidates.length !== 1 || e.issues?.some((i) => i.code === R.DUPLICATE_ID_CONFLICT);
    const play = ambiguous ? null : candidates[0].play;
    const location = play ? toCourtFeet(play.coordinate) : null;
    const value = e.detail?.attemptValue ?? null;
    shots.push({
      playId: e.sourcePlayId,
      period: e.period,
      clock: play?.clock?.displayValue ?? formatClock(e.clockRemainingSec),
      clockSec: e.clockRemainingSec,
      made: Boolean(e.detail?.made),
      value,
      type: e.source?.typeText ?? "",
      typeLabel: shotTypeLabel(e.source?.typeText, value),
      text: e.text ?? "",
      distanceFt: location ? round(distanceFromBasket(location), 1) : null,
      assister: person(e.roles?.assister),
      blocker: person(e.roles?.blocker),
      heave: Boolean(e.detail?.heave),
      location,
      offMap: Boolean(location && location.y > MAP_CROP_FT),
    });
  }
  const boxShots = shots.filter(countsInBox);

  // Zones and paint points (located shots that count in the box).
  const zones = ZONE_KEYS.map((key) => ({ key, made: 0, att: 0 }));
  let paintPts = 0;
  for (const s of boxShots) {
    const key = zoneOf(s);
    if (!key) continue;
    const z = zones.find((x) => x.key === key);
    z.att += 1;
    if (s.made) z.made += 1;
    if (s.made && s.value === 2 && inLane(s.location)) paintPts += 2;
  }

  // Advanced.
  const teamLine = line ? teamLineFor(summary, teamId, row.statistics) : null;
  const madeShots = boxShots.filter((s) => s.made);
  const teammates = rows.filter((r) => r.teamId === teamId && r.line);
  const advanced = line
    ? {
        ts: round(trueShooting(line), 3),
        efg: round(effectiveFg(line), 3),
        usg: round(usageRate(line, teamLine ?? {}), 1),
        gmsc: round(row.gmsc, 1),
        astTo: round(astToRatio(line), 2),
        ptsShare: round(pointsShare(line.pts, teamScore), 3),
        paintPts: normalized.events.length ? paintPts : null,
        assistedPct: madeShots.length ? round(madeShots.filter((s) => s.assister).length / madeShots.length, 3) : null,
        gmscTeamRank: 1 + teammates.filter((r) => round(r.gmsc, 1) > round(row.gmsc, 1)).length, // ties share a rank
      }
    : { ts: null, efg: null, usg: null, gmsc: null, astTo: null, ptsShare: null, paintPts: null, assistedPct: null, gmscTeamRank: null };

  // Periods (regulation + any OT seen in linescores or plays).
  const maxEventPeriod = normalized.events.reduce((m, e) => (isNum(e.period) ? Math.max(m, e.period) : m), 0);
  const nPeriods = Math.max(teamPeriods.length, maxEventPeriod, line ? normalized.format.regulationPeriods : 0);
  const periods = Array.from({ length: nPeriods }, (_, i) => ({
    period: i + 1,
    label: periodLabel(i + 1),
    pts: pointsByPeriod.get(i + 1) ?? 0,
    teamPts: teamPeriods[i] ?? null,
  }));

  const others = rows
    .filter((r) => r.id !== pid && r.line)
    .map((r) => ({
      id: r.id,
      name: r.entry.athlete?.displayName ?? null,
      headshot: r.entry.athlete?.headshot?.href ?? null,
      teamId: r.teamId,
      pts: r.line.pts,
      reb: r.line.reb,
      ast: r.line.ast,
      gmsc: round(r.gmsc, 1),
    }))
    .sort((x, y) => (y.gmsc ?? -Infinity) - (x.gmsc ?? -Infinity));

  const fgaBox = line?.fga ?? null;
  const fgmBox = line?.fgm ?? null;
  const listedMade = boxShots.filter((s) => s.made).length;

  return {
    espnGameId: normalized.espnGameId,
    final: normalized.final,
    season: { year: intOrNull(summary?.header?.season?.year), type: intOrNull(summary?.header?.season?.type) },
    gameDate: isoDate(comp?.date),
    player: {
      id: pid,
      name: a.displayName ?? null,
      shortName: a.shortName ?? a.displayName ?? null,
      jersey: str(a.jersey),
      position: a.position?.abbreviation ?? null,
      headshot: a.headshot?.href ?? null,
      teamId,
      starter: Boolean(row.entry.starter),
      didNotPlay: dnp,
    },
    team: {
      id: teamId,
      abbr: mine?.team?.abbreviation ?? null,
      name: teamName,
      color: getTeamColors(teamName).primary,
      side,
      score: teamScore,
      periods: teamPeriods,
    },
    opponent: {
      id: str(theirs?.id ?? theirs?.team?.id),
      abbr: theirs?.team?.abbreviation ?? null,
      name: theirs?.team?.displayName ?? null,
      score: intOrNull(theirs?.score),
    },
    line,
    advanced,
    periods,
    shots,
    zones,
    stints: line ? buildStints(normalized, pid, teamId, line) : null,
    others,
    coverage: {
      shotsListed: boxShots.length,
      shotsPlotted: shots.filter((s) => s.location && !s.offMap).length,
      fgaBox,
      mismatch: line != null && (boxShots.length !== fgaBox || listedMade !== fgmBox),
    },
  };
}
